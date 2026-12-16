/**
 * Website Copy registry (user decision 2026-12-16). Pure: no I/O.
 *
 * The copy shown on the website lives in HubSpot "Website Copy" fields. They are the source of truth:
 * - Generate AI Draft only fills EMPTY fields; it never replaces text that is there, whoever wrote it.
 * - The sync mirrors the HubSpot text into the Sanity display fields (a backup), and keeps a private history.
 * - An empty HubSpot field never clears text on the website.
 *
 * Every comparison runs on normalized text (`normalizeCopyText`): CRLF → LF, trailing spaces trimmed per line and
 * at the end, 3+ newlines collapsed to 2. The normalized value goes to Sanity; it is never written back to HubSpot.
 *
 * Formats: `line` (one line: whitespace runs become one space), `paragraphs` (blank line between paragraphs),
 * `finishes` (a heading line, then "- item" lines; a blank line between groups; strict, with line numbers).
 * Phase 2 (not implemented): photo captions/alt text as one textarea (`web_photo_captions`, a `captions` format,
 * one "<photo name>: caption | alt" line per photo). Add it here as a new format and field; nothing else in this
 * file assumes the list below is final.
 */

import { createHash } from 'node:crypto'
import {
  DEVELOPMENT_COPY_PROPERTIES,
  LISTING_COPY_PROPERTIES,
  type CopyProperty,
  type DevelopmentCopyProperties,
  type ListingCopyProperties,
} from '../hubspot/listing-properties'

export type CopyFieldKey = 'headline' | 'buildingDescription' | 'finishes' | 'description' | 'seoTitle' | 'seoDescription'

/** Which HubSpot object (and Sanity type) a field lives on: a Project/development, or a Listing (unit or standalone). */
export type CopyRecordKind = 'development' | 'listing'

export type CopyFormat = 'line' | 'paragraphs' | 'finishes'

export type FinishGroup = { title: string; items: string[] }

/** A parsed, valid copy value. */
export type CopyValue = { kind: 'text'; text: string } | { kind: 'finishes'; groups: FinishGroup[] }

/** Where the value goes in Sanity: a top-level field, or a key of the `seo` object. */
export type SanityCopyTarget =
  | { field: 'headline' | 'architectureNarrative' | 'description' | 'finishPackages' }
  | { field: 'seo'; key: 'title' | 'description' }

export type CopyFieldDef = {
  key: CopyFieldKey
  record: CopyRecordKind
  property: CopyProperty
  /** The HubSpot label agents see. */
  label: string
  format: CopyFormat
  sanity: SanityCopyTarget
  /** Hard limit (characters of the normalized text): longer text is refused. */
  maxChars: number
  /** Soft limit: longer text is accepted with a warning. */
  warnChars?: number
  /** Hard word limits (headline). */
  words?: { min: number; max: number }
  /** Words outside this range are accepted with a warning (the AI's own target). */
  warnWords?: { min: number; max: number }
}

/** Every Website Copy field, in the order agents see them. */
export const COPY_FIELDS: readonly CopyFieldDef[] = [
  {
    key: 'headline',
    record: 'development',
    property: 'web_headline',
    label: DEVELOPMENT_COPY_PROPERTIES.web_headline.label,
    format: 'line',
    sanity: { field: 'headline' },
    maxChars: 200,
    words: { min: 1, max: 20 },
    warnWords: { min: 6, max: 12 },
  },
  {
    key: 'buildingDescription',
    record: 'development',
    property: 'web_building_description',
    label: DEVELOPMENT_COPY_PROPERTIES.web_building_description.label,
    format: 'paragraphs',
    sanity: { field: 'architectureNarrative' },
    maxChars: 6000,
  },
  {
    key: 'finishes',
    record: 'development',
    property: 'web_finishes',
    label: DEVELOPMENT_COPY_PROPERTIES.web_finishes.label,
    format: 'finishes',
    sanity: { field: 'finishPackages' },
    maxChars: 6000,
  },
  {
    key: 'seoTitle',
    record: 'development',
    property: 'web_seo_title',
    label: DEVELOPMENT_COPY_PROPERTIES.web_seo_title.label,
    format: 'line',
    sanity: { field: 'seo', key: 'title' },
    maxChars: 70,
    warnChars: 60,
  },
  {
    key: 'seoDescription',
    record: 'development',
    property: 'web_seo_description',
    label: DEVELOPMENT_COPY_PROPERTIES.web_seo_description.label,
    format: 'line',
    sanity: { field: 'seo', key: 'description' },
    maxChars: 200,
    warnChars: 160,
  },
  {
    key: 'description',
    record: 'listing',
    property: 'web_description',
    label: LISTING_COPY_PROPERTIES.web_description.label,
    format: 'paragraphs',
    sanity: { field: 'description' },
    maxChars: 4000,
  },
  {
    key: 'seoTitle',
    record: 'listing',
    property: 'web_seo_title',
    label: LISTING_COPY_PROPERTIES.web_seo_title.label,
    format: 'line',
    sanity: { field: 'seo', key: 'title' },
    maxChars: 70,
    warnChars: 60,
  },
  {
    key: 'seoDescription',
    record: 'listing',
    property: 'web_seo_description',
    label: LISTING_COPY_PROPERTIES.web_seo_description.label,
    format: 'line',
    sanity: { field: 'seo', key: 'description' },
    maxChars: 200,
    warnChars: 160,
  },
]

