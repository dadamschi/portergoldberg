/**
 * Listing patches: the one way the editor's AI helpers propose changes to the listing form.
 * Used by the interview assistant (lib/listing-interview.ts) and the source-material reader
 * (lib/source-material.ts); floor plan readings use lib/floor-plans/ instead.
 *
 * Holds the typed allowlist of form fields a patch may set (keys are the editor's own form-state
 * paths from lib/listing-editor.ts, dotted for nested values), the listing snapshot sent to a model,
 * validation, applying, and the before/after rows for the review card. Client-safe and pure.
 *
 * Never covers images, files, slugs, agents, visibility or publishing toggles.
 */

import { PROPERTY_UNIT_STATUSES, isPropertyUnitStatus, type PropertyUnitStatus } from '@/lib/property-sections'
import {
  STATUS_TYPES,
  STATUS_TYPE_LABELS,
  emptyUnit,
  newKey,
  type ListingFormValues,
  type ListingStatusType,
  type PropertySiteValues,
  type Representation,
  type UnitRow,
} from '@/lib/listing-editor'

// -----------------------------------------------------------------------------
// Allowlist
// -----------------------------------------------------------------------------

type TextFormat = 'number' | 'url'

type TextSpec = {
  label: string
  max: number
  format?: TextFormat
  hint?: string
  get: (v: ListingFormValues) => string
  set: (v: ListingFormValues, value: string) => ListingFormValues
}

type ListingTextKey =
  | 'address'
  | 'neighborhood'
  | 'city'
  | 'price'
  | 'beds'
  | 'baths'
  | 'sqft'
  | 'status'
  | 'brochureUrl'
  | 'units'
  | 'customRepresentationLabel'

type SiteTextKey =
  | 'postalCode'
  | 'tagline'
  | 'deliveryDate'
  | 'seoDescription'
  | 'introHeading'
  | 'residencesHeading'
  | 'residencesIntro'
  | 'floorPlanNote'
  | 'galleryHeading'
  | 'galleryIntro'
  | 'galleryNote'
  | 'locationHeading'
  | 'locationIntro'
  | 'developerName'
  | 'developerQuote'
  | 'developerQuoteAttribution'

function listingText(key: ListingTextKey, label: string, max: number, extra: Pick<TextSpec, 'format' | 'hint'> = {}): TextSpec {
  return {
    label,
    max,
    ...extra,
    get: (v) => v[key],
    set: (v, value) => {
      const next: ListingFormValues = { ...v }
      next[key] = value
      return next
    },
  }
}

function siteText(key: SiteTextKey, label: string, max: number, hint?: string): TextSpec {
  return {
    label,
    max,
    hint,
    get: (v) => v.propertySite[key],
    set: (v, value) => {
      const site: PropertySiteValues = { ...v.propertySite }
      site[key] = value
      return { ...v, propertySite: site }
    },
  }
}

