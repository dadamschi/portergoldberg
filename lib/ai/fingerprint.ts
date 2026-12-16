/**
 * Bundle fingerprints for the HubSpot "Website Out of Date" flag (user decision 2026-12-13).
 *
 * Contract between lib/ai (owner: implements these) and lib/listing-sync (consumer):
 * - At Generate, the sync engine stores `fingerprintBundle(input)` of the exact BuildInput it gave buildDrafts.
 * - Each scan recomputes it for Draft Ready / Published bundles and calls `compareFingerprints`. A non-empty
 *   `changed` list sets `website_out_of_date` and an AI Sync Notes block; Generate clears it.
 *
 * Everything here is pure: metadata only (never calls `AttachmentFile.load`), no AI, no network, no Sanity.
 *
 * What a fingerprint covers: every HubSpot input that Generate turns into the website draft (AI inputs and the
 * page facts Generate copies as-is), and which units are drafted. What it leaves out: the fields the sync
 * already copies by itself (price, MLS Number, Website Listing Status; a status change that adds or removes a
 * unit from the draft still counts, as that unit joining or leaving) and the fields the sync writes (website_status, ai_sync_notes, website_preview_url, live_website_url, sanity_id,
 * last_synced_at, website_out_of_date).
 *
 * How the pieces mirror the cache keys (A4, 2026-12-13): each AI piece lists exactly the HubSpot inputs of one
 * cached model call, so a piece's hash changes when, and only when, Generate would make that call again:
 * - floor plan reading (`floorplan/extract.ts`): the plan file, the unit label (Unit Number) and Unit Floor.
 *   No piece when Rooms Override is set or no plan is attached (no reading call then).
 * - room size corrections (`floorplan/corrections.ts`): the reading's inputs plus Revision Notes, only when the
 *   notes mention a size (`notesMentionSizes`), as the builder does.
 * - unit / listing Website Copy: the record's facts, its rooms (the plan file, or Rooms Override when set), its
 *   Revision Notes; a unit also the building Name and Neighborhood. Never the building copy (`copy/unit.ts`).
 * - building Website Copy: building facts, the unit-mix summary (`copy/unit-mix.ts`), Revision Notes, spec sheets.
 *
 * Website Copy (decision 2026-12-16): the HubSpot Website Copy fields are OUTPUTS, never inputs: editing them never
 * flags a record (the sync mirrors them). Copy pieces have kind `copy`: their facts changing does not mean Generate
 * redoes them (Generate never replaces filled copy), only that the copy may mention the old facts; the block lists
 * them as `copyMayBeStale`. Version 2: `kind` replaced the `ai` flag.
 * - photo captions (`copy/alt-text.ts`): the record's photos and the words of its subject line.
 * Prompt versions and instructions are code, not HubSpot inputs: a deploy never flags a record.
 * Known approximations: photo order is not tracked (a reorder re-runs captions but is not flagged); a features-only
 * edit in Rooms Override is reported as a description redo although that call is a cache hit; a gallery larger than
 * 8 photos is one "photo captions" piece although it is several calls.
 */

import { createHash } from 'node:crypto'
import { computeDevelopmentUnitCounts, type DevelopmentBundle, type StandaloneBundle } from '../hubspot/bundle'
import type { DevelopmentCompany } from '../hubspot/companies'
import { LISTING_TYPE_OPTIONS, PROJECT_TYPE_OPTIONS } from '../hubspot/listing-properties'
import type { ListingRecord } from '../hubspot/records'
import { unitMixHubSpotRanges, unitMixOf } from './copy/unit-mix'
import { notesMentionSizes } from './floorplan/corrections'
import { hasRoomsOverride } from './floorplan/override'
import {
  fileDisplayName,
  fileLabel,
  groupAttachments,
  partitionUnits,
  revisionNotesOf,
  type AttachmentFile,
  type BuildInput,
  type RecordAssets,
} from './inputs'
import { mapDate, splitLines } from './mapping'

export const FINGERPRINT_VERSION = 2

/** `ai`: Generate redoes it with the AI. `copy`: Website Copy written from these facts (never redone). `facts`: page facts. */
export type PieceKind = 'ai' | 'copy' | 'facts'

