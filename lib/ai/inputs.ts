/**
 * Builder inputs: the A2 bundle plus its attachments, grouped per HubSpot record, and the preflight check
 * that collects every input problem and throws them together before any model call or Sanity write.
 */

import { collectBundleAttachments, downloadAttachment, type AttachmentManifestEntry } from '../hubspot/attachments'
import { listingPublishEligibility, resolveBundle, type ListingBundle } from '../hubspot/bundle'
import type { Classification } from '../hubspot/classify'
import type { DevelopmentRecord, ListingRecord } from '../hubspot/records'

/** Larger floor plans are rejected (design rule; keeps model payloads bounded). */
export const MAX_FLOORPLAN_BYTES = 8 * 1024 * 1024

export const WEB_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
const PDF = 'application/pdf'

export type AttachmentFile = {
  fileId: string
  /** File name as stored in HubSpot (often without the extension). */
  name: string
  extension: string | null
  /** From the extension; null when unknown (such a file is never used). */
  mimeType: string | null
  size: number
  /** ISO time of the last change; with fileId it forms the dedupe key. */
  updatedAt: string
  classification: Classification
  /** HubSpot records (development or listing ids) whose notes carry this file. */
  recordIds: string[]
  /** Bytes of the file. Memoized: called for the model and for the upload. */
  load(): Promise<Uint8Array>
}

export type BuildInput = { bundle: ListingBundle; attachments: AttachmentFile[] }

function memoize(load: () => Promise<Uint8Array>): () => Promise<Uint8Array> {
  let pending: Promise<Uint8Array> | null = null
  return () => {
    pending ??= load()
    return pending
  }
}

export function attachmentFromManifest(entry: AttachmentManifestEntry): AttachmentFile {
  return {
    fileId: entry.fileId,
    name: entry.file.name,
    extension: entry.file.extension,
    mimeType: entry.mimeType,
    size: entry.file.size,
    updatedAt: entry.file.updatedAt,
    classification: entry.classification,
    recordIds: [...new Set(entry.sources.map((source) => source.recordId))],
    load: memoize(async () => (await downloadAttachment(entry.file)).bytes),
  }
}

/** Live input: resolves the bundle and its attachment manifest from HubSpot (read-only). */
export async function loadHubSpotInput(target: { objectType: string; recordId: string }): Promise<BuildInput> {
  const bundle = await resolveBundle(target)
  const manifest = await collectBundleAttachments(bundle)
  return { bundle, attachments: manifest.map(attachmentFromManifest) }
}

/** HubSpot Revision Notes, trimmed; null when empty. The builder and the fingerprint both read notes through this. */
export function revisionNotesOf(record: ListingRecord | DevelopmentRecord): string | null {
  const notes = record.sync.revision_notes?.trim() ?? ''
  return notes.length > 0 ? notes : null
}

/** File name with its extension, e.g. "plan.jpg" (HubSpot often stores the name without it). */
export function fileDisplayName(file: AttachmentFile): string {
  return file.extension && !file.name.toLowerCase().endsWith(`.${file.extension.toLowerCase()}`)
    ? `${file.name}.${file.extension}`
    : file.name
}

export function fileLabel(file: AttachmentFile): string {
  return `"${fileDisplayName(file)}" (file ${file.fileId})`
}

// ---------------------------------------------------------------------------------------------
// Per-record assets
// ---------------------------------------------------------------------------------------------

export type RecordAssets = {
  floorplanImage: AttachmentFile | null
  floorplanPdf: AttachmentFile | null
  photos: AttachmentFile[]
  brochure: AttachmentFile | null
  specSheets: AttachmentFile[]
}

export type RecordWarning = { recordId: string; message: string }

export class PipelineInputError extends Error {
  readonly problems: string[]
  constructor(problems: string[]) {
    super(`The HubSpot records are not ready for an AI draft:\n- ${problems.join('\n- ')}`)
    this.name = 'PipelineInputError'
    this.problems = problems
  }
}

function emptyAssets(): RecordAssets {
  return { floorplanImage: null, floorplanPdf: null, photos: [], brochure: null, specSheets: [] }
}