/** Max lengths match parseListingFormValues in lib/listing-editor.ts. */
export const PATCH_TEXT_FIELDS = {
  address: listingText('address', 'Address', 200),
  neighborhood: listingText('neighborhood', 'Neighborhood', 200),
  city: listingText('city', 'City', 200),
  price: listingText('price', 'Price', 100, { hint: 'digits like "1495000", or a formatted range' }),
  beds: listingText('beds', 'Bedrooms', 50, { hint: 'e.g. "3", "3+", "2-4"' }),
  baths: listingText('baths', 'Bathrooms', 50, { hint: 'e.g. "3", "2/1", "4.5"' }),
  sqft: listingText('sqft', 'Square feet', 50, { hint: 'e.g. "2,500"' }),
  status: listingText('status', 'Status label', 200, { hint: 'display status, e.g. "50% Sold", "Delivering Spring \'26"' }),
  brochureUrl: listingText('brochureUrl', 'Brochure URL', 1000, { format: 'url', hint: 'external brochure link, http(s)' }),
  units: listingText('units', 'Units (count)', 10, { format: 'number', hint: 'number of units in the development, digits only' }),
  customRepresentationLabel: listingText('customRepresentationLabel', 'Custom representation label', 200, {
    hint: 'sold listings only, e.g. "Land Acquisition"',
  }),
  'closingHighlightDetails.highlightText': {
    label: 'Closing highlight text',
    max: 200,
    hint: 'sold listings only, under 50 characters',
    get: (v) => v.closingHighlightDetails.highlightText,
    set: (v, highlightText) => ({ ...v, closingHighlightDetails: { ...v.closingHighlightDetails, highlightText } }),
  },
  'closingHighlightDetails.successStory': {
    label: 'Success story',
    max: 5000,
    hint: 'sold listings only, 80-120 words, no client names or initials',
    get: (v) => v.closingHighlightDetails.successStory,
    set: (v, successStory) => ({ ...v, closingHighlightDetails: { ...v.closingHighlightDetails, successStory } }),
  },
  'brochure.description': {
    label: 'Brochure description',
    max: 2000,
    hint: 'optional intro above the brochure flip book',
    get: (v) => v.brochure.description,
    set: (v, description) => ({ ...v, brochure: { ...v.brochure, description } }),
  },
  'propertySite.postalCode': siteText('postalCode', 'ZIP code', 20),
  'propertySite.tagline': siteText('tagline', 'Tagline', 300, 'one line under the address, e.g. "Eight boutique three-bedroom residences"'),
  'propertySite.deliveryDate': siteText('deliveryDate', 'Delivery date', 100, 'e.g. "Spring 2027"'),
  'propertySite.seoDescription': siteText('seoDescription', 'SEO description', 1000, 'about 150 characters'),
  'propertySite.introHeading': siteText('introHeading', 'Intro heading', 300),
  'propertySite.residencesHeading': siteText('residencesHeading', 'Residences heading', 300),
  'propertySite.residencesIntro': siteText('residencesIntro', 'Residences intro', 2000),
  'propertySite.floorPlanNote': siteText('floorPlanNote', 'Floor plan note', 1000, 'small print under the floor plans'),
  'propertySite.galleryHeading': siteText('galleryHeading', 'Gallery heading', 300),
  'propertySite.galleryIntro': siteText('galleryIntro', 'Gallery intro', 2000),
  'propertySite.galleryNote': siteText('galleryNote', 'Gallery note', 1000),
  'propertySite.locationHeading': siteText('locationHeading', 'Location heading', 300),
  'propertySite.locationIntro': siteText('locationIntro', 'Location intro', 2000),
  'propertySite.developerName': siteText('developerName', 'Developer name', 200),
  'propertySite.developerQuote': siteText('developerQuote', 'Developer quote', 2000),
  'propertySite.developerQuoteAttribution': siteText('developerQuoteAttribution', 'Quote attribution', 300),
} satisfies Record<string, TextSpec>

export type PatchTextKey = keyof typeof PATCH_TEXT_FIELDS

type ParagraphSiteKey = 'introParagraphs' | 'developerBio'
const PARAGRAPH_FIELDS = {
  'propertySite.introParagraphs': { label: 'Intro paragraphs', site: 'introParagraphs' },
  'propertySite.developerBio': { label: 'Developer bio', site: 'developerBio' },
} as const satisfies Record<string, { label: string; site: ParagraphSiteKey }>
export type PatchParagraphKey = keyof typeof PARAGRAPH_FIELDS

type LabelValueSiteKey = 'facts' | 'glance'
const LABEL_VALUE_FIELDS = {
  'propertySite.facts': { label: 'Hero facts', site: 'facts', hint: 'short facts under the hero, e.g. { "label": "boutique residences", "value": "8" }' },
  'propertySite.glance': { label: 'At a Glance', site: 'glance', hint: 'e.g. { "label": "Delivery", "value": "Spring 2027" }' },
} as const satisfies Record<string, { label: string; site: LabelValueSiteKey; hint: string }>
export type PatchLabelValueKey = keyof typeof LABEL_VALUE_FIELDS

const SPECIAL_FIELD_LABELS = {
  statusType: 'Status type',
  representation: 'Represented',
  'propertySite.residenceTypes': 'Residence types',
  'propertySite.featureGroups': 'Feature groups',
  'propertySite.units': 'Units',
} as const
type SpecialKey = keyof typeof SPECIAL_FIELD_LABELS

export type PatchFieldKey = PatchTextKey | PatchParagraphKey | PatchLabelValueKey | SpecialKey

export const PATCH_FIELD_KEYS: readonly PatchFieldKey[] = [
  ...(Object.keys(PATCH_TEXT_FIELDS) as PatchTextKey[]),
  'statusType',
  'representation',
  ...(Object.keys(PARAGRAPH_FIELDS) as PatchParagraphKey[]),
  ...(Object.keys(LABEL_VALUE_FIELDS) as PatchLabelValueKey[]),
  'propertySite.residenceTypes',
  'propertySite.featureGroups',
  'propertySite.units',
]