export function copyFieldsFor(record: CopyRecordKind): CopyFieldDef[] {
  return COPY_FIELDS.filter((def) => def.record === record)
}

export function copyFieldDef(record: CopyRecordKind, key: CopyFieldKey): CopyFieldDef {
  const def = COPY_FIELDS.find((candidate) => candidate.record === record && candidate.key === key)
  if (!def) throw new Error(`No Website Copy field "${key}" on ${record}`)
  return def
}

/** Every HubSpot copy property name (the HubSpot writer's allowlist and length checks use this). */
export function copyPropertyLimits(): Map<CopyProperty, number> {
  const limits = new Map<CopyProperty, number>()
  for (const def of COPY_FIELDS) {
    const known = limits.get(def.property)
    if (known !== undefined && known !== def.maxChars) throw new Error(`Website Copy property ${def.property} has two limits`)
    limits.set(def.property, def.maxChars)
  }
  return limits
}

export type CopyBag = DevelopmentCopyProperties | ListingCopyProperties

/** The raw HubSpot value of a field from a record's copy bag. */
export function rawCopyOf(def: CopyFieldDef, bag: CopyBag): string | null {
  if (def.record === 'development') {
    if (!('web_headline' in bag)) throw new Error(`Copy field ${def.property} read from a Listing copy bag`)
    return bag[def.property as keyof DevelopmentCopyProperties]
  }
  if (!('web_description' in bag)) throw new Error(`Copy field ${def.property} read from a Project copy bag`)
  return bag[def.property as keyof ListingCopyProperties]
}

// ---------------------------------------------------------------------------------------------
// Normalize, hash
// ---------------------------------------------------------------------------------------------

/** CRLF → LF, trailing whitespace trimmed per line and at the end, leading whitespace dropped, 3+ newlines → 2. */
export function normalizeCopyText(raw: string | null): string {
  if (raw === null) return ''
  return raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
    .join('\n')
    .replace(/^\s+/, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s+$/, '')
}

/** sha256 of the normalized text (16 hex). Stored in `pipelineCopy`; the cache key uses it for kept fields. */
export function copyHash(normalized: string): string {
  return createHash('sha256').update(normalized).digest('hex').slice(0, 16)
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter((word) => /[A-Za-z0-9]/.test(word)).length
}

// ---------------------------------------------------------------------------------------------
// Parse (HubSpot text → value), format (value → HubSpot text)
// ---------------------------------------------------------------------------------------------

export type CopyParse = { ok: true; value: CopyValue; warnings: string[] } | { ok: false; problems: string[] }

