/**
 * Phase 3 orchestrator: one HubSpot bundle → Sanity drafts in one transaction.
 *
 *   const input = await loadHubSpotInput({ objectType: '0-970', recordId })   // or a fixture
 *   const result = await buildDrafts(input, { dataset: 'staging', dryRun: false })
 *
 * Order: input checks (all problems thrown together) → Sanity reads (ids, slugs) → Website Copy plan → floor
 * plans → copy → alt text → asset uploads (only after every model call succeeded) → one draft transaction → notes.
 *
 * Website Copy (decision 2026-12-16): the HubSpot Website Copy fields are the source of truth. Filled fields are
 * used as is; only EMPTY fields are written by the AI (or, once, copied from the website: `adopted`). The outcome
 * lists every field's text and source; the sync writes the AI/adopted text into the empty HubSpot fields.
 * No Next.js-only APIs: the CLI and the sync route both call this.
 */

import type { Action, SanityClient } from '@sanity/client'
import type { DevelopmentBundle, StandaloneBundle } from '../hubspot/bundle'
import { computeDevelopmentUnitCounts } from '../hubspot/bundle'
import { isHalcyonCompany } from '../hubspot/companies'
import type { ListingRecord } from '../hubspot/records'
import type { ListingStatusType, Room, RoomLevel } from '../../types'
import {
  ensureSanityAsset,
  fileValue,
  galleryImageValue,
  imageValue,
  sanityFileUrlPrefix,
  type EnsuredAsset,
  type SanityAssetKind,
} from './assets'
import { createSanityAiCache, sha256Short, type AiCache } from './cache'
import { checkFloorplanConsistency } from './consistency'
import { generatePhotoText, type PhotoText } from './copy/alt-text'
import {
  asksForRewrite,
  CLEAR_THE_FIELD_WARNING,
  copyHash,
  copySlotsLine,
  formatCopyValue,
  planCopySlots,
  sanityCopyFields,
  type CopyBag,
  type CopyFieldKey,
  type CopyRecordKind,
  type CopySlot,
  type CopySource,
  type CopyValue,
} from './copy-fields'
import { DEVELOPMENT_COPY_FIELDS, DEVELOPMENT_COPY_KEYS, generateDevelopmentCopy, type DevelopmentCopyField, type DevelopmentFacts } from './copy/development'
import { generateListingCopy, type ListingFacts } from './copy/listing'
import type { KeptField } from './copy/prompts'
import { generateUnitCopy, type DevelopmentContext, type UnitCopyField } from './copy/unit'
import type { CopyProperty } from '../hubspot/listing-properties'
import { unitMixOf } from './copy/unit-mix'
import {
  assertRevisionsUnchanged,
  currentDoc,
  existingSlug,
  fetchExisting,
  findSlugCollisions,
  planDraftAction,
  resolveDocumentId,
  verifyExisting,
  writeDrafts,
  type DocType,
  type DraftSpec,
  type ExistingPair,
  type FieldValue,
  type SlugScope,
} from './draft-writer'
import { correctRoomsFromNotes, notesMentionSizes, type RoomCorrection } from './floorplan/corrections'
import { readFloorplan } from './floorplan/extract'
import { applyUnitFloorLevel } from './floorplan/levels'
import { hasRoomsOverride, parseRoomsOverride, type RoomsOverride } from './floorplan/override'
import { normalizeRooms } from './floorplan/normalize'
import { UsageLedger, type CallUsage, type UsageTotals } from './gateway'
import {
  checkDevelopmentRecord,
  checkStandaloneRecord,
  checkUnitRecord,
  fileLabel,
  groupAttachments,
  partitionUnits,
  PipelineInputError,
  revisionNotesOf,
  type AttachmentFile,
  type BuildInput,
  type RecordAssets,
  type RecordWarning,
  type SkippedUnit,
} from './inputs'
import {
  developmentSlug,
  InputValueError,
  mapBaths,
  mapBeds,
  mapDate,
  mapListingStatus,
  mapPrice,
  mapProjectType,
  mapSqft,
  splitLines,
  standaloneSlug,
  unitSlug,
} from './mapping'
import { correctionsLine, renderNotes, roomsLine, type RecordNoteInput, type RunNoteInput } from './notes'
import { createPipelineClient } from './sanity-client'

export { loadHubSpotInput } from './inputs'
export type { BuildInput } from './inputs'

// ---------------------------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------------------------

export type BuildOptions = {
  /** Sanity dataset to write drafts to (`staging` for tests). */
  dataset: string
  /** Sanity `dryRun: true`; uploads and cache writes are reported, not performed. */
  dryRun: boolean
  /** Defaults to the Sanity AI cache in the target dataset. */
  cache?: AiCache
  /** Progress lines (the CLI prints them). */
  log?: (line: string) => void
  /** Timestamp for the notes; defaults to the current time. */
  now?: Date
  /**
   * `pipelineCopy` entry keys (`copyEntryKey(documentId, field)`) of this driver: fields the pipeline has tracked
   * before. An empty HubSpot field without an entry adopts the website text instead of asking the AI.
   */
  copyEntries: ReadonlySet<string>
}

/** One Website Copy field's final text for a document: what the draft shows and what HubSpot should hold. */
export type CopyOutcome = {
  key: CopyFieldKey
  property: CopyProperty
  label: string
  /** `hubspot`: already in HubSpot (no write). `ai` / `adopted`: to be written into the empty HubSpot field. */
  source: CopySource
  /** Normalized HubSpot text. */
  text: string
  hash: string
}

export type DocumentOutcome = {
  hubspotId: string
  hubspotObjectTypeId: string
  role: 'development' | 'unit' | 'standalone'
  type: DocType
  /** Published id: the `sanity_id` to write back and the id for `/client/preview/<id>`. */
  documentId: string
  draftId: string
  mode: 'create' | 'edit'
  slug: string
  unitNumber: string | null
  statusType: ListingStatusType | null
  rooms: number
  /** Where the rooms came from: the floor plan reading, the HubSpot Rooms Override, or nowhere. */
  roomsSource: 'floorplan' | 'override' | 'none'
  interiorLevels: RoomLevel[]
  correctionsApplied: RoomCorrection[]
  /** sha256 (12 hex) of the revision notes used, for A5's pipeline state; null when empty. */
  revisionNotesSha: string | null
  /** Fields left untouched because a dry run skipped their upload. */
  pendingFields: string[]
  /** Website Copy fields with a value, in registry order. */
  copy: CopyOutcome[]
}

export type BuildResult = {
  dataset: string
  dryRun: boolean
  transactionId: string
  documents: DocumentOutcome[]
  skippedUnits: SkippedUnit[]
  warnings: RecordWarning[]
  /** `ai_sync_notes` text per HubSpot record id (development and every drafted unit). */
  notesByRecord: Record<string, string>
  assets: EnsuredAsset[]
  usage: { calls: CallUsage[]; totals: UsageTotals }
  cache: { label: string; skippedWrites: number }
}

