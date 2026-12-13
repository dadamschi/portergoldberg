/**
 * Record attachments: HubSpot stores them on associated Notes (`hs_attachment_ids`), not on the record.
 * Traversal: /crm/v4/objects/{type}/{id}/associations/notes → /crm/v3/objects/notes/{id} →
 * /files/v3/files/{fileId} (metadata) → /files/v3/files/{fileId}/signed-url (private download).
 *
 * Signed URLs expire and work without auth: never log, return or persist them.
 */

import { createHash } from 'node:crypto'
import type { ListingBundle } from './bundle'
import { classifyAttachment, mimeTypeForExtension, type Classification } from './classify'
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
  }
}

// ---------------------------------------------------------------------------------------------
// Bundle manifest
// ---------------------------------------------------------------------------------------------

export type AttachmentSource = {
  objectTypeId: string
  recordId: string
  recordKind: PipelineRecord['kind']
  recordName: string | null
  noteId: string
  /** How many files the note carries (note text only classifies single-attachment notes). */
  noteAttachmentCount: number
}

export type AttachmentManifestEntry = {
  fileId: string
  file: HubSpotFileMeta
  /** Implied by the extension; the download reports the served Content-Type. */
  mimeType: string | null
  classification: Classification
  /** Every record + note that references this file (one file can sit on several notes). */
  sources: AttachmentSource[]
}

function bundleRecords(bundle: ListingBundle): PipelineRecord[] {
  return bundle.kind === 'development' ? [bundle.development, ...bundle.units] : [bundle.listing]
}

/**
 * All Note attachments across every record in the bundle (Development + units, or the one listing),
 * deduplicated by fileId, classified, in first-seen order.
 */
export async function collectBundleAttachments(bundle: ListingBundle): Promise<AttachmentManifestEntry[]> {
  const sourcesByFile = new Map<string, AttachmentSource[]>()
  const noteTextsByFile = new Map<string, string[]>()

  for (const record of bundleRecords(bundle)) {
    const noteIds = await listAssociatedIds(record.objectTypeId, record.id, 'notes')
    for (const noteId of noteIds) {
      const note = await fetchNote(noteId)
      for (const fileId of note.attachmentIds) {
        const sources = sourcesByFile.get(fileId) ?? []
        sources.push({
          objectTypeId: record.objectTypeId,
          recordId: record.id,
          recordKind: record.kind,
          recordName: recordName(record),
          noteId,
          noteAttachmentCount: note.attachmentIds.length,
        })
        sourcesByFile.set(fileId, sources)
        if (note.attachmentIds.length === 1 && note.bodyText) {
          noteTextsByFile.set(fileId, [...(noteTextsByFile.get(fileId) ?? []), note.bodyText])
        }
      }
    }
  }

  const entries: AttachmentManifestEntry[] = []
  for (const [fileId, sources] of sourcesByFile) {
    let file: HubSpotFileMeta
    try {
      file = await fetchFileMeta(fileId)
    } catch (error) {
      const where = sources.map((source) => `note ${source.noteId} on ${source.recordKind} ${source.recordId}`).join(', ')
      throw new Error(
        `Attachment ${fileId} (${where}) could not be read: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error }
      )
    }
    entries.push({
      fileId,
      file,
      mimeType: mimeTypeForExtension(file.extension),
      classification: classifyAttachment({
        fileName: file.name,
        extension: file.extension,
        hubspotType: file.hubspotType,
        singleAttachmentNoteTexts: noteTextsByFile.get(fileId) ?? [],
      }),
      sources,
    })
  }
  return entries
}

/**
 * Listings expected to carry a floor plan (every unit, or the standalone listing) that have no
 * attachment classified as floorplan. Phase 4 reports these in ai_sync_notes.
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
    if (md5 !== file.md5) throw new Error(`Downloaded HubSpot file ${fileId} has MD5 ${md5}; HubSpot metadata says ${file.md5}`)
  }
  return { fileId, bytes, contentType }
}