function isTextKey(key: string): key is PatchTextKey {
  return Object.prototype.hasOwnProperty.call(PATCH_TEXT_FIELDS, key)
}
function isParagraphKey(key: string): key is PatchParagraphKey {
  return Object.prototype.hasOwnProperty.call(PARAGRAPH_FIELDS, key)
}
function isLabelValueKey(key: string): key is PatchLabelValueKey {
  return Object.prototype.hasOwnProperty.call(LABEL_VALUE_FIELDS, key)
}
export function isPatchFieldKey(key: string): key is PatchFieldKey {
  return (PATCH_FIELD_KEYS as readonly string[]).includes(key)
}

export function patchFieldLabel(key: PatchFieldKey): string {
  if (isTextKey(key)) return PATCH_TEXT_FIELDS[key].label
  if (isParagraphKey(key)) return PARAGRAPH_FIELDS[key].label
  if (isLabelValueKey(key)) return LABEL_VALUE_FIELDS[key].label
  return SPECIAL_FIELD_LABELS[key]
}

/** Unit text fields a patch may set. Images, floor plans, photos and `hidden` are never set. */
export const PATCH_UNIT_TEXT_FIELDS = {
  name: { label: 'Name', max: 60 },
  residenceType: { label: 'Residence type', max: 200 },
  summary: { label: 'Summary', max: 300 },
  price: { label: 'Price', max: 100 },
  beds: { label: 'Bedrooms', max: 50 },
  baths: { label: 'Bathrooms', max: 50 },
  interiorSqft: { label: 'Interior sq ft', max: 50 },
  outdoorSqft: { label: 'Outdoor sq ft', max: 50 },
  level: { label: 'Level', max: 100 },
} as const satisfies Partial<Record<keyof UnitRow, { label: string; max: number }>>
export type PatchUnitTextKey = keyof typeof PATCH_UNIT_TEXT_FIELDS
const UNIT_TEXT_KEYS = Object.keys(PATCH_UNIT_TEXT_FIELDS) as PatchUnitTextKey[]

// -----------------------------------------------------------------------------
// Validated updates
// -----------------------------------------------------------------------------

export type PatchLabelValue = { label: string; value: string }
export type PatchResidenceType = { name: string; summary: string; highlights: string[] }
export type PatchFeatureGroup = { title: string; items: string[] }
export type PatchRoom = { room: string; size: string }
export type PatchUnitUpdate = {
  /** null adds a new unit */
  _key: string | null
  fields: Partial<Record<PatchUnitTextKey, string>>
  status?: PropertyUnitStatus | ''
  dimensions?: PatchRoom[]
}

export type ListingUpdate =
  | { kind: 'text'; key: PatchTextKey; value: string }
  | { kind: 'statusType'; key: 'statusType'; value: ListingStatusType }
  | { kind: 'representation'; key: 'representation'; value: Representation | '' }
  | { kind: 'paragraphs'; key: PatchParagraphKey; value: string[] }
  | { kind: 'labelValues'; key: PatchLabelValueKey; value: PatchLabelValue[] }
  | { kind: 'residenceTypes'; key: 'propertySite.residenceTypes'; value: PatchResidenceType[] }
  | { kind: 'featureGroups'; key: 'propertySite.featureGroups'; value: PatchFeatureGroup[] }
  | { kind: 'units'; key: 'propertySite.units'; value: PatchUnitUpdate[] }

/**
 * 'patch': a model's proposed change (non-empty values, formats checked, unit keys must exist).
 * 'snapshot': the editor's current values sent to the route (empty values allowed, every unit has a key).
 */
type Mode = { kind: 'patch'; unitKeys: ReadonlySet<string> } | { kind: 'snapshot' }

type UnknownRecord = Record<string, unknown>
function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function onlyKeys(r: UnknownRecord, allowed: readonly string[], path: string) {
  const extra = Object.keys(r).filter((k) => !allowed.includes(k))
  if (extra.length > 0) throw new Error(`${path} has unknown ${extra.length === 1 ? 'key' : 'keys'} ${extra.map((k) => `"${k}"`).join(', ')}`)
}