// ---------------------------------------------------------------------------------------------
// Context and helpers
// ---------------------------------------------------------------------------------------------

type Ctx = {
  client: SanityClient
  cache: AiCache
  ledger: UsageLedger
  log: (line: string) => void
  dryRun: boolean
  dataset: string
  now: Date
  copyEntries: ReadonlySet<string>
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await fn(items[index])
    }
  })
  await Promise.all(workers)
  return results
}

function tryMap<T>(problems: string[], where: string, fn: () => T): T | undefined {
  try {
    return fn()
  } catch (error) {
    if (error instanceof InputValueError) {
      problems.push(`${where}: ${error.message}`)
      return undefined
    }
    throw error
  }
}


type ListingValues = {
  price: string | undefined
  beds: string | undefined
  baths: string | undefined
  sqft: string | undefined
  statusType: ListingStatusType | undefined
}

function mapListingValues(listing: ListingRecord, where: string, problems: string[], warnings: string[]): ListingValues {
  const native = listing.native
  // Square Footage may be left empty on submit (user decision 2026-12-14): the page shows no size, silently.
  const value = <T>(raw: number | null, label: string, map: (n: number) => T, options: { warnIfEmpty: boolean }): T | undefined => {
    if (raw === null) {
      if (options.warnIfEmpty) warnings.push(`HubSpot ${label} is empty, so the page shows none.`)
      return undefined
    }
    return tryMap(problems, where, () => map(raw))
  }
  const status = listing.unit.listing_status
  let statusType: ListingStatusType | undefined
  if (status !== null) {
    const mapped = mapListingStatus(status)
    if (mapped === null) problems.push(`${where}: listing status ${status} is never published`)
    else statusType = mapped
  }
  return {
    price: value(native.hs_price, 'Price', mapPrice, { warnIfEmpty: true }),
    beds: value(native.hs_bedrooms, 'Bedroom(s)', mapBeds, { warnIfEmpty: true }),
    baths: value(native.hs_bathrooms, 'Bathroom(s)', mapBaths, { warnIfEmpty: true }),
    sqft: value(native.hs_square_footage, 'Square Footage', mapSqft, { warnIfEmpty: false }),
    statusType,
  }
}

// ---------------------------------------------------------------------------------------------
// Website Copy (fill only)
// ---------------------------------------------------------------------------------------------

type PlannedCopy = {
  record: CopyRecordKind
  slots: CopySlot[]
  /** Final values (kept + filled); a field without a value is left alone in the draft. */
  values: Partial<Record<CopyFieldKey, CopyValue>>
  sources: Partial<Record<CopyFieldKey, CopySource>>
  filled: Set<CopyFieldKey>
}

function planCopy(
  ctx: Ctx,
  problems: string[],
  args: { record: CopyRecordKind; where: string; bag: CopyBag; documentId: string; pair: ExistingPair; canFill: (key: CopyFieldKey) => string | null }
): PlannedCopy {
  const plan = planCopySlots({
    record: args.record,
    where: args.where,
    bag: args.bag,
    documentId: args.documentId,
    current: currentDoc(args.pair),
    trackedEntries: ctx.copyEntries,
    canFill: args.canFill,
  })
  problems.push(...plan.problems)
  const values: PlannedCopy['values'] = {}
  const sources: PlannedCopy['sources'] = {}
  for (const slot of plan.slots) {
    if (slot.state !== 'kept') continue
    values[slot.def.key] = slot.value
    sources[slot.def.key] = slot.source
  }
  return { record: args.record, slots: plan.slots, values, sources, filled: new Set() }
}

function developmentFieldOf(key: CopyFieldKey): DevelopmentCopyField {
  const field = DEVELOPMENT_COPY_FIELDS.find((candidate) => DEVELOPMENT_COPY_KEYS[candidate] === key)
  if (!field) throw new Error(`Website Copy field ${key} is not a development field`)
  return field
}

/** Unit and standalone listing copy use the registry keys as model field names. */
function textFieldOf(key: CopyFieldKey): UnitCopyField {
  if (key === 'description' || key === 'seoTitle' || key === 'seoDescription') return key
  throw new Error(`Website Copy field ${key} is not a listing field`)
}

function applyTextFills(plan: PlannedCopy, fills: Partial<Record<UnitCopyField, string>>): void {
  for (const field of ['description', 'seoTitle', 'seoDescription'] as const) {
    const text = fills[field]
    if (text !== undefined) fillValue(plan, field, { kind: 'text', text })
  }
}

function missingOf(plan: PlannedCopy): CopyFieldKey[] {
  return plan.slots.filter((slot) => slot.state === 'missing').map((slot) => slot.def.key)
}

/** Kept fields as read-only prompt context, named as the model's fields. */
function keptOf<F extends string>(plan: PlannedCopy, nameOf: (key: CopyFieldKey) => F): KeptField[] {
  return plan.slots.flatMap((slot) => (slot.state === 'kept' ? [{ name: nameOf(slot.def.key), text: formatCopyValue(slot.def, slot.value) }] : []))
}

function fillValue(plan: PlannedCopy, key: CopyFieldKey, value: CopyValue): void {
  if (!missingOf(plan).includes(key)) throw new Error(`AI fill for ${key}, which is not an empty Website Copy field`)
  plan.values[key] = value
  plan.sources[key] = 'ai'
  plan.filled.add(key)
}

function copyOutcomes(plan: PlannedCopy): CopyOutcome[] {
  return plan.slots.flatMap((slot): CopyOutcome[] => {
    const value = plan.values[slot.def.key]
    const source = plan.sources[slot.def.key]
    if (value === undefined || source === undefined) return []
    const text = formatCopyValue(slot.def, value)
    return [{ key: slot.def.key, property: slot.def.property, label: slot.def.label, source, text, hash: copyHash(text) }]
  })
}

/** Notes warnings: soft limits on kept text, skipped fields, and Revision Notes that ask for a rewrite. */
function copyWarnings(plan: PlannedCopy, revisionNotes: string | null): string[] {
  const warnings: string[] = []
  for (const slot of plan.slots) {
    if (slot.state === 'kept') warnings.push(...slot.warnings)
    if (slot.state === 'skipped') warnings.push(`${slot.def.label} is empty: ${slot.reason}.`)
  }
  const kept = plan.slots.some((slot) => slot.state === 'kept')
  if (asksForRewrite(revisionNotes) && kept) warnings.push(CLEAR_THE_FIELD_WARNING)
  else if (revisionNotes && missingOf(plan).length === 0) {
    warnings.push('Revision Notes changed no copy: every Website Copy field is filled. Clear a field to have the AI write it again.')
  }
  return warnings
}