export type FingerprintPiece = {
  /**
   * Agent-facing name of what Generate produces from these inputs, e.g. "Building description",
   * "Unit #2 description", "Unit #2 floor plan reading", "Building photo captions", "Unit #2 page facts".
   */
  label: string
  kind: PieceKind
  /**
   * Agent-facing input name → value as text, with HubSpot field labels, e.g.
   * { "Bedrooms (#2)": "2", "Floor plan (#2)": "plan.jpg, updated 2026-12-13 20:10", "Revision Notes": null }.
   * The same input name always has the same value in every piece that uses it.
   */
  inputs: Record<string, string | null>
  /** sha256 hex of `inputs` serialized with sorted keys. */
  hash: string
}

export type BundleFingerprint = {
  version: typeof FINGERPRINT_VERSION
  /**
   * Stable piece keys, e.g. "development-copy", "development-photos", "unit-copy:<listingId>",
   * "unit-floorplan:<listingId>", "unit-photos:<listingId>", "unit-facts:<listingId>", "listing-copy".
   */
  pieces: Record<string, FingerprintPiece>
}

export type FingerprintChange = {
  /**
   * Field-level changes, each input name once, in a stable order, e.g.
   * { label: "Bedrooms (#2)", before: "2", after: "3" }. A unit that joins or leaves the draft is one entry,
   * e.g. { label: "Unit #3", before: null, after: "added to the website draft" }. Empty = up to date.
   */
  changed: { label: string; before: string | null; after: string | null }[]
  /** Labels of the AI pieces Generate would redo (floor plan readings, corrections, captions), in a stable order. */
  aiRedo: string[]
  /** Labels of the Website Copy pieces whose facts changed: the copy may mention old facts. Never redone by Generate. */
  copyMayBeStale: string[]
}

// ---------------------------------------------------------------------------------------------
// Values (agent-facing text; the hash covers exactly what is shown)
// ---------------------------------------------------------------------------------------------

type Input = readonly [label: string, value: string | null]

/** Values from the property catalog shown with their HubSpot labels. */
function optionLabel(options: readonly { value: string; label: string }[], value: string | null): string | null {
  if (value === null) return null
  const option = options.find((candidate) => candidate.value === value)
  if (!option) throw new Error(`HubSpot value "${value}" is not in the property catalog (lib/hubspot/listing-properties.ts)`)
  return option.label
}

function plain(value: number | null): string | null {
  return value === null ? null : String(value)
}

function grouped(value: number | null): string | null {
  return value === null ? null : value.toLocaleString('en-US')
}

function trimmed(value: string | null): string | null {
  const text = value?.trim() ?? ''
  return text.length > 0 ? text : null
}

/** "One per line" textareas as Generate reads them (`splitLines`): bullets and blank lines do not count. */
function lineList(value: string | null): string | null {
  const lines = value === null ? [] : splitLines(value)
  return lines.length > 0 ? lines.join('\n') : null
}

/** Rooms Override as typed, without blank lines and edge spaces (which the parser ignores). */
function overrideText(value: string | null): string | null {
  if (!hasRoomsOverride(value)) return null
  return value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join('\n')
}