function text(value: unknown, path: string, max: number, mode: Mode, opts: { required?: boolean } = {}): string {
  let s: string
  if (typeof value === 'string') s = value.trim()
  else if (typeof value === 'number' && Number.isFinite(value)) s = String(value)
  else throw new Error(`${path} must be a string`)
  if (s.length > max) throw new Error(`${path} must be at most ${max} characters`)
  if (s === '' && (mode.kind === 'patch' || opts.required)) throw new Error(`${path} must not be empty`)
  return s
}

function list(value: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${path} must be a list`)
  if (value.length > max) throw new Error(`${path} can have at most ${max} items`)
  return value
}

function textList(value: unknown, path: string, max: number, maxLength: number, mode: Mode): string[] {
  return list(value, path, max).map((item, i) => text(item, `${path}[${i}]`, maxLength, mode))
}

function rooms(value: unknown, path: string, mode: Mode): PatchRoom[] {
  return list(value, path, 60).map((item, i) => {
    const p = `${path}[${i}]`
    if (!isRecord(item)) throw new Error(`${p} must be an object with "room" and "size"`)
    onlyKeys(item, ['room', 'size'], p)
    return { room: text(item.room, `${p}.room`, 200, mode, { required: true }), size: text(item.size, `${p}.size`, 100, mode, { required: true }) }
  })
}

function unitUpdates(value: unknown, path: string, mode: Mode): PatchUnitUpdate[] {
  const seen = new Set<string>()
  return list(value, path, 200).map((item, i) => {
    const p = `${path}[${i}]`
    if (!isRecord(item)) throw new Error(`${p} must be an object`)
    onlyKeys(item, ['_key', ...UNIT_TEXT_KEYS, 'status', 'dimensions'], p)

    let key: string | null = null
    if (item._key !== undefined) {
      if (typeof item._key !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(item._key)) throw new Error(`${p}._key is invalid`)
      key = item._key
      if (mode.kind === 'patch' && !mode.unitKeys.has(key)) throw new Error(`${p}._key "${key}" is not a unit in this listing`)
      if (seen.has(key)) throw new Error(`${p}._key "${key}" appears twice`)
      seen.add(key)
    } else if (mode.kind === 'snapshot') {
      throw new Error(`${p}._key is required`)
    }

    const fields: Partial<Record<PatchUnitTextKey, string>> = {}
    for (const k of UNIT_TEXT_KEYS) {
      if (item[k] === undefined) continue
      fields[k] = text(item[k], `${p}.${k}`, PATCH_UNIT_TEXT_FIELDS[k].max, mode)
    }
    const update: PatchUnitUpdate = { _key: key, fields }
    if (item.status !== undefined) {
      const status = text(item.status, `${p}.status`, 40, mode)
      if (status !== '' && !isPropertyUnitStatus(status)) {
        throw new Error(`${p}.status must be one of ${PROPERTY_UNIT_STATUSES.map((s) => `"${s.value}"`).join(', ')}`)
      }
      update.status = status === '' ? '' : status
    }
    if (item.dimensions !== undefined) update.dimensions = rooms(item.dimensions, `${p}.dimensions`, mode)

    if (mode.kind === 'patch') {
      const changes = Object.keys(fields).length + (update.status !== undefined ? 1 : 0) + (update.dimensions ? 1 : 0)
      if (changes === 0) throw new Error(`${p} has no fields to change`)
      if (key === null && !fields.name) throw new Error(`${p} adds a unit, so it needs a "name"`)
    }
    return update
  })
}

/** Validates one key's value. Throws with a user-readable message. */
function parseUpdate(key: string, value: unknown, mode: Mode): ListingUpdate {
  if (isTextKey(key)) {
    const spec: TextSpec = PATCH_TEXT_FIELDS[key]
    const s = text(value, key, spec.max, mode)
    if (mode.kind === 'patch' && spec.format === 'number' && !/^\d+(\.\d+)?$/.test(s)) throw new Error(`${key} must be a number`)
    if (mode.kind === 'patch' && spec.format === 'url' && !/^https?:\/\/\S+$/i.test(s)) throw new Error(`${key} must start with http:// or https://`)
    return { kind: 'text', key, value: s }
  }
  if (key === 'statusType') {
    const s = text(value, key, 40, mode, { required: true })
    const statusType = STATUS_TYPES.find((t) => t === s)
    if (!statusType) throw new Error(`statusType must be one of ${STATUS_TYPES.map((t) => `"${t}"`).join(', ')}`)
    return { kind: 'statusType', key, value: statusType }
  }
  if (key === 'representation') {
    const s = text(value, key, 20, mode)
    if (s !== '' && s !== 'buyer' && s !== 'seller') throw new Error('representation must be "buyer" or "seller"')
    return { kind: 'representation', key, value: s }
  }
  if (isParagraphKey(key)) return { kind: 'paragraphs', key, value: textList(value, key, 30, 5000, mode) }
  if (isLabelValueKey(key)) {
    return {
      kind: 'labelValues',
      key,
      value: list(value, key, 50).map((item, i) => {
        const p = `${key}[${i}]`
        if (!isRecord(item)) throw new Error(`${p} must be an object with "label" and "value"`)
        onlyKeys(item, ['label', 'value'], p)
        return { label: text(item.label, `${p}.label`, 200, mode, { required: true }), value: text(item.value, `${p}.value`, 200, mode, { required: true }) }
      }),
    }
  }
  if (key === 'propertySite.residenceTypes') {
    return {
      kind: 'residenceTypes',
      key,
      value: list(value, key, 30).map((item, i) => {
        const p = `${key}[${i}]`
        if (!isRecord(item)) throw new Error(`${p} must be an object with "name", "summary" and "highlights"`)
        onlyKeys(item, ['name', 'summary', 'highlights'], p)
        return {
          name: text(item.name, `${p}.name`, 200, mode, { required: true }),
          summary: text(item.summary, `${p}.summary`, 300, { kind: 'snapshot' }),
          highlights: textList(item.highlights, `${p}.highlights`, 50, 500, mode),
        }
      }),
    }
  }
  if (key === 'propertySite.featureGroups') {
    return {
      kind: 'featureGroups',
      key,
      value: list(value, key, 50).map((item, i) => {
        const p = `${key}[${i}]`
        if (!isRecord(item)) throw new Error(`${p} must be an object with "title" and "items"`)
        onlyKeys(item, ['title', 'items'], p)
        return { title: text(item.title, `${p}.title`, 200, mode, { required: true }), items: textList(item.items, `${p}.items`, 100, 500, mode) }
      }),
    }
  }
  if (key === 'propertySite.units') return { kind: 'units', key, value: unitUpdates(value, key, mode) }
  throw new Error(`"${key}" is not a field that can be filled in this way`)
}