function isWebImage(file: AttachmentFile): boolean {
  return file.mimeType !== null && (WEB_IMAGE_TYPES as readonly string[]).includes(file.mimeType)
}

/**
 * Groups attachments by record and class. Ambiguities (two floor plans on one unit, two brochures)
 * are problems; misplaced or unusable files are warnings.
 */
export function groupAttachments(
  bundle: ListingBundle,
  attachments: AttachmentFile[]
): { byRecord: Map<string, RecordAssets>; problems: string[]; warnings: RecordWarning[] } {
  const developmentId = bundle.kind === 'development' ? bundle.development.id : null
  const listingIds = new Set(bundle.kind === 'development' ? bundle.units.map((unit) => unit.id) : [bundle.listing.id])
  const byRecord = new Map<string, RecordAssets>()
  const problems: string[] = []
  const warnings: RecordWarning[] = []
  const floorplanImages = new Map<string, AttachmentFile[]>()
  const floorplanPdfs = new Map<string, AttachmentFile[]>()
  const brochures = new Map<string, AttachmentFile[]>()

  const assetsFor = (recordId: string): RecordAssets => {
    let assets = byRecord.get(recordId)
    if (!assets) {
      assets = emptyAssets()
      byRecord.set(recordId, assets)
    }
    return assets
  }
  const push = (map: Map<string, AttachmentFile[]>, recordId: string, file: AttachmentFile) => {
    map.set(recordId, [...(map.get(recordId) ?? []), file])
  }

  for (const recordId of [...(developmentId ? [developmentId] : []), ...listingIds]) assetsFor(recordId)

  for (const file of attachments) {
    const label = fileLabel(file)
    for (const recordId of file.recordIds) {
      const isDevelopment = recordId === developmentId
      if (!isDevelopment && !listingIds.has(recordId)) {
        throw new Error(`Attachment ${label} is on record ${recordId}, which is not part of this bundle`)
      }
      const classification = file.classification
      if (classification.assetClass === 'unclassified') {
        warnings.push({ recordId, message: `Ignored attachment ${label}: ${classification.reason}.` })
        continue
      }
      switch (classification.assetClass) {
        case 'floorplan': {
          if (isDevelopment) {
            warnings.push({ recordId, message: `Ignored floor plan ${label} on the Development: attach it to its unit Listing.` })
          } else if (file.mimeType === PDF) {
            push(floorplanPdfs, recordId, file)
          } else if (isWebImage(file)) {
            push(floorplanImages, recordId, file)
          } else {
            problems.push(`Floor plan ${label} is ${file.mimeType ?? 'an unknown type'}: attach it as PNG, JPG or PDF.`)
          }
          if (!isDevelopment && file.size > MAX_FLOORPLAN_BYTES) {
            problems.push(`Floor plan ${label} is ${(file.size / 1024 / 1024).toFixed(1)} MB; the limit is 8 MB.`)
          }
          break
        }
        case 'photo':
          if (isWebImage(file)) assetsFor(recordId).photos.push(file)
          else problems.push(`Photo ${label} is ${file.mimeType ?? 'an unknown type'}: attach photos as JPG, PNG or WebP.`)
          break
        case 'brochure':
          // Development → development.brochureFile; unit or standalone listing → listing.brochureUrl.
          if (file.mimeType !== PDF) {
            problems.push(`Brochure ${label} is ${file.mimeType ?? 'an unknown type'}: attach it as a PDF.`)
          } else {
            push(brochures, recordId, file)
          }
          break
        case 'spec_sheet':
          if (file.mimeType === PDF || isWebImage(file)) assetsFor(recordId).specSheets.push(file)
          else warnings.push({ recordId, message: `Spec sheet ${label} was not read: export it as PDF for the AI.` })
          break
      }
    }
  }

  for (const [recordId, files] of floorplanImages) {
    if (files.length > 1) {
      problems.push(`Listing ${recordId} has ${files.length} floor plan images (${files.map(fileLabel).join(', ')}): keep one.`)
    }
    assetsFor(recordId).floorplanImage = files[0]
  }
  for (const [recordId, files] of floorplanPdfs) {
    if (files.length > 1) {
      problems.push(`Listing ${recordId} has ${files.length} floor plan PDFs (${files.map(fileLabel).join(', ')}): keep one.`)
    }
    assetsFor(recordId).floorplanPdf = files[0]
  }
  for (const [recordId, files] of brochures) {
    if (files.length > 1) {
      const kind = recordId === developmentId ? 'Development' : 'Listing'
      problems.push(`${kind} ${recordId} has ${files.length} brochures (${files.map(fileLabel).join(', ')}): keep one.`)
    }
    assetsFor(recordId).brochure = files[0]
  }
  return { byRecord, problems, warnings }
}