/** Strict finishes parse. Line numbers count the lines as typed in HubSpot. */
export function parseFinishes(raw: string): { ok: true; groups: FinishGroup[] } | { ok: false; problems: string[] } {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n')
  const problems: string[] = []
  const groups: FinishGroup[] = []
  const headings = new Map<string, number>()
  let current: { title: string; line: number; items: string[] } | null = null
  const close = () => {
    if (current === null) return
    if (current.items.length === 0) problems.push(`line ${current.line}: the heading "${current.title}" has no "- " items under it`)
    else groups.push({ title: current.title, items: current.items })
    current = null
  }
  for (const [index, rawLine] of lines.entries()) {
    const number = index + 1
    const line = rawLine.trim()
    if (line === '') {
      close()
      continue
    }
    const isItem = line.startsWith('-')
    if (current === null) {
      if (isItem) {
        problems.push(`line ${number}: "${line}" is an item, but a group starts with a heading line (e.g. "Kitchen"), then "- " items`)
        continue
      }
      const key = line.toLowerCase()
      const first = headings.get(key)
      if (first !== undefined) problems.push(`line ${number}: the heading "${line}" is also on line ${first}; use each heading once`)
      headings.set(key, number)
      current = { title: line.replace(/\s+/g, ' '), line: number, items: [] }
      continue
    }
    if (!isItem) {
      problems.push(`line ${number}: "${line}" should start with "- " (a finish under "${current.title}"), or leave a blank line before a new heading`)
      continue
    }
    const item = line.replace(/^-\s*/, '').replace(/\s+/g, ' ')
    if (item === '') {
      problems.push(`line ${number}: the "- " line is empty`)
      continue
    }
    current.items.push(item)
  }
  close()
  if (problems.length > 0) return { ok: false, problems }
  if (groups.length === 0) return { ok: false, problems: ['no finishes found'] }
  return { ok: true, groups }
}

export function formatFinishes(groups: FinishGroup[]): string {
  return groups
    .map((group) => {
      if (group.title.trim() === '' || group.title.trim().startsWith('-') || group.title.includes('\n')) {
        throw new Error(`Finish heading "${group.title}" cannot be written as a heading line`)
      }
      for (const item of group.items) if (item.trim() === '' || item.includes('\n')) throw new Error(`Finish item "${item}" cannot be written as one line`)
      return [group.title.trim(), ...group.items.map((item) => `- ${item.trim()}`)].join('\n')
    })
    .join('\n\n')
}

/**
 * Parses and checks one field's raw HubSpot value. Empty → `null` (the field is missing: Generate may fill it;
 * the sync never clears website text with it). Problems → the value is refused.
 */
export function parseCopyField(def: CopyFieldDef, raw: string | null): CopyParse | null {
  const normalized = normalizeCopyText(raw)
  if (normalized === '') return null
  const problems: string[] = []
  const warnings: string[] = []
  if (normalized.length > def.maxChars) problems.push(`${def.label} is ${normalized.length} characters (at most ${def.maxChars})`)
  else if (def.warnChars !== undefined && normalized.length > def.warnChars) {
    warnings.push(`${def.label} is ${normalized.length} characters; ${def.warnChars} or fewer shows best in search results.`)
  }
  let value: CopyValue
  switch (def.format) {
    case 'line':
      value = { kind: 'text', text: normalized.replace(/\s+/g, ' ') }
      break
    case 'paragraphs':
      value = { kind: 'text', text: normalized }
      break
    case 'finishes': {
      const parsed = parseFinishes(raw ?? '')
      if (!parsed.ok) {
        problems.push(...parsed.problems.map((problem) => `${def.label} ${problem}`))
        return { ok: false, problems }
      }
      value = { kind: 'finishes', groups: parsed.groups }
      break
    }
  }
  if (def.words && value.kind === 'text') {
    const count = wordCount(value.text)
    if (count < def.words.min || count > def.words.max) problems.push(`${def.label} has ${count} words (${def.words.min} to ${def.words.max} allowed)`)
    else if (def.warnWords && (count < def.warnWords.min || count > def.warnWords.max)) {
      warnings.push(`${def.label} has ${count} words; ${def.warnWords.min} to ${def.warnWords.max} reads best.`)
    }
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, value, warnings }
}

/** The HubSpot text for a value (what Generate writes into an empty field, and what adoption writes). Normalized. */
export function formatCopyValue(def: CopyFieldDef, value: CopyValue): string {
  if (def.format === 'finishes') {
    if (value.kind !== 'finishes') throw new Error(`${def.label} needs finish groups`)
    return normalizeCopyText(formatFinishes(value.groups))
  }
  if (value.kind !== 'text') throw new Error(`${def.label} needs text`)
  return normalizeCopyText(def.format === 'line' ? value.text.replace(/\s+/g, ' ') : value.text)
}

export function sameCopyValue(def: CopyFieldDef, a: CopyValue, b: CopyValue): boolean {
  return formatCopyValue(def, a) === formatCopyValue(def, b)
}

// ---------------------------------------------------------------------------------------------
// Sanity shapes
// ---------------------------------------------------------------------------------------------