function orUnset<T extends FieldValue>(value: T | null | undefined): T | undefined {
  return value === null || value === undefined ? undefined : value
}

// ---------------------------------------------------------------------------------------------
// Floor plans
// ---------------------------------------------------------------------------------------------

type FloorplanOutcome = {
  /** The floor plan file; null only when Rooms Override supplies the rooms and no plan is attached. */
  source: AttachmentFile | null
  roomsSource: 'floorplan' | 'override'
  rooms: Room[]
  levels: RoomLevel[]
  hasRoofDeck: boolean
  diff: RoomCorrection[]
  warnings: string[]
}

const NO_PRINTED_SUMMARY = { printedInteriorSqft: '', bedroomsShown: '', bathroomsShown: '' } as const

/** Parses a listing's Rooms Override; every bad line goes to the preflight problems with the record named. */
function roomsOverrideOf(listing: ListingRecord, where: string, problems: string[]): RoomsOverride | null {
  const text = listing.unit.rooms_override
  if (!hasRoomsOverride(text)) return null
  const parsed = parseRoomsOverride(text)
  if (parsed.ok) return parsed.value
  for (const problem of parsed.problems) problems.push(`${where}: Rooms Override ${problem}.`)
  return null
}

/**
 * Rooms Override replaces the floor plan reading: no model call, no revision-note size corrections, no Unit
 * Floor level rule. Consistency with HubSpot beds/baths/sqft is still checked; the plan file is still uploaded.
 */
function overrideOutcome(
  ctx: Ctx,
  listing: ListingRecord,
  source: AttachmentFile | null,
  label: string,
  override: RoomsOverride
): FloorplanOutcome {
  const warnings = checkFloorplanConsistency({
    label,
    rooms: override.rooms,
    interiorLevels: override.interiorLevels,
    reading: NO_PRINTED_SUMMARY,
    hubspot: {
      bedrooms: listing.native.hs_bedrooms,
      bathrooms: listing.native.hs_bathrooms,
      squareFootage: listing.native.hs_square_footage,
    },
    unparsed: [],
  })
  const notes = revisionNotesOf(listing)
  if (notes && notesMentionSizes(notes)) {
    warnings.push('Size changes in Revision Notes were not applied: Rooms Override sets the rooms, so edit the sizes there.')
  }
  if (!source) warnings.push('No floor plan is attached; the rooms table comes from Rooms Override.')
  ctx.log(`${label}: ${override.rooms.length} rooms from Rooms Override (floor plan not read)`)
  return {
    source,
    roomsSource: 'override',
    rooms: override.rooms,
    levels: override.interiorLevels,
    hasRoofDeck: override.rooms.some((room) => room.level === 'Roof Deck'),
    diff: [],
    warnings,
  }
}

async function processFloorplan(
  ctx: Ctx,
  listing: ListingRecord,
  assets: RecordAssets,
  label: string,
  override: RoomsOverride | null
): Promise<FloorplanOutcome | null> {
  const source = assets.floorplanImage ?? assets.floorplanPdf
  if (override) return overrideOutcome(ctx, listing, source, label, override)
  if (!source) return null
  const purpose = `floorplan:${listing.id}`
  const reading = await readFloorplan({
    file: source,
    context: { label, unitFloor: listing.unit.unit_floor },
    cache: ctx.cache,
    ledger: ctx.ledger,
    purpose,
  })
  const normalized = normalizeRooms(reading.rooms, reading.drawings)
  const warnings: string[] = []
  if (normalized.rooms.length === 0) {
    warnings.push(`The floor plan ${fileLabel(source)} prints no room sizes, so the rooms table is empty.`)
  }
  let rooms = normalized.rooms
  let diff: RoomCorrection[] = []
  const notes = revisionNotesOf(listing)
  if (notes && rooms.length > 0) {
    const corrected = await correctRoomsFromNotes({
      rooms,
      notes,
      label,
      cache: ctx.cache,
      ledger: ctx.ledger,
      purpose: `corrections:${listing.id}`,
    })
    rooms = corrected.rooms
    diff = corrected.diff
  }
  // One interior level: the level comes from the Listing's Unit Floor (after corrections, which key on the plan's reading).
  const floorLevel = applyUnitFloorLevel(rooms, normalized.interiorLevels, listing.unit.unit_floor)
  rooms = floorLevel.rooms
  const levels = floorLevel.interiorLevels
  if (floorLevel.note) warnings.push(floorLevel.note)
  warnings.push(
    ...checkFloorplanConsistency({
      label,
      rooms,
      interiorLevels: levels,
      reading,
      hubspot: {
        bedrooms: listing.native.hs_bedrooms,
        bathrooms: listing.native.hs_bathrooms,
        squareFootage: listing.native.hs_square_footage,
      },
      unparsed: normalized.unparsed,
    })
  )
  if (reading.notes.trim()) warnings.push(`Floor plan reader note: ${reading.notes.trim()}`)
  ctx.log(`${label}: ${rooms.length} rooms, ${levels.length} interior levels (${normalized.skipped.length} skipped)`)
  return {
    source,
    roomsSource: 'floorplan',
    rooms,
    levels,
    hasRoofDeck: rooms.some((room) => room.level === 'Roof Deck'),
    diff,
    warnings,
  }
}

// ---------------------------------------------------------------------------------------------
// Assets
// ---------------------------------------------------------------------------------------------

class AssetBook {
  readonly ensured: EnsuredAsset[] = []
  private readonly byFile = new Map<string, EnsuredAsset>()

  constructor(private readonly ctx: Ctx) {}

  async ensure(file: AttachmentFile, kind: SanityAssetKind): Promise<EnsuredAsset> {
    const key = `${file.fileId}:${kind}`
    const known = this.byFile.get(key)
    if (known) return known
    const ensured = await ensureSanityAsset(this.ctx.client, file, kind, { dryRun: this.ctx.dryRun })
    this.ctx.log(`asset ${fileLabel(file)}: ${ensured.status}${ensured.assetId ? ` ${ensured.assetId}` : ''}`)
    this.byFile.set(key, ensured)
    this.ensured.push(ensured)
    return ensured
  }
}

type MediaFields = {
  fields: Record<string, FieldValue | undefined>
  pending: string[]
}

/** photos[] (alt text + caption) and image (first photo, alt text) for a record. */
async function photoFields(book: AssetBook, photos: AttachmentFile[], texts: Map<string, PhotoText>): Promise<MediaFields> {
  const pending: string[] = []
  const gallery: FieldValue[] = []
  let main: FieldValue | undefined
  for (const photo of photos) {
    const asset = await book.ensure(photo, 'image')
    const text = texts.get(photo.fileId)
    if (!text) throw new Error(`No alt text or caption for photo ${fileLabel(photo)}`)
    if (asset.assetId === null) {
      if (!pending.includes('photos')) pending.push('photos', 'image')
      continue
    }
    gallery.push(galleryImageValue(photo.fileId, asset.assetId, text.alt, text.caption))
    main ??= imageValue(asset.assetId, text.alt)
  }
  return {
    fields: { photos: gallery.length > 0 ? gallery : undefined, image: main },
    pending,
  }
}