// ---------------------------------------------------------------------------------------------
// Record checks
// ---------------------------------------------------------------------------------------------

export type SkippedUnit = { hubspotId: string; unitNumber: string | null; reason: string }

/** Units that get a draft, and units skipped because they are never published. */
export function partitionUnits(bundle: Extract<ListingBundle, { kind: 'development' }>): {
  eligible: ListingRecord[]
  skipped: SkippedUnit[]
} {
  const eligible: ListingRecord[] = []
  const skipped: SkippedUnit[] = []
  for (const unit of bundle.units) {
    const eligibility = listingPublishEligibility(unit)
    if (eligibility.eligible) eligible.push(unit)
    else skipped.push({ hubspotId: unit.id, unitNumber: unit.unit.unit_number, reason: eligibility.reason })
  }
  return { eligible, skipped }
}

function missingDefinitionProblem(record: ListingRecord | DevelopmentRecord): string | null {
  if (record.missingDefinitions.length === 0) return null
  const label = record.kind === 'development' ? 'Development' : 'Listing'
  return (
    `${label} ${record.id}: these HubSpot properties are not defined yet: ${record.missingDefinitions.join(', ')}. ` +
    'Create them first (scripts/hubspot-listing-properties.ts).'
  )
}

export function checkDevelopmentRecord(development: DevelopmentRecord): string[] {
  const problems: string[] = []
  const missing = missingDefinitionProblem(development)
  if (missing) problems.push(missing)
  // The Project Name is the building address (user decision); building_address is retired and never read.
  if (!development.native.hs_name) problems.push(`Development ${development.id}: Name (the building address) is empty.`)
  // The city is the Project's, never derived from unit addresses (corner buildings have units on several streets).
  if (!development.building.building_city?.trim()) problems.push(`Development ${development.id}: Building City is empty.`)
  return problems
}

export function checkUnitRecord(unit: ListingRecord): string[] {
  const problems: string[] = []
  const missing = missingDefinitionProblem(unit)
  if (missing) problems.push(missing)
  const where = `Unit Listing ${unit.id}${unit.unit.unit_number ? ` (${unit.unit.unit_number})` : ''}`
  if (!unit.unit.unit_number) problems.push(`${where}: Unit Number is empty.`)
  if (unit.unit.listing_type !== 'development_unit') {
    problems.push(`${where}: Website Listing Type must be "Development Unit" (it is ${unit.unit.listing_type ?? 'empty'}).`)
  }
  if (!unit.unit.listing_status) problems.push(`${where}: Website Listing Status is empty.`)
  return problems
}

export function checkStandaloneRecord(listing: ListingRecord): string[] {
  const problems: string[] = []
  const missing = missingDefinitionProblem(listing)
  if (missing) problems.push(missing)
  const where = `Listing ${listing.id}`
  const type = listing.unit.listing_type
  if (type === null) problems.push(`${where}: Website Listing Type is empty (choose SFH or Condo).`)
  if (type === 'development_unit') {
    problems.push(`${where}: Website Listing Type is "Development Unit" but the listing is not associated with a Development.`)
  }
  if (!listing.native.hs_address_1) problems.push(`${where}: Address 1 is empty.`)
  const status = listing.unit.listing_status
  if (!status) problems.push(`${where}: Website Listing Status is empty.`)
  const eligibility = listingPublishEligibility(listing)
  if (!eligibility.eligible) problems.push(`${where}: ${eligibility.reason}, so there is nothing to draft.`)
  return problems
}