/** The copy fields of a Sanity development/listing doc as the pipeline projects them. */
export type SanityCopy = {
  headline: string | null
  architectureNarrative: string | null
  finishPackages: { title: string; items: string[] | null }[] | null
  seoTitle: string | null
  seoDescription: string | null
  description: string | null
}

/** A field's current value in Sanity, or null when it is empty there. */
export function sanityCopyValue(def: CopyFieldDef, doc: SanityCopy): CopyValue | null {
  const text = (value: string | null): CopyValue | null => {
    const normalized = normalizeCopyText(value)
    return normalized === '' ? null : { kind: 'text', text: def.format === 'line' ? normalized.replace(/\s+/g, ' ') : normalized }
  }
  switch (def.sanity.field) {
    case 'headline':
      return text(doc.headline)
    case 'architectureNarrative':
      return text(doc.architectureNarrative)
    case 'description':
      return text(doc.description)
    case 'seo':
      return text(def.sanity.key === 'title' ? doc.seoTitle : doc.seoDescription)
    case 'finishPackages': {
      const groups = (doc.finishPackages ?? [])
        .map((pkg) => ({ title: pkg.title.trim(), items: (pkg.items ?? []).map((item) => item.trim()).filter((item) => item !== '') }))
        .filter((group) => group.title !== '' && group.items.length > 0)
      return groups.length > 0 ? { kind: 'finishes', groups } : null
    }
  }
}

function shortKey(seed: string): string {
  return createHash('sha256').update(seed).digest('hex').slice(0, 12)
}

/** `development.finishPackages` items, with deterministic keys (the same in Generate and in the mirror). */
export function finishPackagesValue(groups: FinishGroup[]): { _key: string; _type: 'finishPackage'; title: string; items: string[] }[] {
  return groups.map((group) => ({ _key: `fp-${shortKey(group.title)}`, _type: 'finishPackage', title: group.title, items: group.items }))
}

export type SanityCopyFieldValue =
  | string
  | { _key: string; _type: 'finishPackage'; title: string; items: string[] }[]
  | { _type: 'seo'; title?: string; description?: string }

/**
 * The Sanity fields to set so a doc shows `values` (only the given fields change; the `seo` object keeps the key
 * that is not given). Empty → nothing for that field: an empty HubSpot field never clears website text.
 */
export function sanityCopyFields(record: CopyRecordKind, values: Partial<Record<CopyFieldKey, CopyValue>>, current: SanityCopy | null): Record<string, SanityCopyFieldValue> {
  const fields: Record<string, SanityCopyFieldValue> = {}
  let seo: { title?: string; description?: string } | null = null
  for (const def of copyFieldsFor(record)) {
    const value = values[def.key]
    if (value === undefined) continue
    const target = def.sanity
    if (target.field === 'seo') {
      seo ??= {
        ...(current?.seoTitle ? { title: current.seoTitle } : {}),
        ...(current?.seoDescription ? { description: current.seoDescription } : {}),
      }
      seo[target.key] = formatCopyValue(def, value)
      continue
    }
    if (target.field === 'finishPackages') {
      if (value.kind !== 'finishes') throw new Error(`${def.label} needs finish groups`)
      fields.finishPackages = finishPackagesValue(value.groups)
      continue
    }
    fields[target.field] = formatCopyValue(def, value)
  }
  if (seo !== null) fields.seo = { _type: 'seo', ...seo }
  return fields
}

// ---------------------------------------------------------------------------------------------
// Revision Notes that ask for new copy (the old "rewrite from scratch" edit mode is retired)
// ---------------------------------------------------------------------------------------------

const FRESH_REWRITE =
  /\bfrom scratch\b|\bstart(?:ing)? over\b|\bstart fresh\b|\bfresh (?:rewrite|start|copy|draft|description)\b|\bcompletely (?:new|rewrite|rewritten|different)\b|\brewrite\b/i

export const CLEAR_THE_FIELD_WARNING =
  'Revision Notes ask for new copy, but Generate AI Draft never replaces filled Website Copy: clear the field to get new AI copy.'

/** Revision Notes that ask for a rewrite get CLEAR_THE_FIELD_WARNING in the notes (nothing is rewritten). */
export function asksForRewrite(revisionNotes: string | null): boolean {
  return revisionNotes !== null && FRESH_REWRITE.test(revisionNotes)
}

