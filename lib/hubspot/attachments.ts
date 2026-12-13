/**
 * Files for a bundle, from two inputs:
 * 1. Primary: HubSpot File properties on the records (Listing `floor_plan` + `brochure`, Project `brochure`);
 *    the property value is the file id.
 * 2. Secondary: Note attachments (`hs_attachment_ids`): /crm/v4/objects/{type}/{id}/associations/notes →
 *    /crm/v3/objects/notes/{id}.
 * Both resolve through /files/v3/files/{fileId} (metadata) → /files/v3/files/{fileId}/signed-url (private download).
 *
 * Signed URLs expire and work without auth: never log, return or persist them.
 */

import { createHash } from 'node:crypto'
import type { ListingBundle } from './bundle'
import {
  classifyAttachment,
  classifyFromProperty,
  mimeTypeForExtension,
  type Classification,
  type FileProperty,
} from './classify'
import { hubspotGet } from './http'
import { listAssociatedIds } from './associations'
import { FILES_SCOPES } from './object-types'
import {
  expectBoolean,
  expectId,
  expectNumber,
  expectObject,
  expectString,
  HubSpotResponseShapeError,
  optionalString,
} from './parse'
import { recordName, type PipelineRecord } from './records'

// ---------------------------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------------------------

export type AttachmentNote = {
  noteId: string
  attachmentIds: string[]
  /** Note body with HTML tags removed. */
  bodyText: string
  timestamp: string | null
}

function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .trim()
}

export async function fetchNote(noteId: string): Promise<AttachmentNote> {
  const path = `/crm/v3/objects/notes/${noteId}?properties=hs_attachment_ids,hs_note_body,hs_timestamp`
  const note = await hubspotGet(path)
  const context = `GET note ${noteId}`
  const properties = expectObject(note.properties, `${context} properties`)
  const rawIds = optionalString(properties, 'hs_attachment_ids', context)
  const attachmentIds = rawIds
    ? rawIds
        .split(';')
        .map((id) => id.trim())
        .filter((id) => id.length > 0)
    : []
  for (const id of attachmentIds) {
    if (!/^\d+$/.test(id)) {
      throw new HubSpotResponseShapeError(context, `hs_attachment_ids contains a non-numeric id "${id}"`)
    }
  }
  const body = optionalString(properties, 'hs_note_body', context)
  return {
    noteId: expectId(note, 'id', context),
    attachmentIds,
    bodyText: body ? stripHtml(body) : '',
    timestamp: optionalString(properties, 'hs_timestamp', context),
  }
}

// ---------------------------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------------------------

export type HubSpotFileMeta = {
  id: string
  name: string
  extension: string | null
  /** HubSpot Files v3 type, e.g. IMAGE, DOCUMENT. */
  hubspotType: string
  size: number
  /** e.g. HIDDEN_PRIVATE for CRM record attachments. */
  access: string
  path: string | null
  /** MD5 reported by HubSpot; Phase 3 can use it with fileId to dedupe Sanity uploads. */
  md5: string | null
  createdAt: string
  /** ISO time of the last change to the file. `lib/ai/assets.ts` dedupes Sanity uploads on fileId@updatedAt. */
  updatedAt: string
}

export async function fetchFileMeta(fileId: string): Promise<HubSpotFileMeta> {
  const path = `/files/v3/files/${fileId}`
  const file = await hubspotGet(path, { scopes: FILES_SCOPES })
  const context = `GET file ${fileId}`
  if (expectBoolean(file, 'archived', context)) {
    throw new Error(`HubSpot file ${fileId} is archived. Remove it from its note or restore it in HubSpot Files.`)
  }
  return {
    id: expectId(file, 'id', context),
    name: expectString(file, 'name', context),
    extension: optionalString(file, 'extension', context),
    hubspotType: expectString(file, 'type', context),
    size: expectNumber(file, 'size', context),
    access: expectString(file, 'access', context),
    path: optionalString(file, 'path', context),
    md5: optionalString(file, 'fileMd5', context),
    createdAt: expectString(file, 'createdAt', context),
    updatedAt: expectString(file, 'updatedAt', context),
  }
}