async function floorplanFields(book: AssetBook, assets: RecordAssets, alt: string): Promise<MediaFields> {
  const pending: string[] = []
  const fields: Record<string, FieldValue | undefined> = { floorplanImage: undefined, floorplanFile: undefined }
  if (assets.floorplanImage) {
    const asset = await book.ensure(assets.floorplanImage, 'image')
    if (asset.assetId === null) pending.push('floorplanImage')
    else fields.floorplanImage = imageValue(asset.assetId, alt)
  }
  if (assets.floorplanPdf) {
    const asset = await book.ensure(assets.floorplanPdf, 'file')
    if (asset.assetId === null) pending.push('floorplanFile')
    else fields.floorplanFile = fileValue(asset.assetId)
  }
  return { fields, pending }
}

/**
 * listing.brochureUrl (how the site shows a listing brochure today): the CDN URL of the uploaded HubSpot
 * brochure. Without one, a URL the pipeline set earlier (a Sanity file URL in this dataset) is cleared and a
 * hand-set link is left alone.
 */
async function brochureUrlFields(ctx: Ctx, book: AssetBook, brochure: AttachmentFile | null, pair: ExistingPair): Promise<MediaFields> {
  if (brochure) {
    const asset = await book.ensure(brochure, 'file')
    if (asset.url === null) return { fields: { brochureUrl: undefined }, pending: ['brochureUrl'] }
    return { fields: { brochureUrl: asset.url }, pending: [] }
  }
  const current = currentDoc(pair)?.brochureUrl ?? null
  if (current !== null && current.startsWith(sanityFileUrlPrefix(ctx.client))) return { fields: { brochureUrl: undefined }, pending: [] }
  return { fields: {}, pending: [] }
}

// ---------------------------------------------------------------------------------------------
// Slugs
// ---------------------------------------------------------------------------------------------

async function planSlug(ctx: Ctx, pair: ExistingPair, candidate: string, scope: SlugScope, publishedId: string): Promise<string> {
  const existing = existingSlug(pair)
  if (existing !== null) return existing
  const collisions = await findSlugCollisions(ctx.client, candidate, scope, publishedId)
  if (collisions.length > 0) {
    throw new Error(
      `The page URL slug "${candidate}" for ${publishedId} is already used by ${collisions.join(', ')}. ` +
        'Slugs are never changed automatically: rename one of the records or set the slug by hand in Studio.'
    )
  }
  return candidate
}

// ---------------------------------------------------------------------------------------------
// Development bundle
// ---------------------------------------------------------------------------------------------

type UnitPlan = {
  record: ListingRecord
  label: string
  unitNumber: string
  documentId: string
  values: ListingValues
  valueWarnings: string[]
  assets: RecordAssets
  /** Parsed HubSpot Rooms Override, or null when the property is empty. */
  override: RoomsOverride | null
}