// ---------------------------------------------------------------------------------------------
// Generate AI Draft: which fields are kept and which the AI fills
// ---------------------------------------------------------------------------------------------

/** Where a field's text came from. `adopted`: the website text copied to the empty HubSpot field once. */
export type CopySource = 'ai' | 'hubspot' | 'adopted'

/** `pipelineCopy` entry key: one per Sanity document and field. */
export function copyEntryKey(documentId: string, key: CopyFieldKey): string {
  return `${documentId}:${key}`
}

export type CopySlot =
  /** Filled in HubSpot: used as is; never sent to the AI to rewrite. */
  | { def: CopyFieldDef; state: 'kept'; source: 'hubspot'; value: CopyValue; warnings: string[] }
  /** Empty in HubSpot, never tracked, and the website has valid text: that text is kept and copied to HubSpot. */
  | { def: CopyFieldDef; state: 'kept'; source: 'adopted'; value: CopyValue; warnings: string[] }
  /** Empty in HubSpot: the AI writes it. */
  | { def: CopyFieldDef; state: 'missing' }
  /** Empty in HubSpot and nothing to write it from (finishes without finish data): left as it is. */
  | { def: CopyFieldDef; state: 'skipped'; reason: string }

export type SlotPlan = { slots: CopySlot[]; problems: string[] }

/**
 * Plans one record's Website Copy for Generate. Pure.
 * - HubSpot text that parses: kept (`hubspot`). HubSpot text that does not parse: a problem (the run stops with
 *   the field and line named; the agent fixes it in HubSpot).
 * - Empty, no `pipelineCopy` entry, and the current Sanity doc (draft, else published) has valid text: kept
 *   (`adopted`; written to HubSpot once). This is how copy written before the Website Copy fields existed survives.
 * - Otherwise empty: `missing` (the AI fills it), unless `canFill` says there is nothing to write it from.
 */
export function planCopySlots(args: {
  record: CopyRecordKind
  /** "Project 123" / "Unit Listing 456 (2N)": prefixes problems. */
  where: string
  bag: CopyBag
  documentId: string
  current: SanityCopy | null
  trackedEntries: ReadonlySet<string>
  canFill: (key: CopyFieldKey) => string | null
}): SlotPlan {
  const slots: CopySlot[] = []
  const problems: string[] = []
  for (const def of copyFieldsFor(args.record)) {
    const parsed = parseCopyField(def, rawCopyOf(def, args.bag))
    if (parsed !== null) {
      if (parsed.ok) slots.push({ def, state: 'kept', source: 'hubspot', value: parsed.value, warnings: parsed.warnings })
      else problems.push(...parsed.problems.map((problem) => `${args.where}: ${problem}`))
      continue
    }
    if (!args.trackedEntries.has(copyEntryKey(args.documentId, def.key)) && args.current !== null) {
      const website = sanityCopyValue(def, args.current)
      if (website !== null) {
        const check = parseCopyField(def, formatCopyValue(def, website))
        if (check !== null && check.ok) {
          slots.push({ def, state: 'kept', source: 'adopted', value: check.value, warnings: check.warnings })
          continue
        }
      }
    }
    const reason = args.canFill(def.key)
    slots.push(reason === null ? { def, state: 'missing' } : { def, state: 'skipped', reason })
  }
  return { slots, problems }
}

/** One line for the notes: what Generate did with each Website Copy field. */
export function copySlotsLine(slots: readonly CopySlot[], filled: ReadonlySet<CopyFieldKey>): string {
  const labels = (pick: (slot: CopySlot) => boolean) => slots.filter(pick).map((slot) => slot.def.label)
  const parts: string[] = []
  const kept = labels((slot) => slot.state === 'kept' && slot.source === 'hubspot')
  const adopted = labels((slot) => slot.state === 'kept' && slot.source === 'adopted')
  const ai = labels((slot) => slot.state === 'missing' && filled.has(slot.def.key))
  const skipped = labels((slot) => slot.state === 'skipped')
  if (kept.length > 0) parts.push(`kept ${kept.join(', ')}`)
  if (ai.length > 0) parts.push(`AI wrote the empty ${ai.join(', ')}`)
  if (adopted.length > 0) parts.push(`copied the website text into the empty ${adopted.join(', ')}`)
  if (skipped.length > 0) parts.push(`left ${skipped.join(', ')} empty`)
  return `Website Copy: ${parts.join('; ')}.`
}