// -----------------------------------------------------------------------------
// Snapshot (what the model sees)
// -----------------------------------------------------------------------------

export type SnapshotJson = string | number | boolean | null | SnapshotJson[] | { [key: string]: SnapshotJson }
export type ListingSnapshot = Record<PatchFieldKey, SnapshotJson>

export function buildListingSnapshot(v: ListingFormValues): ListingSnapshot {
  const s = v.propertySite
  const textEntries = (Object.keys(PATCH_TEXT_FIELDS) as PatchTextKey[]).map((k) => [k, PATCH_TEXT_FIELDS[k].get(v)] as const)
  return {
    ...(Object.fromEntries(textEntries) as Record<PatchTextKey, string>),
    statusType: v.statusType,
    representation: v.representation,
    'propertySite.introParagraphs': s.introParagraphs,
    'propertySite.developerBio': s.developerBio,
    'propertySite.facts': s.facts.map((r) => ({ label: r.label, value: r.value })),
    'propertySite.glance': s.glance.map((r) => ({ label: r.label, value: r.value })),
    'propertySite.residenceTypes': s.residenceTypes.map((r) => ({ name: r.name, summary: r.summary, highlights: r.highlights })),
    'propertySite.featureGroups': s.featureGroups.map((g) => ({ title: g.title, items: g.items })),
    'propertySite.units': s.units.map((u) => ({
      _key: u._key,
      ...Object.fromEntries(UNIT_TEXT_KEYS.map((k) => [k, u[k]])),
      status: u.status,
      dimensions: u.dimensions.map((d) => ({ room: d.room, size: d.size })),
    })),
  }
}

/** Validates an untrusted snapshot (a route's `currentListing`). Throws on the first problem. */
export function parseListingSnapshot(raw: unknown): ListingSnapshot {
  if (!isRecord(raw)) throw new Error('currentListing must be an object')
  const missing = PATCH_FIELD_KEYS.filter((k) => !(k in raw))
  if (missing.length > 0) throw new Error(`currentListing is missing ${missing.join(', ')}`)
  onlyKeys(raw, PATCH_FIELD_KEYS, 'currentListing')
  for (const key of PATCH_FIELD_KEYS) parseUpdate(key, raw[key], { kind: 'snapshot' })
  // Every key is checked above, all the way down, so the record holds only allowlisted JSON.
  return raw as ListingSnapshot
}