async function buildDevelopment(ctx: Ctx, bundle: DevelopmentBundle, attachments: AttachmentFile[]): Promise<BuildResult> {
  const development = bundle.development
  const problems: string[] = [...checkDevelopmentRecord(development)]
  const warnings: RecordWarning[] = []

  if (bundle.units.length === 0) {
    problems.push(`Development ${development.id} has no unit Listings: add at least one unit Listing and associate it with the Project.`)
  }
  const { eligible, skipped } = partitionUnits(bundle)
  if (bundle.units.length > 0 && eligible.length === 0) {
    problems.push(`Development ${development.id}: every unit is Internal Only or never published, so there is nothing to draft.`)
  }
  for (const unit of eligible) problems.push(...checkUnitRecord(unit))

  const grouped = groupAttachments(bundle, attachments)
  problems.push(...grouped.problems)
  warnings.push(...grouped.warnings)

  const developmentId = tryMap(problems, `Development ${development.id}`, () =>
    resolveDocumentId('development', development.id, development.sync.sanity_id)
  )
  const projectType = development.building.project_type ? mapProjectType(development.building.project_type) : undefined
  const dueDate = development.native.hs_target_due_date
  const deliveryDate = dueDate
    ? tryMap(problems, `Development ${development.id}`, () => mapDate(dueDate, 'Target due date'))
    : undefined
  if (!development.building.neighborhood) {
    warnings.push({ recordId: development.id, message: 'Neighborhood is empty, so the page shows none.' })
  }
  // City comes from the Project's Building City (checked in checkDevelopmentRecord), never from unit addresses.
  const city = development.building.building_city?.trim() ?? ''
  const company = bundle.company
  if (company === null) {
    warnings.push({ recordId: development.id, message: 'The Project has no associated Company, so the page shows no developer.' })
  }

  const units: UnitPlan[] = []
  const unitNumbers = new Map<string, string>()
  for (const unit of eligible) {
    const unitNumber = unit.unit.unit_number ?? ''
    const label = `Unit ${unitNumber || unit.id}`
    const where = `Unit Listing ${unit.id} (${unitNumber || 'no unit number'})`
    const valueWarnings: string[] = []
    const values = mapListingValues(unit, where, problems, valueWarnings)
    const documentId = tryMap(problems, where, () => resolveDocumentId('listing', unit.id, unit.sync.sanity_id))
    const override = roomsOverrideOf(unit, where, problems)
    const slugKey = unitNumber.trim().toLowerCase()
    if (slugKey && unitNumbers.has(slugKey)) {
      problems.push(`${where}: unit number ${unitNumber} is also used by Listing ${unitNumbers.get(slugKey)}.`)
    }
    unitNumbers.set(slugKey, unit.id)
    const assets = grouped.byRecord.get(unit.id)
    if (!assets) throw new Error(`No asset group for unit ${unit.id}`)
    if (documentId) units.push({ record: unit, label, unitNumber, documentId, values, valueWarnings, assets, override })
  }
  if (problems.length > 0) throw new PipelineInputError(problems)
  if (!developmentId) throw new Error('unreachable: development id missing without a problem')

  // The HubSpot Project Name is the building address: it is both the Sanity name and address, and the slug source.
  const address = development.native.hs_name ?? ''
  const developmentAssets = grouped.byRecord.get(development.id)
  if (!developmentAssets) throw new Error(`No asset group for development ${development.id}`)

  // Sanity reads: existing docs, ownership, slugs (before any model call).
  const existing = await fetchExisting(ctx.client, [developmentId, ...units.map((unit) => unit.documentId)])
  const pairOf = (id: string): ExistingPair => {
    const pair = existing.get(id)
    if (!pair) throw new Error(`No existing-document entry for ${id}`)
    return pair
  }
  verifyExisting(pairOf(developmentId), 'development', development.id, developmentId)
  for (const unit of units) {
    const pair = pairOf(unit.documentId)
    verifyExisting(pair, 'listing', unit.record.id, unit.documentId)
    const parentRef = currentDoc(pair)?.parentRef ?? null
    if (parentRef !== null && parentRef !== developmentId) {
      throw new Error(`Sanity listing ${unit.documentId} belongs to development ${parentRef}, not ${developmentId}`)
    }
  }
  const developmentSlugValue = await planSlug(ctx, pairOf(developmentId), developmentSlug(address), { kind: 'top' }, developmentId)
  const unitSlugs = new Map<string, string>()
  for (const unit of units) {
    const slug = await planSlug(ctx, pairOf(unit.documentId), unitSlug(unit.unitNumber), { kind: 'unit', parentId: developmentId }, unit.documentId)
    if ([...unitSlugs.values()].includes(slug)) throw new Error(`Two units of ${address} would share the slug "${slug}"`)
    unitSlugs.set(unit.documentId, slug)
  }

  // Website Copy plan (before any model call): HubSpot copy that does not parse stops the run here.
  const copyProblems: string[] = []
  const hasFinishData = Boolean(development.building.finish_highlights?.trim()) || developmentAssets.specSheets.length > 0
  const developmentPlan = planCopy(ctx, copyProblems, {
    record: 'development',
    where: `Project ${development.id}`,
    bag: development.copy,
    documentId: developmentId,
    pair: pairOf(developmentId),
    canFill: (key) => (key === 'finishes' && !hasFinishData ? 'HubSpot has no Finish Highlights or spec sheets to write it from' : null),
  })
  const unitPlans = new Map<string, PlannedCopy>()
  for (const unit of units) {
    unitPlans.set(
      unit.record.id,
      planCopy(ctx, copyProblems, {
        record: 'listing',
        where: `Unit Listing ${unit.record.id} (${unit.unitNumber || 'no unit number'})`,
        bag: unit.record.copy,
        documentId: unit.documentId,
        pair: pairOf(unit.documentId),
        canFill: () => null,
      })
    )
  }
  if (copyProblems.length > 0) throw new PipelineInputError(copyProblems)
  const unitPlanOf = (unit: UnitPlan): PlannedCopy => {
    const plan = unitPlans.get(unit.record.id)
    if (!plan) throw new Error(`No Website Copy plan for unit ${unit.record.id}`)
    return plan
  }

  // Floor plans.
  const floorplans = new Map<string, FloorplanOutcome | null>()
  await mapLimit(units, 2, async (unit) => {
    const outcome = await processFloorplan(ctx, unit.record, unit.assets, unit.label, unit.override)
    if (!outcome) warnings.push({ recordId: unit.record.id, message: 'No floor plan is attached, so the rooms table is empty.' })
    floorplans.set(unit.record.id, outcome)
  })

  // Development copy.
  const counts = computeDevelopmentUnitCounts(bundle)
  const developmentNotes = revisionNotesOf(development)
  const facts: DevelopmentFacts = {
    address,
    neighborhood: development.building.neighborhood,
    city,
    projectType: development.building.project_type ? development.building.project_type.replace(/_/g, ' ') : null,
    totalUnits: counts.totalUnits,
    estimatedDelivery: deliveryDate ?? null,
    sharedAmenities: development.building.shared_amenities ? splitLines(development.building.shared_amenities) : [],
    finishHighlights: development.building.finish_highlights ? splitLines(development.building.finish_highlights) : [],
    brief: development.native.hs_description?.trim() || null,
    // Ranges of the raw HubSpot values (already checked above), so `fingerprint.ts` computes the same summary.
    unitMix: unitMixOf(
      units.map((unit) => ({
        beds: unit.record.native.hs_bedrooms,
        baths: unit.record.native.hs_bathrooms,
        sqft: unit.record.native.hs_square_footage,
      }))
    ),
  }
  const developmentMissing = missingOf(developmentPlan)
  if (developmentMissing.length > 0) {
    const result = await generateDevelopmentCopy({
      facts,
      specSheets: developmentAssets.specSheets,
      revisionNotes: developmentNotes,
      fill: { kept: keptOf(developmentPlan, developmentFieldOf), missing: developmentMissing.map(developmentFieldOf) },
      cache: ctx.cache,
      ledger: ctx.ledger,
      purpose: `development-copy:${development.id}`,
    })
    warnings.push(...result.warnings.map((message) => ({ recordId: development.id, message })))
    const { fills } = result
    if (fills.headline !== undefined) fillValue(developmentPlan, 'headline', { kind: 'text', text: fills.headline })
    if (fills.architectureNarrative !== undefined) fillValue(developmentPlan, 'buildingDescription', { kind: 'text', text: fills.architectureNarrative })
    if (fills.finishPackages !== undefined) fillValue(developmentPlan, 'finishes', { kind: 'finishes', groups: fills.finishPackages })
    if (fills.seoTitle !== undefined) fillValue(developmentPlan, 'seoTitle', { kind: 'text', text: fills.seoTitle })
    if (fills.seoDescription !== undefined) fillValue(developmentPlan, 'seoDescription', { kind: 'text', text: fills.seoDescription })
  }
  warnings.push(...copyWarnings(developmentPlan, developmentNotes).map((message) => ({ recordId: development.id, message })))
  ctx.log(`development copy: ${developmentMissing.length} empty field(s) filled, ${developmentPlan.slots.length - developmentMissing.length} kept or skipped`)

  // Unit copy, with the building's final copy as do-not-repeat context.
  const narrative = developmentPlan.values.buildingDescription
  if (narrative === undefined || narrative.kind !== 'text') throw new Error(`Development ${development.id} has no building description after Generate`)
  const finishes = developmentPlan.values.finishes
  const developmentContext: DevelopmentContext = {
    address,
    neighborhood: development.building.neighborhood,
    architectureNarrative: narrative.text,
    sharedAmenities: facts.sharedAmenities,
    finishPackageTitles: finishes?.kind === 'finishes' ? finishes.groups.map((group) => group.title) : [],
  }
  await mapLimit(units, 2, async (unit) => {
    const plan = unitPlanOf(unit)
    const notes = revisionNotesOf(unit.record)
    const missing = missingOf(plan)
    if (missing.length > 0) {
      const floorplan = floorplans.get(unit.record.id) ?? null
      const result = await generateUnitCopy({
        facts: {
          unitNumber: unit.unitNumber,
          beds: unit.values.beds ?? null,
          baths: unit.values.baths ?? null,
          sqft: unit.values.sqft ?? null,
          floor: unit.record.unit.unit_floor,
          exposure: unit.record.unit.exposure,
          outdoorSpace: unit.record.unit.outdoor_space,
          parking: unit.record.unit.parking,
          interiorLevels: floorplan?.levels ?? [],
          rooms: (floorplan?.rooms ?? []).map((room) => ({ name: room.name, level: room.level, dimensionsRaw: room.dimensionsRaw })),
        },
        development: developmentContext,
        revisionNotes: notes,
        fill: { kept: keptOf(plan, textFieldOf), missing: missing.map(textFieldOf) },
        cache: ctx.cache,
        ledger: ctx.ledger,
        purpose: `unit-copy:${unit.record.id}`,
      })
      applyTextFills(plan, result.fills)
      warnings.push(...result.warnings.map((message) => ({ recordId: unit.record.id, message })))
    }
    warnings.push(...copyWarnings(plan, notes).map((message) => ({ recordId: unit.record.id, message })))
  })

  // Alt text.
  const neighborhoodText = development.building.neighborhood ? `, ${development.building.neighborhood}, ${city}` : `, ${city}`
  const developmentAlts = await generatePhotoText({
    photos: developmentAssets.photos,
    subject: `The residential building at ${address}${neighborhoodText}.`,
    cache: ctx.cache,
    ledger: ctx.ledger,
    purpose: `alt-text:${development.id}`,
  })
  const unitAlts = new Map<string, Map<string, PhotoText>>()
  for (const unit of units) {
    unitAlts.set(
      unit.record.id,
      await generatePhotoText({
        photos: unit.assets.photos,
        subject: `${unit.label} in the building at ${address}${neighborhoodText}.`,
        cache: ctx.cache,
        ledger: ctx.ledger,
        purpose: `alt-text:${unit.record.id}`,
      })
    )
  }

  // Assets (uploads happen only now, after every model call succeeded).
  const book = new AssetBook(ctx)
  const developmentPhotos = await photoFields(book, developmentAssets.photos, developmentAlts)
  const developmentPending = [...developmentPhotos.pending]
  let brochureFile: FieldValue | undefined
  if (developmentAssets.brochure) {
    const asset = await book.ensure(developmentAssets.brochure, 'file')
    if (asset.assetId === null) developmentPending.push('brochureFile')
    else brochureFile = fileValue(asset.assetId)
  }

  const developmentPair = pairOf(developmentId)
  const developmentPublished = developmentPair.published !== null
  const specs: { spec: DraftSpec; outcome: Omit<DocumentOutcome, 'mode' | 'slug'> }[] = []
  specs.push({
    spec: {
      type: 'development',
      publishedId: developmentId,
      hubspotId: development.id,
      slug: developmentSlugValue,
      pending: developmentPending,
      fields: {
        hubspotId: development.id,
        name: address,
        address,
        neighborhood: orUnset(development.building.neighborhood),
        city,
        developer: orUnset(company?.name),
        isHalcyonProject: company !== null && isHalcyonCompany(company.id),
        projectType,
        totalUnits: counts.totalUnits,
        unitsAvailable: counts.unitsAvailable,
        estimatedDeliveryDate: deliveryDate,
        sharedAmenities: facts.sharedAmenities.length > 0 ? facts.sharedAmenities : undefined,
        ...sanityCopyFields('development', developmentPlan.values, currentDoc(developmentPair)),
        brochureFile,
        ...developmentPhotos.fields,
      },
    },
    outcome: {
      hubspotId: development.id,
      hubspotObjectTypeId: development.objectTypeId,
      role: 'development',
      type: 'development',
      documentId: developmentId,
      draftId: `drafts.${developmentId}`,
      unitNumber: null,
      statusType: null,
      rooms: 0,
      roomsSource: 'none',
      interiorLevels: [],
      correctionsApplied: [],
      revisionNotesSha: developmentNotes ? sha256Short(developmentNotes) : null,
      pendingFields: developmentPending,
      copy: copyOutcomes(developmentPlan),
    },
  })

  const parentReference: FieldValue = developmentPublished
    ? { _type: 'reference', _ref: developmentId }
    : { _type: 'reference', _ref: developmentId, _weak: true, _strengthenOnPublish: { type: 'development' } }

  for (const unit of units) {
    const floorplan = floorplans.get(unit.record.id) ?? null
    const plan = unitPlanOf(unit)
    const alts = unitAlts.get(unit.record.id)
    const slug = unitSlugs.get(unit.documentId)
    if (!alts || slug === undefined) throw new Error(`Missing generated data for unit ${unit.record.id}`)
    const photos = await photoFields(book, unit.assets.photos, alts)
    const plans = await floorplanFields(book, unit.assets, `Floor plan of ${unit.label} at ${address}`)
    const brochure = await brochureUrlFields(ctx, book, unit.assets.brochure, pairOf(unit.documentId))
    const pending = [...photos.pending, ...plans.pending, ...brochure.pending]
    const notes = revisionNotesOf(unit.record)
    const record = unit.record
    specs.push({
      spec: {
        type: 'listing',
        publishedId: unit.documentId,
        hubspotId: record.id,
        slug,
        pending,
        fields: {
          hubspotId: record.id,
          listingType: 'developmentUnit',
          parentDevelopment: parentReference,
          unitNumber: unit.unitNumber,
          price: unit.values.price,
          beds: unit.values.beds,
          baths: unit.values.baths,
          sqft: unit.values.sqft,
          statusType: unit.values.statusType,
          mlsNumber: orUnset(record.unit.mls_number),
          hoaMonthly: orUnset(record.unit.hoa_monthly),
          annualTaxes: orUnset(record.unit.annual_taxes),
          parking: orUnset(record.unit.parking),
          outdoorSpace: orUnset(record.unit.outdoor_space),
          exposure: orUnset(record.unit.exposure),
          floor: orUnset(record.unit.unit_floor),
          rooms: floorplan && floorplan.rooms.length > 0 ? floorplan.rooms : undefined,
          ...sanityCopyFields('listing', plan.values, currentDoc(pairOf(unit.documentId))),
          ...plans.fields,
          ...photos.fields,
          ...brochure.fields,
        },
      },
      outcome: {
        hubspotId: record.id,
        hubspotObjectTypeId: record.objectTypeId,
        role: 'unit',
        type: 'listing',
        documentId: unit.documentId,
        draftId: `drafts.${unit.documentId}`,
        unitNumber: unit.unitNumber,
        statusType: unit.values.statusType ?? null,
        rooms: floorplan?.rooms.length ?? 0,
        roomsSource: floorplan?.roomsSource ?? 'none',
        interiorLevels: floorplan?.levels ?? [],
        correctionsApplied: floorplan?.diff ?? [],
        revisionNotesSha: notes ? sha256Short(notes) : null,
        pendingFields: pending,
        copy: copyOutcomes(plan),
      },
    })
    for (const message of [...unit.valueWarnings, ...(floorplan?.warnings ?? [])]) warnings.push({ recordId: record.id, message })
  }

  const result = await commit(ctx, specs, existing, warnings, skipped, book)

  // Notes.
  const run = runNote(ctx, result.transactionId)
  const unitSections = units.map((unit): RecordNoteInput => {
    const outcome = result.documents.find((doc) => doc.hubspotId === unit.record.id)
    const floorplan = floorplans.get(unit.record.id) ?? null
    if (!outcome) throw new Error(`No outcome for unit ${unit.record.id}`)
    const lines = [
      `Draft ${outcome.documentId} (${outcome.mode}), page /inventory/${developmentSlugValue}/${outcome.slug}.`,
      floorplan ? roomsLine(floorplan.rooms.length, floorplan.levels, floorplan.hasRoofDeck, floorplan.roomsSource) : 'Floor plan: none attached.',
      copySlotsLine(unitPlanOf(unit).slots, unitPlanOf(unit).filled),
    ]
    const corrections = correctionsLine(outcome.correctionsApplied)
    if (corrections) lines.push(corrections)
    if (outcome.revisionNotesSha) lines.push(`Revision notes used (${outcome.revisionNotesSha}).`)
    return {
      heading: `${unit.label}`,
      lines,
      warnings: result.warnings.filter((warning) => warning.recordId === unit.record.id).map((warning) => warning.message),
    }
  })
  const developmentOutcome = result.documents.find((doc) => doc.role === 'development')
  if (!developmentOutcome) throw new Error('No development outcome')
  const developmentSection: RecordNoteInput = {
    heading: `${address} (development)`,
    lines: [
      `Draft ${developmentOutcome.documentId} (${developmentOutcome.mode}), page /inventory/${developmentSlugValue}.`,
      `${units.length} unit draft${units.length === 1 ? '' : 's'}; ${counts.unitsAvailable} of ${counts.totalUnits} units available.`,
      copySlotsLine(developmentPlan.slots, developmentPlan.filled),
      ...(developmentOutcome.revisionNotesSha ? [`Revision notes used (${developmentOutcome.revisionNotesSha}).`] : []),
      ...skipped.map((unit) => `Skipped unit ${unit.unitNumber ?? unit.hubspotId}: ${unit.reason}.`),
    ],
    warnings: result.warnings.filter((warning) => warning.recordId === development.id).map((warning) => warning.message),
  }
  result.notesByRecord[development.id] = renderNotes(run, [developmentSection, ...unitSections])
  for (const [index, unit] of units.entries()) {
    result.notesByRecord[unit.record.id] = renderNotes(run, [
      { heading: `${address} (development)`, lines: [`Building copy is on the development draft ${developmentId}.`], warnings: [] },
      unitSections[index],
    ])
  }
  return result
}