// ---------------------------------------------------------------------------------------------
// Bundle manifest
// ---------------------------------------------------------------------------------------------

type SourceRecord = {
  objectTypeId: string
  recordId: string
  recordKind: PipelineRecord['kind']
  recordName: string | null
}

/**
 * Where a file was found. File properties (`floor_plan`, `brochure`) are the primary input and
 * Note attachments the secondary one.
 */
export type AttachmentSource =
  | (SourceRecord & { source: 'property'; property: FileProperty })
  | (SourceRecord & {
      source: 'note'
      noteId: string
      /** How many files the note carries (note text only classifies single-attachment notes). */
      noteAttachmentCount: number
    })

type PropertySource = Extract<AttachmentSource, { source: 'property' }>

export type AttachmentManifestEntry = {
  fileId: string
  file: HubSpotFileMeta
  /** Implied by the extension; the download reports the served Content-Type. */
  mimeType: string | null
  classification: Classification
  /** Every property and note that references this file, property sources first. */
  sources: AttachmentSource[]
}

function bundleRecords(bundle: ListingBundle): PipelineRecord[] {
  return bundle.kind === 'development' ? [bundle.development, ...bundle.units] : [bundle.listing]
}

function sourceRecord(record: PipelineRecord): SourceRecord {
  return { objectTypeId: record.objectTypeId, recordId: record.id, recordKind: record.kind, recordName: recordName(record) }
}

/** File ids set in the record's File properties (an empty property contributes nothing). */
function filePropertyValues(record: PipelineRecord): { property: FileProperty; fileIds: string[] }[] {
  if (record.kind === 'listing') {
    return [
      { property: 'floor_plan', fileIds: record.unit.floor_plan ?? [] },
      { property: 'brochure', fileIds: record.unit.brochure ?? [] },
    ]
  }
  return [{ property: 'brochure', fileIds: record.building.brochure ?? [] }]
}

function describeSource(source: AttachmentSource): string {
  const where = `${source.recordKind} ${source.recordId}`
  return source.source === 'property' ? `${source.property} property on ${where}` : `note ${source.noteId} on ${where}`
}

/**
 * Every file in the bundle (Development + units, or the one listing): File property values first,
 * then Note attachments. Deduplicated by fileId; when a file is both a property value and a note
 * attachment, the property decides its classification. First-seen order.
 */
export async function collectBundleAttachments(bundle: ListingBundle): Promise<AttachmentManifestEntry[]> {
  const sourcesByFile = new Map<string, AttachmentSource[]>()
  const noteTextsByFile = new Map<string, string[]>()
  const addSource = (fileId: string, source: AttachmentSource): void => {
    sourcesByFile.set(fileId, [...(sourcesByFile.get(fileId) ?? []), source])
  }

  for (const record of bundleRecords(bundle)) {
    for (const { property, fileIds } of filePropertyValues(record)) {
      for (const fileId of fileIds) addSource(fileId, { ...sourceRecord(record), source: 'property', property })
    }
    const noteIds = await listAssociatedIds(record.objectTypeId, record.id, 'notes')
    for (const noteId of noteIds) {
      const note = await fetchNote(noteId)
      for (const fileId of note.attachmentIds) {
        addSource(fileId, {
          ...sourceRecord(record),
          source: 'note',
          noteId,
          noteAttachmentCount: note.attachmentIds.length,
        })
        if (note.attachmentIds.length === 1 && note.bodyText) {
          noteTextsByFile.set(fileId, [...(noteTextsByFile.get(fileId) ?? []), note.bodyText])
        }
      }
    }
  }

  const entries: AttachmentManifestEntry[] = []
  for (const [fileId, unorderedSources] of sourcesByFile) {
    const propertySources = unorderedSources.filter((source): source is PropertySource => source.source === 'property')
    const sources = [...propertySources, ...unorderedSources.filter((source) => source.source === 'note')]
    const where = sources.map(describeSource).join(', ')

    let file: HubSpotFileMeta
    try {
      file = await fetchFileMeta(fileId)
    } catch (error) {
      throw new Error(
        `File ${fileId} (${where}) could not be read: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error }
      )
    }

    const properties = [...new Set(propertySources.map((source) => source.property))]
    if (properties.length > 1) {
      throw new Error(
        `File ${fileId} "${file.name}" is set in several File properties (${where}). ` +
          'A file can be the floor plan or the brochure, not both.'
      )
    }

    let classification: Classification
    if (properties.length === 1) {
      try {
        classification = classifyFromProperty(properties[0], {
          fileName: file.name,
          extension: file.extension,
          hubspotType: file.hubspotType,
        })
      } catch (error) {
        throw new Error(`${where}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
      }
    } else {
      classification = classifyAttachment({
        fileName: file.name,
        extension: file.extension,
        hubspotType: file.hubspotType,
        singleAttachmentNoteTexts: noteTextsByFile.get(fileId) ?? [],
      })
    }

    entries.push({ fileId, file, mimeType: mimeTypeForExtension(file.extension), classification, sources })
  }
  return entries
}