// -----------------------------------------------------------------------------
// Parsing a model's "updates" object
// -----------------------------------------------------------------------------

/** The keys of the form's units, which a patch's unit changes must refer to. */
export function unitKeysOf(values: Pick<ListingFormValues, 'propertySite'>): ReadonlySet<string> {
  return new Set(values.propertySite.units.map((u) => u._key))
}

/**
 * Validates a model's "updates" object ({ "<field key>": value }) against the allowlist. Every
 * invalid entry is left out and described in `problems` (prefixed with `prefix`) for the user to see.
 */
export function parseListingUpdates(raw: unknown, unitKeys: ReadonlySet<string>, problems: string[], prefix = ''): ListingUpdate[] {
  if (!isRecord(raw)) {
    problems.push(`${prefix}"updates" must be an object.`)
    return []
  }
  const mode: Mode = { kind: 'patch', unitKeys }
  const updates: ListingUpdate[] = []
  for (const [key, value] of Object.entries(raw)) {
    try {
      updates.push(parseUpdate(key, value, mode))
    } catch (error) {
      problems.push(`${prefix}${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return updates
}

/** A validated set of proposed changes, ready for the review card. */
export type ListingPatch = {
  updates: ListingUpdate[]
  /** Allowlisted keys still empty that matter most, most important first */
  missingPriorityFields: string[]
  /** Unknown keys, invalid values and malformed output, for the user to see */
  problems: string[]
}

// -----------------------------------------------------------------------------
// Applying and describing updates
// -----------------------------------------------------------------------------

function applyUnits(units: UnitRow[], updates: PatchUnitUpdate[]): UnitRow[] {
  const next = [...units]
  for (const u of updates) {
    let index = -1
    let base: UnitRow
    if (u._key === null) {
      base = emptyUnit()
    } else {
      index = next.findIndex((x) => x._key === u._key)
      if (index === -1) throw new Error(`Unit "${u._key}" is no longer in the form. Ask for the updates again.`)
      base = next[index]
    }
    const unit: UnitRow = { ...base, ...u.fields }
    if (u.status !== undefined) unit.status = u.status
    if (u.dimensions) unit.dimensions = u.dimensions.map((d) => ({ _key: newKey(), room: d.room, size: d.size }))
    if (index === -1) next.push(unit)
    else next[index] = unit
  }
  return next
}

function patchSite(v: ListingFormValues, update: Partial<PropertySiteValues>): ListingFormValues {
  return { ...v, propertySite: { ...v.propertySite, ...update } }
}

/** Merges validated updates into the editor's form values. Throws if a unit has since been removed. */
export function applyListingUpdates(values: ListingFormValues, updates: ListingUpdate[]): ListingFormValues {
  return updates.reduce<ListingFormValues>((v, u) => {
    switch (u.kind) {
      case 'text':
        return PATCH_TEXT_FIELDS[u.key].set(v, u.value)
      case 'statusType':
        return { ...v, statusType: u.value }
      case 'representation':
        return { ...v, representation: u.value }
      case 'paragraphs':
        return patchSite(v, { [PARAGRAPH_FIELDS[u.key].site]: u.value })
      case 'labelValues':
        return patchSite(v, { [LABEL_VALUE_FIELDS[u.key].site]: u.value.map((r) => ({ _key: newKey(), ...r })) })
      case 'residenceTypes':
        return patchSite(v, { residenceTypes: u.value.map((r) => ({ _key: newKey(), ...r })) })
      case 'featureGroups':
        return patchSite(v, { featureGroups: u.value.map((g) => ({ _key: newKey(), ...g })) })
      case 'units':
        return patchSite(v, { units: applyUnits(v.propertySite.units, u.value) })
    }
  }, values)
}

export type ListingChangeRow = { key: string; label: string; before: string; after: string }

const lines = (items: string[]) => items.filter((s) => s.trim() !== '').join('\n')

function unitTitle(unit: Pick<UnitRow, 'name'> | undefined, fallback: string): string {
  return unit?.name ? `Unit ${unit.name}` : fallback
}

/** Human-readable before/after rows for the preview. */
export function describeListingUpdates(values: ListingFormValues, updates: ListingUpdate[]): ListingChangeRow[] {
  const s = values.propertySite
  const rows: ListingChangeRow[] = []
  for (const u of updates) {
    const label = patchFieldLabel(u.key)
    switch (u.kind) {
      case 'text':
        rows.push({ key: u.key, label, before: PATCH_TEXT_FIELDS[u.key].get(values), after: u.value })
        break
      case 'statusType':
        rows.push({ key: u.key, label, before: STATUS_TYPE_LABELS[values.statusType], after: STATUS_TYPE_LABELS[u.value] })
        break
      case 'representation':
        rows.push({ key: u.key, label, before: values.representation, after: u.value })
        break
      case 'paragraphs':
        rows.push({ key: u.key, label, before: s[PARAGRAPH_FIELDS[u.key].site].join('\n\n'), after: u.value.join('\n\n') })
        break
      case 'labelValues':
        rows.push({
          key: u.key,
          label,
          before: lines(s[LABEL_VALUE_FIELDS[u.key].site].map((r) => `${r.label}: ${r.value}`)),
          after: lines(u.value.map((r) => `${r.label}: ${r.value}`)),
        })
        break
      case 'residenceTypes': {
        const fmt = (r: PatchResidenceType) => [r.name, r.summary, ...r.highlights.map((h) => `  • ${h}`)].filter(Boolean).join('\n')
        rows.push({ key: u.key, label, before: s.residenceTypes.map(fmt).join('\n'), after: u.value.map(fmt).join('\n') })
        break
      }
      case 'featureGroups': {
        const fmt = (g: PatchFeatureGroup) => [g.title, ...g.items.map((x) => `  • ${x}`)].join('\n')
        rows.push({ key: u.key, label, before: s.featureGroups.map(fmt).join('\n'), after: u.value.map(fmt).join('\n') })
        break
      }
      case 'units':
        u.value.forEach((unitUpdate, i) => {
          const existing = unitUpdate._key === null ? undefined : s.units.find((x) => x._key === unitUpdate._key)
          const title = unitUpdate._key === null ? `New unit ${unitUpdate.fields.name ?? i + 1}` : unitTitle(existing, `Unit ${i + 1}`)
          const before: string[] = []
          const after: string[] = []
          for (const k of UNIT_TEXT_KEYS) {
            const value = unitUpdate.fields[k]
            if (value === undefined) continue
            const fieldLabel = PATCH_UNIT_TEXT_FIELDS[k].label
            if (existing) before.push(`${fieldLabel}: ${existing[k] || '(empty)'}`)
            after.push(`${fieldLabel}: ${value}`)
          }
          if (unitUpdate.status !== undefined) {
            if (existing) before.push(`Status: ${existing.status || '(empty)'}`)
            after.push(`Status: ${unitUpdate.status}`)
          }
          if (unitUpdate.dimensions) {
            if (existing) before.push(`Rooms: ${existing.dimensions.map((d) => `${d.room} ${d.size}`).join('; ')}`)
            after.push(`Rooms: ${unitUpdate.dimensions.map((d) => `${d.room} ${d.size}`).join('; ')}`)
          }
          rows.push({ key: unitRowKey(unitUpdate, i), label: `${label}: ${title}`, before: before.join('\n'), after: after.join('\n') })
        })
        break
    }
  }
  return rows
}

/** The review-card row id of one unit change. */
function unitRowKey(update: PatchUnitUpdate, index: number): string {
  return `propertySite.units:${update._key ?? `new-${index}`}`
}

/**
 * Keeps the updates whose review rows (ListingChangeRow.key) are in `rowKeys`; a units update keeps
 * only its selected unit changes. Used when the agent unticks some proposed changes.
 */
export function selectListingUpdates(updates: ListingUpdate[], rowKeys: ReadonlySet<string>): ListingUpdate[] {
  const out: ListingUpdate[] = []
  for (const u of updates) {
    if (u.kind === 'units') {
      const value = u.value.filter((unitUpdate, i) => rowKeys.has(unitRowKey(unitUpdate, i)))
      if (value.length > 0) out.push({ ...u, value })
    } else if (rowKeys.has(u.key)) {
      out.push(u)
    }
  }
  return out
}

// -----------------------------------------------------------------------------
// Prompt
// -----------------------------------------------------------------------------

/**
 * Undotted field names for model replies: Gemini confused dotted keys with nesting and wrote the rest of
 * the patch into one string value, so the source-material reader uses "propertySite_tagline" for "propertySite.tagline".
 */
export function underscoredFieldName(key: PatchFieldKey): string {
  return key.replace(/\./g, '_')
}

/** The field key for an underscored name, or null when it is not one. */
export function fieldKeyFromUnderscored(name: string): PatchFieldKey | null {
  return PATCH_FIELD_KEYS.find((k) => underscoredFieldName(k) === name) ?? null
}

type FieldNaming = { unitDimensions: boolean; name?: (key: PatchFieldKey) => string }

/** The allowed keys and their formats, for a model prompt. */
export function listingFieldGuide(opts: FieldNaming): string {
  const n = opts.name ?? ((key: PatchFieldKey) => key)
  const out: string[] = []
  for (const key of Object.keys(PATCH_TEXT_FIELDS) as PatchTextKey[]) {
    const spec: TextSpec = PATCH_TEXT_FIELDS[key]
    const type = spec.format === 'number' ? 'string of digits' : spec.format === 'url' ? 'URL string' : 'string'
    out.push(`- "${n(key)}" (${type}, max ${spec.max} chars): ${spec.label}${spec.hint ? `, ${spec.hint}` : ''}`)
  }
  out.push(`- "statusType" (one of ${STATUS_TYPES.map((t) => `"${t}"`).join(', ')}): listing status`)
  out.push('- "representation" ("buyer" or "seller"): which side PorterGoldberg represented, sold listings only')
  for (const [key, spec] of Object.entries(PARAGRAPH_FIELDS)) out.push(`- "${n(key as PatchParagraphKey)}" (list of paragraph strings): ${spec.label}`)
  for (const [key, spec] of Object.entries(LABEL_VALUE_FIELDS)) {
    out.push(`- "${n(key as PatchLabelValueKey)}" (list of { "label": string, "value": string }): ${spec.label}, ${spec.hint}`)
  }
  out.push(
    `- "${n('propertySite.residenceTypes')}" (list of { "name": string, "summary": string, "highlights": string[] }): residence types, summary is a units / beds / baths line`
  )
  out.push(`- "${n('propertySite.featureGroups')}" (list of { "title": string, "items": string[] }): features & finishes groups`)
  out.push(
    `- "${n('propertySite.units')}" (list of unit changes, merged by "_key"): each item is { "_key"?: string, ${UNIT_TEXT_KEYS.map((k) => `"${k}"?: string`).join(', ')}, "status"?: one of ${PROPERTY_UNIT_STATUSES.map((s) => `"${s.value}"`).join(', ')}${opts.unitDimensions ? ', "dimensions"?: [{ "room": string, "size": string }]' : ''} }. residenceType like "Duplex Residence"; summary like "3 bed · 3.5 bath · two levels"; level like "Floors 1–2"${opts.unitDimensions ? '; room sizes like "16′ × 20′" (prime ′ and ×)' : ''}`
  )
  return out.join('\n')
}

const nonEmpty = (value: unknown): boolean => !(typeof value === 'string' && value.trim() === '')

/**
 * Drops the empty values a structured-output model returns for "not in the material" (it fills every
 * optional field), so they are neither proposed as blanks nor reported as invalid. Non-empty values
 * are left exactly as they are for the validator.
 */
export function pruneEmptyUpdates(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(raw)) {
    let next: unknown = value
    if (Array.isArray(value)) {
      next = value
        .map((item) => {
          if (typeof item === 'string') return item.trim() === '' ? null : item
          if (!isRecord(item)) return item
          if (isLabelValueKey(key)) return nonEmpty(item.label) && nonEmpty(item.value) ? item : null
          if (key === 'propertySite.residenceTypes') {
            if (!nonEmpty(item.name)) return null
            return Array.isArray(item.highlights) ? { ...item, highlights: item.highlights.filter(nonEmpty) } : item
          }
          if (key === 'propertySite.featureGroups') {
            if (!nonEmpty(item.title)) return null
            return Array.isArray(item.items) ? { ...item, items: item.items.filter(nonEmpty) } : item
          }
          if (key === 'propertySite.units') {
            const fields = Object.fromEntries(Object.entries(item).filter(([, v]) => nonEmpty(v) && !(Array.isArray(v) && v.length === 0)))
            return Object.keys(fields).some((k) => k !== '_key') ? fields : null
          }
          return item
        })
        .filter((item) => item !== null)
      if (Array.isArray(next) && next.length === 0) continue
    } else if (!nonEmpty(value)) {
      continue
    }
    out[key] = next
  }
  return out
}