// ---------------------------------------------------------------------------------------------
// Standalone bundle
// ---------------------------------------------------------------------------------------------

async function buildStandalone(ctx: Ctx, bundle: StandaloneBundle, attachments: AttachmentFile[]): Promise<BuildResult> {
  const listing = bundle.listing
  const problems = checkStandaloneRecord(listing)
  const warnings: RecordWarning[] = []
  const grouped = groupAttachments(bundle, attachments)
  problems.push(...grouped.problems)
  warnings.push(...grouped.warnings)
  const where = `Listing ${listing.id}`
  const valueWarnings: string[] = []
  const values = mapListingValues(listing, where, problems, valueWarnings)
  const documentId = tryMap(problems, where, () => resolveDocumentId('listing', listing.id, listing.sync.sanity_id))
  const override = roomsOverrideOf(listing, where, problems)
  if (problems.length > 0) throw new PipelineInputError(problems)
  if (!documentId) throw new Error('unreachable: listing id missing without a problem')
  warnings.push(...valueWarnings.map((message) => ({ recordId: listing.id, message })))

  // Optional in HubSpot (user decision 2026-12-15): null leaves the page without a home type.
  const listingType = listing.unit.listing_type
  const address = listing.native.hs_address_1 ?? ''
  const unitNumber = listing.unit.unit_number
  if (listingType === 'condo' && !unitNumber) {
    warnings.push({ recordId: listing.id, message: 'Condo has no Unit Number, so the page URL has no unit.' })
  }
  const assets = grouped.byRecord.get(listing.id)
  if (!assets) throw new Error(`No asset group for listing ${listing.id}`)
  const label = unitNumber ? `${address} #${unitNumber}` : address

  const existing = await fetchExisting(ctx.client, [documentId])
  const pair = existing.get(documentId)
  if (!pair) throw new Error(`No existing-document entry for ${documentId}`)
  verifyExisting(pair, 'listing', listing.id, documentId)
  if (currentDoc(pair)?.parentRef) {
    throw new Error(`Sanity listing ${documentId} is a development unit, but HubSpot Listing ${listing.id} has no Development`)
  }
  // A single-family home's URL never carries a unit; any other listing's does when it has one.
  const slug = await planSlug(ctx, pair, standaloneSlug(address, listingType === 'sfh' ? null : unitNumber), { kind: 'top' }, documentId)

  // Website Copy plan (before any model call).
  const copyProblems: string[] = []
  const plan = planCopy(ctx, copyProblems, { record: 'listing', where, bag: listing.copy, documentId, pair, canFill: () => null })
  if (copyProblems.length > 0) throw new PipelineInputError(copyProblems)

  const floorplan = await processFloorplan(ctx, listing, assets, label, override)
  if (!floorplan) warnings.push({ recordId: listing.id, message: 'No floor plan is attached, so the rooms table is empty.' })
  const notes = revisionNotesOf(listing)
  const facts: ListingFacts = {
    propertyType: listingType === null ? null : listingType === 'condo' ? 'Condo' : 'Single-family home',
    address,
    unitNumber,
    neighborhood: listing.native.hs_neighborhood,
    city: listing.native.hs_city,
    beds: values.beds ?? null,
    baths: values.baths ?? null,
    sqft: values.sqft ?? null,
    yearBuilt: listing.native.hs_year_built,
    floor: listing.unit.unit_floor,
    exposure: listing.unit.exposure,
    outdoorSpace: listing.unit.outdoor_space,
    parking: listing.unit.parking,
    interiorLevels: floorplan?.levels ?? [],
    rooms: (floorplan?.rooms ?? []).map((room) => ({ name: room.name, level: room.level, dimensionsRaw: room.dimensionsRaw })),
  }
  const missing = missingOf(plan)
  if (missing.length > 0) {
    const result = await generateListingCopy({
      facts,
      specSheets: assets.specSheets,
      revisionNotes: notes,
      fill: { kept: keptOf(plan, textFieldOf), missing: missing.map(textFieldOf) },
      cache: ctx.cache,
      ledger: ctx.ledger,
      purpose: `listing-copy:${listing.id}`,
    })
    applyTextFills(plan, result.fills)
    warnings.push(...result.warnings.map((message) => ({ recordId: listing.id, message })))
  }
  warnings.push(...copyWarnings(plan, notes).map((message) => ({ recordId: listing.id, message })))
  const alts = await generatePhotoText({
    photos: assets.photos,
    subject: `${facts.propertyType ? `${facts.propertyType} at ` : ''}${label}${facts.neighborhood ? `, ${facts.neighborhood}` : ''}${facts.city ? `, ${facts.city}` : ''}.`,
    cache: ctx.cache,
    ledger: ctx.ledger,
    purpose: `alt-text:${listing.id}`,
  })

  const book = new AssetBook(ctx)
  const photos = await photoFields(book, assets.photos, alts)
  const plans = await floorplanFields(book, assets, `Floor plan of ${label}`)
  const brochure = await brochureUrlFields(ctx, book, assets.brochure, pair)
  const pending = [...photos.pending, ...plans.pending, ...brochure.pending]
  const spec: DraftSpec = {
    type: 'listing',
    publishedId: documentId,
    hubspotId: listing.id,
    slug,
    pending,
    fields: {
      hubspotId: listing.id,
      listingType: orUnset(listingType),
      parentDevelopment: undefined,
      address,
      neighborhood: orUnset(listing.native.hs_neighborhood),
      city: orUnset(listing.native.hs_city),
      unitNumber: orUnset(unitNumber),
      price: values.price,
      beds: values.beds,
      baths: values.baths,
      sqft: values.sqft,
      statusType: values.statusType,
      mlsNumber: orUnset(listing.unit.mls_number),
      hoaMonthly: orUnset(listing.unit.hoa_monthly),
      annualTaxes: orUnset(listing.unit.annual_taxes),
      parking: orUnset(listing.unit.parking),
      outdoorSpace: orUnset(listing.unit.outdoor_space),
      exposure: orUnset(listing.unit.exposure),
      floor: orUnset(listing.unit.unit_floor),
      rooms: floorplan && floorplan.rooms.length > 0 ? floorplan.rooms : undefined,
      ...sanityCopyFields('listing', plan.values, currentDoc(pair)),
      ...plans.fields,
      ...photos.fields,
      ...brochure.fields,
    },
  }
  for (const message of floorplan?.warnings ?? []) warnings.push({ recordId: listing.id, message })
  const result = await commit(
    ctx,
    [
      {
        spec,
        outcome: {
          hubspotId: listing.id,
          hubspotObjectTypeId: listing.objectTypeId,
          role: 'standalone',
          type: 'listing',
          documentId,
          draftId: `drafts.${documentId}`,
          unitNumber,
          statusType: values.statusType ?? null,
          rooms: floorplan?.rooms.length ?? 0,
        roomsSource: floorplan?.roomsSource ?? 'none',
          interiorLevels: floorplan?.levels ?? [],
          correctionsApplied: floorplan?.diff ?? [],
          revisionNotesSha: notes ? sha256Short(notes) : null,
          pendingFields: pending,
          copy: copyOutcomes(plan),
        },
      },
    ],
    existing,
    warnings,
    [],
    book
  )
  const outcome = result.documents[0]
  const lines = [
    `Draft ${outcome.documentId} (${outcome.mode}), page /inventory/${outcome.slug}.`,
    floorplan ? roomsLine(floorplan.rooms.length, floorplan.levels, floorplan.hasRoofDeck, floorplan.roomsSource) : 'Floor plan: none attached.',
    copySlotsLine(plan.slots, plan.filled),
  ]
  const corrections = correctionsLine(outcome.correctionsApplied)
  if (corrections) lines.push(corrections)
  if (outcome.revisionNotesSha) lines.push(`Revision notes used (${outcome.revisionNotesSha}).`)
  result.notesByRecord[listing.id] = renderNotes(runNote(ctx, result.transactionId), [
    { heading: label, lines, warnings: result.warnings.map((warning) => warning.message) },
  ])
  return result
}