/** "2026-12-13 20:10:05 UTC" (milliseconds only when not zero, so equal times give equal text). */
function utcTime(file: AttachmentFile): string {
  const time = Date.parse(file.updatedAt)
  if (Number.isNaN(time)) throw new Error(`HubSpot file ${file.fileId} has updatedAt "${file.updatedAt}", which is not a date`)
  const iso = new Date(time).toISOString()
  const ms = iso.slice(20, 23)
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)}${ms === '000' ? '' : `.${ms}`} UTC`
}

/** File identity as the cache keys and the asset dedupe see it: file id and last change. */
function fileValue(file: AttachmentFile | null): string | null {
  return file === null ? null : `${fileLabel(file)}, updated ${utcTime(file)}`
}

/** One input per file, e.g. `Photo "kitchen.jpg" (#2)`; the file id is added when two files share a name. */
function fileInputs(base: string, files: AttachmentFile[], at: (base: string) => string): Input[] {
  const counts = new Map<string, number>()
  for (const file of files) counts.set(fileDisplayName(file), (counts.get(fileDisplayName(file)) ?? 0) + 1)
  return files.map((file) => {
    const name = fileDisplayName(file)
    const duplicate = (counts.get(name) ?? 0) > 1 ? ` (file ${file.fileId})` : ''
    return [at(`${base} "${name}"${duplicate}`), fileValue(file)]
  })
}

function companyValue(company: DevelopmentCompany | null): string | null {
  return company === null ? null : `${company.name} (company ${company.id})`
}

// ---------------------------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------------------------

function hashInputs(inputs: Record<string, string | null>): string {
  // Sorted [name, value] pairs: key order never matters and integer-like names cannot be reordered.
  const pairs = Object.keys(inputs)
    .sort()
    .map((name) => [name, inputs[name]])
  return createHash('sha256').update(JSON.stringify(pairs)).digest('hex')
}

class PieceSet {
  readonly pieces: Record<string, FingerprintPiece> = {}

  add(key: string, label: string, kind: PieceKind, inputs: readonly Input[]): void {
    if (key in this.pieces) throw new Error(`Fingerprint piece ${key} is built twice`)
    const record: Record<string, string | null> = {}
    for (const [name, value] of inputs) {
      if (name in record && record[name] !== value) throw new Error(`Fingerprint input "${name}" has two values in ${key}`)
      record[name] = value
    }
    this.pieces[key] = { label, kind, inputs: record, hash: hashInputs(record) }
  }
}

function assetsOf(byRecord: Map<string, RecordAssets>, recordId: string): RecordAssets {
  const assets = byRecord.get(recordId)
  if (!assets) throw new Error(`No asset group for HubSpot record ${recordId}`)
  return assets
}

/** Inputs every listing has (unit or standalone), labelled through `at` ("Bedrooms (#2)" or "Bedrooms"). */
function listingInputs(listing: ListingRecord, assets: RecordAssets, at: (base: string) => string) {
  // Same choices as the builder: the image is read when there is one; Rooms Override replaces the reading.
  const source = assets.floorplanImage ?? assets.floorplanPdf
  const override = overrideText(listing.unit.rooms_override)
  const notes = revisionNotesOf(listing)
  const readsFloorplan = source !== null && override === null
  return {
    unitNumber: [at('Unit Number'), listing.unit.unit_number],
    beds: [at('Bedrooms'), plain(listing.native.hs_bedrooms)],
    baths: [at('Bathrooms'), plain(listing.native.hs_bathrooms)],
    sqft: [at('Square Footage'), grouped(listing.native.hs_square_footage)],
    floor: [at('Unit Floor'), listing.unit.unit_floor],
    exposure: [at('Exposure'), listing.unit.exposure],
    outdoor: [at('Outdoor Space'), listing.unit.outdoor_space],
    parking: [at('Parking'), listing.unit.parking],
    hoa: [at('Monthly HOA'), grouped(listing.unit.hoa_monthly)],
    taxes: [at('Annual Taxes'), grouped(listing.unit.annual_taxes)],
    floorPlan: [at('Floor Plan'), fileValue(source)],
    // A PDF next to an image is only uploaded (floorplanFile); the image is the one the AI reads.
    floorPlanPdf: [at('Floor Plan PDF'), assets.floorplanImage && assets.floorplanPdf ? fileValue(assets.floorplanPdf) : null],
    roomsOverride: [at('Rooms Override'), override],
    notes: [at('Revision Notes'), notes],
    brochure: [at('Brochure'), fileValue(assets.brochure)],
    photos: fileInputs('Photo', assets.photos, at),
    readsFloorplan,
    correctsSizes: readsFloorplan && notes !== null && notesMentionSizes(notes),
  } as const satisfies Record<string, Input | Input[] | boolean>
}

type ListingInputs = ReturnType<typeof listingInputs>

/** Rooms come from Rooms Override when set, otherwise from the floor plan file (through the reading). */
function roomsInputs(listing: ListingInputs): Input[] {
  return listing.roomsOverride[1] === null ? [listing.floorPlan, listing.roomsOverride] : [listing.roomsOverride]
}

function listingPageFacts(listing: ListingInputs): Input[] {
  return [
    listing.unitNumber,
    listing.beds,
    listing.baths,
    listing.sqft,
    listing.hoa,
    listing.taxes,
    listing.parking,
    listing.outdoor,
    listing.exposure,
    listing.floor,
    listing.floorPlan,
    listing.floorPlanPdf,
    listing.roomsOverride,
    listing.brochure,
  ]
}

type UnitScope = { name: string; suffix: string }

/** "Unit #2" / "(#2)"; a unit number used twice adds the listing id, so input names stay unique. */
function unitScopes(units: ListingRecord[]): Map<string, UnitScope> {
  const numberOf = (unit: ListingRecord): string | null => trimmed(unit.unit.unit_number?.replace(/^\s*#/, '') ?? null)
  const counts = new Map<string, number>()
  for (const unit of units) {
    const number = numberOf(unit)
    if (number !== null) counts.set(number, (counts.get(number) ?? 0) + 1)
  }
  const scopes = new Map<string, UnitScope>()
  for (const unit of units) {
    const number = numberOf(unit)
    if (number === null) scopes.set(unit.id, { name: `Unit (listing ${unit.id})`, suffix: `(listing ${unit.id})` })
    else if ((counts.get(number) ?? 0) > 1) scopes.set(unit.id, { name: `Unit #${number} (listing ${unit.id})`, suffix: `(#${number}, listing ${unit.id})` })
    else scopes.set(unit.id, { name: `Unit #${number}`, suffix: `(#${number})` })
  }
  return scopes
}

function developmentPieces(bundle: DevelopmentBundle, attachments: AttachmentFile[]): Record<string, FingerprintPiece> {
  const development = bundle.development
  const building = development.building
  const { byRecord } = groupAttachments(bundle, attachments)
  // Which units are drafted: Internal Only and never-published statuses are left out, as in the builder.
  const { eligible } = partitionUnits(bundle)
  const developmentAssets = assetsOf(byRecord, development.id)
  const dueDate = development.native.hs_target_due_date
  const at = (base: string) => `${base} (building)`

  const name: Input = [at('Name'), development.native.hs_name]
  const city: Input = ['Building City', trimmed(building.building_city)]
  const neighborhood: Input = [at('Neighborhood'), building.neighborhood]
  const projectType: Input = ['Project Type', optionLabel(PROJECT_TYPE_OPTIONS, building.project_type)]
  const deliveryDate: Input = [at('Target due date'), dueDate ? mapDate(dueDate, 'Target due date') : null]
  const company: Input = [at('Company'), companyValue(bundle.company)]
  const unitCount: Input = [at('Number of units'), String(computeDevelopmentUnitCounts(bundle).totalUnits)]
  const ranges = unitMixHubSpotRanges(
    unitMixOf(eligible.map((unit) => ({ beds: unit.native.hs_bedrooms, baths: unit.native.hs_bathrooms, sqft: unit.native.hs_square_footage })))
  )
  const unitMix: Input[] = [
    [at('Bedroom range'), ranges.bedrooms],
    [at('Bathroom range'), ranges.bathrooms],
    [at('Square footage range'), ranges.squareFootage],
  ]
  const brief: Input = [at('Description'), trimmed(development.native.hs_description)]
  const amenities: Input = ['Shared Amenities', lineList(building.shared_amenities)]
  const finishes: Input = ['Finish Highlights', lineList(building.finish_highlights)]
  const brochure: Input = [at('Brochure'), fileValue(developmentAssets.brochure)]
  const notes: Input = [at('Revision Notes'), revisionNotesOf(development)]
  const specSheets = fileInputs('Spec sheet', developmentAssets.specSheets, at)
  const photos = fileInputs('Photo', developmentAssets.photos, at)

  const set = new PieceSet()
  set.add('development-copy', 'Building Website Copy', 'copy', [
    name,
    neighborhood,
    city,
    projectType,
    unitCount,
    deliveryDate,
    amenities,
    finishes,
    brief,
    ...unitMix,
    notes,
    ...specSheets,
  ])
  if (photos.length > 0) set.add('development-photos', 'Building photo captions', 'ai', [name, neighborhood, city, ...photos])
  set.add('development-facts', 'Building page facts', 'facts', [
    name,
    city,
    neighborhood,
    projectType,
    company,
    unitCount,
    deliveryDate,
    amenities,
    brochure,
  ])

  const scopes = unitScopes(eligible)
  for (const unit of eligible) {
    const scope = scopes.get(unit.id)
    if (!scope) throw new Error(`No fingerprint scope for unit ${unit.id}`)
    const listing = listingInputs(unit, assetsOf(byRecord, unit.id), (base) => `${base} ${scope.suffix}`)
    const id = unit.id
    if (listing.readsFloorplan) {
      set.add(`unit-floorplan:${id}`, `${scope.name} floor plan reading`, 'ai', [listing.floorPlan, listing.unitNumber, listing.floor])
    }
    if (listing.correctsSizes) {
      set.add(`unit-corrections:${id}`, `${scope.name} room size corrections`, 'ai', [
        listing.floorPlan,
        listing.unitNumber,
        listing.floor,
        listing.notes,
      ])
    }
    set.add(`unit-copy:${id}`, `${scope.name} Website Copy`, 'copy', [
      listing.unitNumber,
      listing.beds,
      listing.baths,
      listing.sqft,
      listing.floor,
      listing.exposure,
      listing.outdoor,
      listing.parking,
      ...roomsInputs(listing),
      listing.notes,
      name,
      neighborhood,
    ])
    if (listing.photos.length > 0) {
      set.add(`unit-photos:${id}`, `${scope.name} photo captions`, 'ai', [listing.unitNumber, name, neighborhood, city, ...listing.photos])
    }
    set.add(`unit-facts:${id}`, `${scope.name} page facts`, 'facts', listingPageFacts(listing))
  }
  return set.pieces
}

function standalonePieces(bundle: StandaloneBundle, attachments: AttachmentFile[]): Record<string, FingerprintPiece> {
  const record = bundle.listing
  const { byRecord } = groupAttachments(bundle, attachments)
  const assets = assetsOf(byRecord, record.id)
  const listing = listingInputs(record, assets, (base) => base)
  const listingType: Input = ['Website Listing Type', optionLabel(LISTING_TYPE_OPTIONS, record.unit.listing_type)]
  const address: Input = ['Address 1', record.native.hs_address_1]
  const city: Input = ['City', record.native.hs_city]
  const neighborhood: Input = ['Neighborhood', record.native.hs_neighborhood]
  const yearBuilt: Input = ['Year Built', plain(record.native.hs_year_built)]
  const specSheets = fileInputs('Spec sheet', assets.specSheets, (base) => base)

  const set = new PieceSet()
  if (listing.readsFloorplan) {
    set.add('listing-floorplan', 'Listing floor plan reading', 'ai', [listing.floorPlan, address, listing.unitNumber, listing.floor])
  }
  if (listing.correctsSizes) {
    set.add('listing-corrections', 'Listing room size corrections', 'ai', [
      listing.floorPlan,
      address,
      listing.unitNumber,
      listing.floor,
      listing.notes,
    ])
  }
  set.add('listing-copy', 'Listing Website Copy', 'copy', [
    listingType,
    address,
    listing.unitNumber,
    neighborhood,
    city,
    listing.beds,
    listing.baths,
    listing.sqft,
    yearBuilt,
    listing.floor,
    listing.exposure,
    listing.outdoor,
    listing.parking,
    ...roomsInputs(listing),
    listing.notes,
    ...specSheets,
  ])
  if (listing.photos.length > 0) {
    set.add('listing-photos', 'Listing photo captions', 'ai', [listingType, address, listing.unitNumber, neighborhood, city, ...listing.photos])
  }
  set.add('listing-facts', 'Listing page facts', 'facts', [listingType, address, neighborhood, city, ...listingPageFacts(listing)])
  return set.pieces
}

/** Pure. Metadata only: file ids, names and updatedAt, never file bytes. */
export function fingerprintBundle(input: BuildInput): BundleFingerprint {
  const pieces =
    input.bundle.kind === 'development'
      ? developmentPieces(input.bundle, input.attachments)
      : standalonePieces(input.bundle, input.attachments)
  return { version: FINGERPRINT_VERSION, pieces }
}

// ---------------------------------------------------------------------------------------------
// Compare
// ---------------------------------------------------------------------------------------------

const UNIT_PIECE_KEY = /^unit-(floorplan|corrections|copy|photos|facts):(.+)$/
const UNIT_PIECE_ORDER = ['floorplan', 'corrections', 'copy', 'photos', 'facts']
const RECORD_PIECE_ORDER = [
  'development-copy',
  'development-photos',
  'development-facts',
  'listing-floorplan',
  'listing-corrections',
  'listing-copy',
  'listing-photos',
  'listing-facts',
]
const UNIT_NUMBER_INPUT = 'Unit Number '
const PAGE_FACTS_LABEL = ' page facts'

/** Order of `changed` within a record: as on the HubSpot record, files and notes last. */
const INPUT_ORDER = [
  'Name (building)',
  'Building City',
  'Neighborhood (building)',
  'Project Type',
  'Target due date (building)',
  'Company (building)',
  'Number of units (building)',
  'Bedroom range (building)',
  'Bathroom range (building)',
  'Square footage range (building)',
  'Description (building)',
  'Shared Amenities',
  'Finish Highlights',
  'Brochure (building)',
  'Website Listing Type',
  'Address 1',
  'Unit Number',
  'City',
  'Neighborhood',
  'Bedrooms',
  'Bathrooms',
  'Square Footage',
  'Year Built',
  'Unit Floor',
  'Exposure',
  'Outdoor Space',
  'Parking',
  'Monthly HOA',
  'Annual Taxes',
  'Floor Plan',
  'Floor Plan PDF',
  'Rooms Override',
  'Brochure',
  'Spec sheet',
  'Photo',
  'Revision Notes (building)',
  'Revision Notes',
]
const UNIT_SUFFIX = /\s(\((?:#|listing )[^()]*\))$/

const collator = new Intl.Collator('en', { numeric: true })

function unitIdOf(pieceKey: string): string | null {
  return UNIT_PIECE_KEY.exec(pieceKey)?.[2] ?? null
}

/** Each drafted unit's agent-facing name and label suffix, read back from its page facts piece. */
function unitsOf(fingerprint: BundleFingerprint): Map<string, UnitScope> {
  const ids = new Set<string>()
  for (const key of Object.keys(fingerprint.pieces)) {
    const id = unitIdOf(key)
    if (id !== null) ids.add(id)
  }
  const units = new Map<string, UnitScope>()
  for (const id of ids) {
    const facts: FingerprintPiece | undefined = fingerprint.pieces[`unit-facts:${id}`]
    if (!facts) throw new Error(`Fingerprint has pieces for unit ${id} but no unit-facts:${id}`)
    const numberInput = Object.keys(facts.inputs).find((label) => label.startsWith(UNIT_NUMBER_INPUT))
    if (!numberInput || !facts.label.endsWith(PAGE_FACTS_LABEL)) throw new Error(`Fingerprint piece unit-facts:${id} is malformed`)
    units.set(id, { name: facts.label.slice(0, -PAGE_FACTS_LABEL.length), suffix: numberInput.slice(UNIT_NUMBER_INPUT.length) })
  }
  return units
}

/** Every input value of a fingerprint, skipping some units' pieces and renaming others' labels. */
function inputValues(
  fingerprint: BundleFingerprint,
  skipUnits: ReadonlySet<string>,
  renames: ReadonlyMap<string, { from: string; to: string }>
): Map<string, string | null> {
  const values = new Map<string, string | null>()
  for (const [key, piece] of Object.entries(fingerprint.pieces)) {
    const unitId = unitIdOf(key)
    if (unitId !== null && skipUnits.has(unitId)) continue
    const rename = unitId === null ? undefined : renames.get(unitId)
    for (const [stored, value] of Object.entries(piece.inputs)) {
      const label = rename && stored.endsWith(` ${rename.from}`) ? `${stored.slice(0, -rename.from.length)}${rename.to}` : stored
      if (values.has(label) && values.get(label) !== value) throw new Error(`Fingerprint input "${label}" has two values`)
      values.set(label, value)
    }
  }
  return values
}

type SortedChange = { change: FingerprintChange['changed'][number]; group: string; rank: number }

function inputRank(label: string): { group: string; rank: number } {
  const match = UNIT_SUFFIX.exec(label)
  const base = match ? label.slice(0, match.index) : label
  const field = base.replace(/ ".*$/, '')
  const index = INPUT_ORDER.indexOf(field)
  return { group: match ? match[1] : '', rank: index === -1 ? INPUT_ORDER.length : index }
}

function compareGroups(a: string, b: string): number {
  if (a === b) return 0
  if (a === '') return -1
  if (b === '') return 1
  return collator.compare(a, b)
}

function byLabel(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/**
 * Pure. `'incomparable'` when the stored fingerprint has another `version` (the consumer then stores a new
 * baseline without flagging).
 */
export function compareFingerprints(stored: BundleFingerprint, current: BundleFingerprint): FingerprintChange | 'incomparable' {
  if (stored.version !== FINGERPRINT_VERSION || current.version !== FINGERPRINT_VERSION) return 'incomparable'
  const storedUnits = unitsOf(stored)
  const currentUnits = unitsOf(current)
  const joined = [...currentUnits.keys()].filter((id) => !storedUnits.has(id))
  const left = [...storedUnits.keys()].filter((id) => !currentUnits.has(id))
  // A renumbered unit keeps its listing id: its old labels are compared under the new number.
  const renames = new Map<string, { from: string; to: string }>()
  for (const [id, unit] of currentUnits) {
    const before = storedUnits.get(id)
    if (before && before.suffix !== unit.suffix) renames.set(id, { from: before.suffix, to: unit.suffix })
  }
  const before = inputValues(stored, new Set(left), renames)
  const after = inputValues(current, new Set(joined), new Map())

  const changes: SortedChange[] = []
  for (const label of new Set([...before.keys(), ...after.keys()])) {
    const from = before.get(label) ?? null
    const to = after.get(label) ?? null
    if (from !== to) changes.push({ change: { label, before: from, after: to }, ...inputRank(label) })
  }
  for (const id of joined) {
    const unit = currentUnits.get(id)
    if (!unit) throw new Error(`unreachable: unit ${id}`)
    changes.push({ change: { label: unit.name, before: null, after: 'added to the website draft' }, group: unit.suffix, rank: -1 })
  }
  for (const id of left) {
    const unit = storedUnits.get(id)
    if (!unit) throw new Error(`unreachable: unit ${id}`)
    changes.push({
      change: { label: unit.name, before: 'on the website draft', after: 'removed from the website draft' },
      group: unit.suffix,
      rank: -1,
    })
  }
  changes.sort((a, b) => compareGroups(a.group, b.group) || a.rank - b.rank || byLabel(a.change.label, b.change.label))

  const pieceRank = (key: string): { group: string; rank: number } => {
    const match = UNIT_PIECE_KEY.exec(key)
    if (!match) return { group: '', rank: RECORD_PIECE_ORDER.indexOf(key) }
    const unit = currentUnits.get(match[2])
    if (!unit) throw new Error(`unreachable: unit ${match[2]}`)
    return { group: unit.suffix, rank: UNIT_PIECE_ORDER.indexOf(match[1]) }
  }
  const changedPieces = (kind: PieceKind): string[] =>
    Object.entries(current.pieces)
      .filter(([key, piece]) => {
        const previous: FingerprintPiece | undefined = stored.pieces[key]
        return piece.kind === kind && previous?.hash !== piece.hash
      })
      .map(([key, piece]) => ({ label: piece.label, ...pieceRank(key) }))
      .sort((a, b) => compareGroups(a.group, b.group) || a.rank - b.rank || byLabel(a.label, b.label))
      .map((entry) => entry.label)

  return { changed: changes.map((entry) => entry.change), aiRedo: changedPieces('ai'), copyMayBeStale: changedPieces('copy') }
}

// ---------------------------------------------------------------------------------------------
// Stored fingerprints
// ---------------------------------------------------------------------------------------------

export function isPieceKind(value: unknown): value is PieceKind {
  return value === 'ai' || value === 'copy' || value === 'facts'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Validates a stored fingerprint (e.g. JSON read back from Sanity). Another `version` → `'incomparable'`;
 * anything malformed, or a hash that does not match its inputs, throws.
 */
export function parseBundleFingerprint(value: unknown): BundleFingerprint | 'incomparable' {
  if (!isRecord(value) || typeof value.version !== 'number') throw new Error('Stored fingerprint has no numeric version')
  if (value.version !== FINGERPRINT_VERSION) return 'incomparable'
  if (!isRecord(value.pieces)) throw new Error('Stored fingerprint has no pieces')
  const pieces: Record<string, FingerprintPiece> = {}
  for (const [key, raw] of Object.entries(value.pieces)) {
    if (!isRecord(raw) || typeof raw.label !== 'string' || !isPieceKind(raw.kind) || typeof raw.hash !== 'string' || !isRecord(raw.inputs)) {
      throw new Error(`Stored fingerprint piece ${key} is malformed`)
    }
    const inputs: Record<string, string | null> = {}
    for (const [name, input] of Object.entries(raw.inputs)) {
      if (input !== null && typeof input !== 'string') throw new Error(`Stored fingerprint input "${name}" in ${key} is not text`)
      inputs[name] = input
    }
    if (hashInputs(inputs) !== raw.hash) throw new Error(`Stored fingerprint piece ${key} does not match its hash`)
    pieces[key] = { label: raw.label, kind: raw.kind, inputs, hash: raw.hash }
  }
  return { version: FINGERPRINT_VERSION, pieces }
}
