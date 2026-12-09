/**
 * Listing interview assistant (components/listing-editor/ListingInterviewPanel.tsx,
 * app/api/listings/[id]/interview/route.ts).
 *
 * Holds the typed allowlist of form fields the interview may set (keys are the editor's own
 * form-state paths from lib/listing-editor.ts, dotted for nested values), the listing snapshot
 * sent to the model, the system prompt, and parsing / validation / applying of the model's
 * ```listing_patch``` blocks. Client-safe and pure.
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
export const INTERVIEW_TEXT_FIELDS = {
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

export type InterviewTextKey = keyof typeof INTERVIEW_TEXT_FIELDS

type ParagraphSiteKey = 'introParagraphs' | 'developerBio'
const PARAGRAPH_FIELDS = {
  'propertySite.introParagraphs': { label: 'Intro paragraphs', site: 'introParagraphs' },
  'propertySite.developerBio': { label: 'Developer bio', site: 'developerBio' },
} as const satisfies Record<string, { label: string; site: ParagraphSiteKey }>
export type InterviewParagraphKey = keyof typeof PARAGRAPH_FIELDS

type LabelValueSiteKey = 'facts' | 'glance'
const LABEL_VALUE_FIELDS = {
  'propertySite.facts': { label: 'Hero facts', site: 'facts', hint: 'short facts under the hero, e.g. { "label": "boutique residences", "value": "8" }' },
  'propertySite.glance': { label: 'At a Glance', site: 'glance', hint: 'e.g. { "label": "Delivery", "value": "Spring 2027" }' },
} as const satisfies Record<string, { label: string; site: LabelValueSiteKey; hint: string }>
export type InterviewLabelValueKey = keyof typeof LABEL_VALUE_FIELDS

const SPECIAL_FIELD_LABELS = {
  statusType: 'Status type',
  representation: 'Represented',
  'propertySite.residenceTypes': 'Residence types',
  'propertySite.featureGroups': 'Feature groups',
  'propertySite.units': 'Units',
} as const
type SpecialKey = keyof typeof SPECIAL_FIELD_LABELS

export type InterviewFieldKey = InterviewTextKey | InterviewParagraphKey | InterviewLabelValueKey | SpecialKey

export const INTERVIEW_FIELD_KEYS: readonly InterviewFieldKey[] = [
  ...(Object.keys(INTERVIEW_TEXT_FIELDS) as InterviewTextKey[]),
  'statusType',
  'representation',
  ...(Object.keys(PARAGRAPH_FIELDS) as InterviewParagraphKey[]),
  ...(Object.keys(LABEL_VALUE_FIELDS) as InterviewLabelValueKey[]),
  'propertySite.residenceTypes',
  'propertySite.featureGroups',
  'propertySite.units',
]

function isTextKey(key: string): key is InterviewTextKey {
  return Object.prototype.hasOwnProperty.call(INTERVIEW_TEXT_FIELDS, key)
}
function isParagraphKey(key: string): key is InterviewParagraphKey {
  return Object.prototype.hasOwnProperty.call(PARAGRAPH_FIELDS, key)
}
function isLabelValueKey(key: string): key is InterviewLabelValueKey {
  return Object.prototype.hasOwnProperty.call(LABEL_VALUE_FIELDS, key)
}
export function isInterviewFieldKey(key: string): key is InterviewFieldKey {
  return (INTERVIEW_FIELD_KEYS as readonly string[]).includes(key)
}

export function interviewFieldLabel(key: InterviewFieldKey): string {
  if (isTextKey(key)) return INTERVIEW_TEXT_FIELDS[key].label
  if (isParagraphKey(key)) return PARAGRAPH_FIELDS[key].label
  if (isLabelValueKey(key)) return LABEL_VALUE_FIELDS[key].label
  return SPECIAL_FIELD_LABELS[key]
}

/** Unit text fields the interview may set. Images, floor plans, photos and `hidden` are never set. */
export const INTERVIEW_UNIT_TEXT_FIELDS = {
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
export type InterviewUnitTextKey = keyof typeof INTERVIEW_UNIT_TEXT_FIELDS
const UNIT_TEXT_KEYS = Object.keys(INTERVIEW_UNIT_TEXT_FIELDS) as InterviewUnitTextKey[]

// -----------------------------------------------------------------------------
// Validated updates
// -----------------------------------------------------------------------------

export type InterviewLabelValue = { label: string; value: string }
export type InterviewResidenceType = { name: string; summary: string; highlights: string[] }
export type InterviewFeatureGroup = { title: string; items: string[] }
export type InterviewRoom = { room: string; size: string }
export type InterviewUnitUpdate = {
  /** null adds a new unit */
  _key: string | null
  fields: Partial<Record<InterviewUnitTextKey, string>>
  status?: PropertyUnitStatus | ''
  dimensions?: InterviewRoom[]
}

export type InterviewUpdate =
  | { kind: 'text'; key: InterviewTextKey; value: string }
  | { kind: 'statusType'; key: 'statusType'; value: ListingStatusType }
  | { kind: 'representation'; key: 'representation'; value: Representation | '' }
  | { kind: 'paragraphs'; key: InterviewParagraphKey; value: string[] }
  | { kind: 'labelValues'; key: InterviewLabelValueKey; value: InterviewLabelValue[] }
  | { kind: 'residenceTypes'; key: 'propertySite.residenceTypes'; value: InterviewResidenceType[] }
  | { kind: 'featureGroups'; key: 'propertySite.featureGroups'; value: InterviewFeatureGroup[] }
  | { kind: 'units'; key: 'propertySite.units'; value: InterviewUnitUpdate[] }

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

function rooms(value: unknown, path: string, mode: Mode): InterviewRoom[] {
  return list(value, path, 60).map((item, i) => {
    const p = `${path}[${i}]`
    if (!isRecord(item)) throw new Error(`${p} must be an object with "room" and "size"`)
    onlyKeys(item, ['room', 'size'], p)
    return { room: text(item.room, `${p}.room`, 200, mode, { required: true }), size: text(item.size, `${p}.size`, 100, mode, { required: true }) }
  })
}

function unitUpdates(value: unknown, path: string, mode: Mode): InterviewUnitUpdate[] {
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

    const fields: Partial<Record<InterviewUnitTextKey, string>> = {}
    for (const k of UNIT_TEXT_KEYS) {
      if (item[k] === undefined) continue
      fields[k] = text(item[k], `${p}.${k}`, INTERVIEW_UNIT_TEXT_FIELDS[k].max, mode)
    }
    const update: InterviewUnitUpdate = { _key: key, fields }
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
function parseUpdate(key: string, value: unknown, mode: Mode): InterviewUpdate {
  if (isTextKey(key)) {
    const spec: TextSpec = INTERVIEW_TEXT_FIELDS[key]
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
  throw new Error(`"${key}" is not a field the interview can set`)
}

// -----------------------------------------------------------------------------
// Snapshot (what the model sees)
// -----------------------------------------------------------------------------

export type InterviewJson = string | number | boolean | null | InterviewJson[] | { [key: string]: InterviewJson }
export type InterviewSnapshot = Record<InterviewFieldKey, InterviewJson>

export function buildInterviewSnapshot(v: ListingFormValues): InterviewSnapshot {
  const s = v.propertySite
  const textEntries = (Object.keys(INTERVIEW_TEXT_FIELDS) as InterviewTextKey[]).map((k) => [k, INTERVIEW_TEXT_FIELDS[k].get(v)] as const)
  return {
    ...(Object.fromEntries(textEntries) as Record<InterviewTextKey, string>),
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

/** Validates an untrusted snapshot (the route's `currentListing`). Throws on the first problem. */
export function parseInterviewSnapshot(raw: unknown): InterviewSnapshot {
  if (!isRecord(raw)) throw new Error('currentListing must be an object')
  const missing = INTERVIEW_FIELD_KEYS.filter((k) => !(k in raw))
  if (missing.length > 0) throw new Error(`currentListing is missing ${missing.join(', ')}`)
  onlyKeys(raw, INTERVIEW_FIELD_KEYS, 'currentListing')
  for (const key of INTERVIEW_FIELD_KEYS) parseUpdate(key, raw[key], { kind: 'snapshot' })
  // Every key is checked above, all the way down, so the record holds only allowlisted JSON.
  return raw as InterviewSnapshot
}

// -----------------------------------------------------------------------------
// ```listing_patch``` blocks
// -----------------------------------------------------------------------------

const PATCH_OPEN = '```listing_patch'
const FENCE_CLOSE = '\n```'

type BlockScan = { visible: string; blocks: string[]; unterminated: boolean }

function scanBlocks(text: string): BlockScan {
  let visible = ''
  const blocks: string[] = []
  let i = 0
  for (;;) {
    const start = text.indexOf(PATCH_OPEN, i)
    if (start === -1) {
      visible += text.slice(i)
      return { visible, blocks, unterminated: false }
    }
    visible += text.slice(i, start)
    const bodyStart = start + PATCH_OPEN.length
    const close = text.indexOf(FENCE_CLOSE, bodyStart)
    if (close === -1) return { visible, blocks, unterminated: true }
    blocks.push(text.slice(bodyStart, close).trim())
    i = close + FENCE_CLOSE.length
  }
}

/**
 * The assistant text without any ```listing_patch``` block. An unterminated block (mid-stream or
 * truncated) is hidden too. While streaming, a trailing partial opening fence ("``", "```listing_pa")
 * is held back so it never flashes in the bubble.
 */
export function stripPatchBlocks(text: string, opts: { streaming: boolean }): string {
  let visible = scanBlocks(text).visible
  if (opts.streaming) {
    for (let n = Math.min(PATCH_OPEN.length - 1, visible.length); n > 0; n--) {
      if (visible.endsWith(PATCH_OPEN.slice(0, n))) {
        visible = visible.slice(0, -n)
        break
      }
    }
  }
  return visible.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** True while the text ends inside an unfinished ```listing_patch``` block (the proposed updates are still streaming). */
export function hasOpenPatchBlock(text: string): boolean {
  return scanBlocks(text).unterminated
}

export type InterviewPatchResult = {
  updates: InterviewUpdate[]
  missingPriorityFields: string[]
  readyForCopy: boolean | null
  /** Unknown keys, invalid values and malformed blocks, for the user to see. */
  problems: string[]
}

function parsePatchObject(raw: unknown, current: ListingFormValues, problems: string[], prefix: string) {
  const updates: InterviewUpdate[] = []
  let missingPriorityFields: string[] | null = null
  let readyForCopy: boolean | null = null
  if (!isRecord(raw)) {
    problems.push(`${prefix}the patch is not a JSON object.`)
    return { updates, missingPriorityFields, readyForCopy }
  }
  const extra = Object.keys(raw).filter((k) => !['updates', 'missingPriorityFields', 'readyForCopy'].includes(k))
  if (extra.length > 0) problems.push(`${prefix}unknown patch keys ${extra.map((k) => `"${k}"`).join(', ')} were ignored.`)

  if (raw.updates === undefined) problems.push(`${prefix}"updates" is missing.`)
  else if (!isRecord(raw.updates)) problems.push(`${prefix}"updates" must be an object.`)
  else {
    const mode: Mode = { kind: 'patch', unitKeys: new Set(current.propertySite.units.map((u) => u._key)) }
    for (const [key, value] of Object.entries(raw.updates)) {
      try {
        updates.push(parseUpdate(key, value, mode))
      } catch (error) {
        problems.push(`${prefix}${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }

  if (raw.missingPriorityFields === undefined) problems.push(`${prefix}"missingPriorityFields" is missing.`)
  else if (!Array.isArray(raw.missingPriorityFields) || !raw.missingPriorityFields.every((x) => typeof x === 'string')) {
    problems.push(`${prefix}"missingPriorityFields" must be a list of field names.`)
  } else missingPriorityFields = raw.missingPriorityFields.slice(0, 40)

  if (raw.readyForCopy === undefined) problems.push(`${prefix}"readyForCopy" is missing.`)
  else if (typeof raw.readyForCopy !== 'boolean') problems.push(`${prefix}"readyForCopy" must be true or false.`)
  else readyForCopy = raw.readyForCopy

  return { updates, missingPriorityFields, readyForCopy }
}

/**
 * Parses every ```listing_patch``` block in a finished reply. Returns null when there is none.
 * Several blocks are merged in order (a later value for the same key wins).
 */
export function parseInterviewPatch(text: string, current: ListingFormValues): InterviewPatchResult | null {
  const scan = scanBlocks(text)
  if (scan.blocks.length === 0 && !scan.unterminated) return null

  const problems: string[] = []
  const byKey = new Map<InterviewFieldKey, InterviewUpdate>()
  let missingPriorityFields: string[] = []
  let readyForCopy: boolean | null = null

  scan.blocks.forEach((body, i) => {
    const prefix = scan.blocks.length > 1 ? `Block ${i + 1}: ` : ''
    let raw: unknown
    try {
      raw = JSON.parse(body)
    } catch (error) {
      problems.push(`${prefix}the patch is not valid JSON (${error instanceof Error ? error.message : String(error)}).`)
      return
    }
    const parsed = parsePatchObject(raw, current, problems, prefix)
    for (const u of parsed.updates) {
      byKey.delete(u.key)
      byKey.set(u.key, u)
    }
    if (parsed.missingPriorityFields) missingPriorityFields = parsed.missingPriorityFields
    if (parsed.readyForCopy !== null) readyForCopy = parsed.readyForCopy
  })
  if (scan.unterminated) problems.push('The reply ended inside an unfinished listing_patch block, so that block was not read.')

  return { updates: [...byKey.values()], missingPriorityFields, readyForCopy, problems }
}

// -----------------------------------------------------------------------------
// Applying and describing updates
// -----------------------------------------------------------------------------

function applyUnits(units: UnitRow[], updates: InterviewUnitUpdate[]): UnitRow[] {
  const next = [...units]
  for (const u of updates) {
    let index = -1
    let base: UnitRow
    if (u._key === null) {
      base = emptyUnit()
    } else {
      index = next.findIndex((x) => x._key === u._key)
      if (index === -1) throw new Error(`Unit "${u._key}" is no longer in the form. Ask the assistant again.`)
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
export function applyInterviewUpdates(values: ListingFormValues, updates: InterviewUpdate[]): ListingFormValues {
  return updates.reduce<ListingFormValues>((v, u) => {
    switch (u.kind) {
      case 'text':
        return INTERVIEW_TEXT_FIELDS[u.key].set(v, u.value)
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

export type InterviewChangeRow = { key: string; label: string; before: string; after: string }

const lines = (items: string[]) => items.filter((s) => s.trim() !== '').join('\n')

function unitTitle(unit: Pick<UnitRow, 'name'> | undefined, fallback: string): string {
  return unit?.name ? `Unit ${unit.name}` : fallback
}

/** Human-readable before/after rows for the preview. */
export function describeInterviewUpdates(values: ListingFormValues, updates: InterviewUpdate[]): InterviewChangeRow[] {
  const s = values.propertySite
  const rows: InterviewChangeRow[] = []
  for (const u of updates) {
    const label = interviewFieldLabel(u.key)
    switch (u.kind) {
      case 'text':
        rows.push({ key: u.key, label, before: INTERVIEW_TEXT_FIELDS[u.key].get(values), after: u.value })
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
        const fmt = (r: InterviewResidenceType) => [r.name, r.summary, ...r.highlights.map((h) => `  • ${h}`)].filter(Boolean).join('\n')
        rows.push({ key: u.key, label, before: s.residenceTypes.map(fmt).join('\n'), after: u.value.map(fmt).join('\n') })
        break
      }
      case 'featureGroups': {
        const fmt = (g: InterviewFeatureGroup) => [g.title, ...g.items.map((x) => `  • ${x}`)].join('\n')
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
            const fieldLabel = INTERVIEW_UNIT_TEXT_FIELDS[k].label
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
          rows.push({ key: `${u.key}:${unitUpdate._key ?? `new-${i}`}`, label: `${label}: ${title}`, before: before.join('\n'), after: after.join('\n') })
        })
        break
    }
  }
  return rows
}

// -----------------------------------------------------------------------------
// System prompt
// -----------------------------------------------------------------------------

function fieldGuide(): string {
  const out: string[] = []
  for (const key of Object.keys(INTERVIEW_TEXT_FIELDS) as InterviewTextKey[]) {
    const spec: TextSpec = INTERVIEW_TEXT_FIELDS[key]
    const type = spec.format === 'number' ? 'string of digits' : spec.format === 'url' ? 'URL string' : 'string'
    out.push(`- "${key}" (${type}, max ${spec.max} chars): ${spec.label}${spec.hint ? `, ${spec.hint}` : ''}`)
  }
  out.push(`- "statusType" (one of ${STATUS_TYPES.map((t) => `"${t}"`).join(', ')}): listing status`)
  out.push('- "representation" ("buyer" or "seller"): which side PorterGoldberg represented, sold listings only')
  for (const [key, spec] of Object.entries(PARAGRAPH_FIELDS)) out.push(`- "${key}" (list of paragraph strings): ${spec.label}`)
  for (const [key, spec] of Object.entries(LABEL_VALUE_FIELDS)) {
    out.push(`- "${key}" (list of { "label": string, "value": string }): ${spec.label}, ${spec.hint}`)
  }
  out.push(
    '- "propertySite.residenceTypes" (list of { "name": string, "summary": string, "highlights": string[] }): residence types, summary is a units / beds / baths line'
  )
  out.push('- "propertySite.featureGroups" (list of { "title": string, "items": string[] }): features & finishes groups')
  out.push(
    `- "propertySite.units" (list of unit changes, merged by "_key"): each item is { "_key"?: string, ${UNIT_TEXT_KEYS.map((k) => `"${k}"?: string`).join(', ')}, "status"?: one of ${PROPERTY_UNIT_STATUSES.map((s) => `"${s.value}"`).join(', ')}, "dimensions"?: [{ "room": string, "size": string }] }. residenceType like "Duplex Residence"; summary like "3 bed · 3.5 bath · two levels"; level like "Floors 1–2"; room sizes like "16′ × 20′" (prime ′ and ×)`
  )
  return out.join('\n')
}

export const INTERVIEW_START_MESSAGE =
  'Interview me about this listing. Ask about the most important details that are still missing, one question at a time.'

export function buildInterviewSystemPrompt(snapshot: InterviewSnapshot): string {
  return `You are the PorterGoldberg listing interview assistant. Use the listing-interview skill.

You interview a PorterGoldberg real estate agent to fill in the listing editor for a Chicago property and its property website. The agent's current draft (including unsaved edits) is the JSON at the end of this message. Its keys are the editor's field names.

Rules:
1. Every non-empty value in the JSON is already known. Never ask about a field that is already populated unless the agent brings it up.
2. Ask ONE concise question at a time (one or two sentences). Start with the empty fields that matter most for buyers: address, price, beds, baths, square feet, status, units and their details, then the website copy facts.
3. Never invent facts. Only record what the agent tells you.
4. When the agent's message gives new facts, end your reply with exactly one fenced block in this exact form:
\`\`\`listing_patch
{ "updates": { ... }, "missingPriorityFields": [ ... ], "readyForCopy": boolean }
\`\`\`
   - "updates" keys must be taken exactly from the allowed list below (dotted names are flat keys, e.g. "propertySite.tagline": "..."; never nest objects). Include only fields the agent's facts change. Never send empty values.
   - List values replace the whole list, so include the existing items you want to keep.
   - "propertySite.units" changes units by "_key": include the unit's "_key" from the JSON and only the fields to change. To add a unit, omit "_key" and include "name". Units are never removed by the interview.
   - Never set images, floor plans, photos, files, the slug, agents or visibility toggles; the agent does those in the editor.
   - "missingPriorityFields": allowed keys that are still empty and matter most, most important first.
   - "readyForCopy": true once the facts are complete enough to write the website copy (tagline, intro, SEO description).
   - Leave the block out when the message has no new facts. Never mention the block in your visible text.
5. Write plain conversational text, no headings.
6. Every reply MUST start with visible text: when you recorded facts, confirm them in a few words, then ask your next question. The listing_patch block always comes after that text, never on its own.

Allowed update keys:
${fieldGuide()}

Current listing JSON:
${JSON.stringify(snapshot)}`
}

// -----------------------------------------------------------------------------
// Streaming (OpenAI-compatible server-sent events, plus Hermes progress events)
// -----------------------------------------------------------------------------

/** One server-sent event: its `event:` name ('message' when the server sent none) and its joined `data:` lines. */
export type SseEvent = { event: string; data: string }

/** Splits an SSE byte stream (decoded to text) into events, keeping each event's name. */
export class SseDecoder {
  private buffer = ''
  private data: string[] = []
  private event = ''

  push(chunk: string): SseEvent[] {
    this.buffer += chunk
    const out: SseEvent[] = []
    let newline = this.buffer.indexOf('\n')
    while (newline !== -1) {
      this.line(this.buffer.slice(0, newline).replace(/\r$/, ''), out)
      this.buffer = this.buffer.slice(newline + 1)
      newline = this.buffer.indexOf('\n')
    }
    return out
  }

  /** Call once the stream ends. */
  flush(): SseEvent[] {
    const out: SseEvent[] = []
    if (this.buffer !== '') this.line(this.buffer.replace(/\r$/, ''), out)
    this.buffer = ''
    this.line('', out)
    return out
  }

  private line(line: string, out: SseEvent[]) {
    if (line === '') {
      if (this.data.length > 0) out.push({ event: this.event || 'message', data: this.data.join('\n') })
      this.data = []
      this.event = ''
    } else if (line.startsWith('data:')) {
      this.data.push(line.slice(5).replace(/^ /, ''))
    } else if (line.startsWith('event:')) {
      this.event = line.slice(6).trim()
    }
    // Comments (":") and the id: / retry: fields are not used.
  }
}

/**
 * Reads one OpenAI chat-completion chunk. Only `delta.content` is reply text; `reasoning` says the
 * chunk carried a reasoning delta (`reasoning_content` / `reasoning`), which is never shown but
 * means the model is thinking. Throws on an error event.
 */
export function readChatChunk(payload: string): { done: true } | { done: false; content: string; reasoning: boolean } {
  if (payload.trim() === '[DONE]') return { done: true }
  let json: unknown
  try {
    json = JSON.parse(payload)
  } catch {
    throw new Error(`The assistant sent an unreadable stream chunk: ${payload.slice(0, 120)}`)
  }
  if (!isRecord(json)) throw new Error('The assistant sent an unreadable stream chunk')
  if (json.error !== undefined) {
    const message = isRecord(json.error) && typeof json.error.message === 'string' ? json.error.message : JSON.stringify(json.error)
    throw new Error(`The assistant failed mid-reply: ${message}`)
  }
  const choice = Array.isArray(json.choices) ? json.choices[0] : undefined
  const delta = isRecord(choice) ? choice.delta : undefined
  // Role-only and finish chunks carry no content.
  const content = isRecord(delta) && typeof delta.content === 'string' ? delta.content : ''
  const reasoning =
    isRecord(delta) &&
    ((typeof delta.reasoning_content === 'string' && delta.reasoning_content !== '') ||
      (typeof delta.reasoning === 'string' && delta.reasoning !== ''))
  return { done: false, content, reasoning }
}

/** What one event of the interview stream means for the panel. */
export type InterviewStreamUpdate =
  | { kind: 'done' }
  | { kind: 'delta'; content: string; reasoning: boolean }
  /** Hermes started (running) or finished a tool call. Only the tool kind is kept; labels can hold personal data. */
  | { kind: 'tool'; id: string; tool: string; running: boolean }
  /** Hermes is waiting to retry the model (attempt / attempts are null when the status line did not say). */
  | { kind: 'retry'; rateLimited: boolean; attempt: number | null; attempts: number | null }
  | { kind: 'ignored' }

function eventJson(event: SseEvent): UnknownRecord {
  let json: unknown
  try {
    json = JSON.parse(event.data)
  } catch {
    throw new Error(`The assistant sent an unreadable ${event.event} event: ${event.data.slice(0, 120)}`)
  }
  if (!isRecord(json)) throw new Error(`The assistant sent an unreadable ${event.event} event`)
  return json
}

const RETRY_ATTEMPT = /\(attempt (\d+)\s*\/\s*(\d+)\)/i

/** Interprets one SSE event from the interview route (Hermes's OpenAI-compatible stream). */
export function readInterviewEvent(event: SseEvent): InterviewStreamUpdate {
  switch (event.event) {
    case 'message': {
      const chunk = readChatChunk(event.data)
      return chunk.done ? { kind: 'done' } : { kind: 'delta', content: chunk.content, reasoning: chunk.reasoning }
    }
    case 'hermes.tool.progress': {
      // {"tool": "web_search", "emoji": "🔍", "label": "\"222 West Mildred\" Chicago", "toolCallId": "call-…", "status": "running"}
      // then {"tool": "web_search", "toolCallId": "call-…", "status": "completed"}. Any status but "running" means it stopped.
      const json = eventJson(event)
      if (typeof json.toolCallId !== 'string' || typeof json.tool !== 'string' || typeof json.status !== 'string') {
        throw new Error(`The assistant sent a malformed tool progress event: ${event.data.slice(0, 120)}`)
      }
      return { kind: 'tool', id: json.toolCallId, tool: json.tool, running: json.status === 'running' }
    }
    case 'hermes.status': {
      // {"kind": "lifecycle", "text": "⏱️ Rate limited. Resets in ~18h 35m. Waiting 2.3s (attempt 2/3)..."}
      const json = eventJson(event)
      if (typeof json.text !== 'string') throw new Error(`The assistant sent a malformed status event: ${event.data.slice(0, 120)}`)
      const rateLimited = /rate.?limit/i.test(json.text)
      const attempt = RETRY_ATTEMPT.exec(json.text)
      if (!rateLimited && !attempt) {
        // Other lifecycle lines are technical (context compression, session bookkeeping); not for agents.
        return { kind: 'ignored' }
      }
      return { kind: 'retry', rateLimited, attempt: attempt ? Number(attempt[1]) : null, attempts: attempt ? Number(attempt[2]) : null }
    }
    default:
      // Hermes may add more custom events. They only describe progress; the reply itself always arrives as
      // unnamed ("message") chunks, so skipping a name we do not know never loses any of the answer.
      return { kind: 'ignored' }
  }
}

/** What the assistant is doing while a reply is pending, for the live status line. */
export type InterviewActivity = {
  /** 'waiting' until the first chunk, 'thinking' while it reasons, 'writing' once reply text arrives */
  phase: 'waiting' | 'thinking' | 'writing'
  /** Tool calls still running, oldest first */
  tools: { id: string; tool: string }[]
  /** Set while Hermes waits to retry the model; cleared by the next chunk or tool event */
  retry: { rateLimited: boolean; attempt: number | null; attempts: number | null } | null
}

export const INITIAL_INTERVIEW_ACTIVITY: InterviewActivity = { phase: 'waiting', tools: [], retry: null }

export function nextInterviewActivity(activity: InterviewActivity, update: InterviewStreamUpdate): InterviewActivity {
  switch (update.kind) {
    case 'delta': {
      const phase = update.content !== '' ? 'writing' : update.reasoning && activity.phase === 'waiting' ? 'thinking' : activity.phase
      return { ...activity, phase, retry: null }
    }
    case 'tool': {
      const others = activity.tools.filter((t) => t.id !== update.id)
      return { ...activity, tools: update.running ? [...others, { id: update.id, tool: update.tool }] : others, retry: null }
    }
    case 'retry':
      return { ...activity, retry: { rateLimited: update.rateLimited, attempt: update.attempt, attempts: update.attempts } }
    case 'done':
    case 'ignored':
      return activity
  }
}

/** A friendly description of a Hermes tool, by kind only (never its arguments). */
export function interviewToolLabel(tool: string): string {
  if (tool === 'web_search') return 'Searching the web…'
  if (tool === 'web_extract' || tool.startsWith('browser')) return 'Reading a web page…'
  if (tool.startsWith('skill')) return 'Checking its interview guide…'
  if (tool === 'memory' || tool === 'session_search') return 'Checking earlier notes on this listing…'
  return 'Looking something up…'
}

/** One short line for the pending reply, e.g. "Searching the web…" or "Rate limited, retrying (2 of 3)…". */
export function interviewActivityLabel(activity: InterviewActivity, opts: { writingUpdates: boolean }): string {
  const { retry } = activity
  if (retry) {
    const count = retry.attempt !== null && retry.attempts !== null ? ` (${retry.attempt} of ${retry.attempts})` : ''
    return retry.rateLimited ? `Rate limited, retrying${count}…` : `Retrying${count}…`
  }
  const tool = activity.tools.at(-1)
  if (tool) return interviewToolLabel(tool.tool)
  if (activity.phase === 'writing') return opts.writingUpdates ? 'Preparing proposed updates…' : 'Writing…'
  return 'Thinking…'
}