// ---------------------------------------------------------------------------------------------
// Commit
// ---------------------------------------------------------------------------------------------

async function commit(
  ctx: Ctx,
  specs: { spec: DraftSpec; outcome: Omit<DocumentOutcome, 'mode' | 'slug'> }[],
  existing: Map<string, ExistingPair>,
  warnings: RecordWarning[],
  skippedUnits: SkippedUnit[],
  book: AssetBook
): Promise<BuildResult> {
  const actions: Action[] = []
  const documents: DocumentOutcome[] = []
  for (const { spec, outcome } of specs) {
    const pair = existing.get(spec.publishedId)
    if (!pair) throw new Error(`No existing-document entry for ${spec.publishedId}`)
    const planned = planDraftAction(spec, pair)
    actions.push(planned.action)
    documents.push({ ...outcome, mode: planned.mode, slug: planned.slug })
  }
  await assertRevisionsUnchanged(ctx.client, existing)
  const transactionId = await writeDrafts(ctx.client, actions, { dryRun: ctx.dryRun })
  ctx.log(`${ctx.dryRun ? 'dry-run ' : ''}transaction ${transactionId}: ${actions.length} draft action(s)`)
  return {
    dataset: ctx.dataset,
    dryRun: ctx.dryRun,
    transactionId,
    documents,
    skippedUnits,
    warnings,
    notesByRecord: {},
    assets: book.ensured,
    usage: { calls: ctx.ledger.calls, totals: ctx.ledger.totals() },
    cache: { label: ctx.cache.label, skippedWrites: ctx.cache.skippedWrites },
  }
}

function runNote(ctx: Ctx, transactionId: string): RunNoteInput {
  return { generatedAt: ctx.now, dataset: ctx.dataset, dryRun: ctx.dryRun, transactionId, usage: ctx.ledger.totals() }
}

// ---------------------------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------------------------

export async function buildDrafts(input: BuildInput, options: BuildOptions): Promise<BuildResult> {
  const client = createPipelineClient(options.dataset)
  const ctx: Ctx = {
    client,
    cache: options.cache ?? createSanityAiCache(client, { dryRun: options.dryRun }),
    ledger: new UsageLedger(),
    log: options.log ?? (() => undefined),
    dryRun: options.dryRun,
    dataset: options.dataset,
    now: options.now ?? new Date(),
    copyEntries: options.copyEntries,
  }
  return input.bundle.kind === 'development'
    ? buildDevelopment(ctx, input.bundle, input.attachments)
    : buildStandalone(ctx, input.bundle, input.attachments)
}