/**
 * Listings expected to carry a floor plan (every unit, or the standalone listing) with no floorplan file,
 * counting both the floor_plan property and Note attachments. Phase 4 reports these in ai_sync_notes.
 */
export function listingsWithoutFloorplan(bundle: ListingBundle, entries: AttachmentManifestEntry[]): string[] {
  const listings = bundle.kind === 'development' ? bundle.units : [bundle.listing]
  const withFloorplan = new Set(
    entries
      .filter((entry) => entry.classification.assetClass === 'floorplan')
      .flatMap((entry) => entry.sources.map((source) => source.recordId))
  )
  return listings.filter((listing) => !withFloorplan.has(listing.id)).map((listing) => listing.id)
}

// ---------------------------------------------------------------------------------------------
// Download
// ---------------------------------------------------------------------------------------------

export type DownloadedAttachment = {
  fileId: string
  bytes: Uint8Array
  /** Content-Type served by the HubSpot CDN. */
  contentType: string
}

/**
 * Downloads a private file through a short-lived signed URL and verifies its size and (when HubSpot
 * reports one) its MD5. The URL never leaves this function.
 */
export async function downloadAttachment(file: HubSpotFileMeta): Promise<DownloadedAttachment> {
  const fileId = file.id
  const path = `/files/v3/files/${fileId}/signed-url`
  const signed = await hubspotGet(path, { scopes: FILES_SCOPES })
  const url = expectString(signed, 'url', `GET ${path}`)
  if (!url.startsWith('https://')) {
    throw new HubSpotResponseShapeError(`GET ${path}`, 'signed url is not https')
  }

  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(`Downloading HubSpot file ${fileId} through its signed URL failed with ${response.status}`)
  }
  const contentType = response.headers.get('content-type')
  if (!contentType) {
    throw new Error(`Downloading HubSpot file ${fileId}: the CDN response has no Content-Type`)
  }
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.byteLength !== file.size) {
    throw new Error(`Downloaded HubSpot file ${fileId} is ${bytes.byteLength} bytes; HubSpot metadata says ${file.size}`)
  }
  if (file.md5) {
    const md5 = createHash('md5').update(bytes).digest('hex')
    // HubSpot's fileMd5 does not always describe the stored bytes: on 2026-12-13 two File-property uploads had
    // the right size and a CDN ETag equal to the MD5 of the served bytes, but a different fileMd5. The CDN's
    // MD5 ETag is therefore accepted as the integrity check too; matching neither still throws.
    const etag = response.headers.get('etag')?.replace(/^W\//, '').replace(/"/g, '').toLowerCase() ?? null
    const etagIsMd5 = etag !== null && /^[0-9a-f]{32}$/.test(etag)
    if (md5 !== file.md5 && !(etagIsMd5 && etag === md5)) {
      throw new Error(
        `Downloaded HubSpot file ${fileId} has MD5 ${md5}; HubSpot metadata says ${file.md5} and the CDN ETag is ${etag ?? 'missing'}`
      )
    }
  }
  return { fileId, bytes, contentType }
}
