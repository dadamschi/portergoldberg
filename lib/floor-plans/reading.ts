/**
 * Floor plan process, client-safe and model-agnostic: which images a unit sends, validating a reading,
 * and previewing / applying it to the unit. The model call is in ./reader.ts. Read ./AGENTS.md first.
 */

import { newKey, type EditorImage, type UnitRow } from '@/lib/listing-editor'

export type FloorPlanRoom = { room: string; size: string }

export type FloorPlanReading = {
  /** e.g. "Duplex Residence"; '' when the plan does not say */
  residenceType: string
  /** e.g. "3" */
  beds: string
  /** e.g. "3.5" */
  baths: string
  /** e.g. "two levels"; '' for a single level */
  levels: string
  /** e.g. "3 bed · 3.5 bath · two levels" */
  summary: string
  /** e.g. "2,450"; '' when not printed on the plan */
  interiorSqft: string
  /** In plan order, sizes like "16′ × 20′" */
  rooms: FloorPlanRoom[]
  /** Anything the model was unsure about; '' when none */
  notes: string
}

export type FloorPlanReadResult = { reading: FloorPlanReading; warnings: string[] }

export const MAX_FLOOR_PLAN_IMAGES = 6

/** One image sent to the reader, with the label the model sees ("Lower level"). */
export type FloorPlanInput = { assetId: string; label: string }

/** The unit's plans in reading order: the main floor plan (labelled by the unit's level), then the extra plans. */
export function floorPlanInputs(unit: UnitRow): FloorPlanInput[] {
  const plans: FloorPlanInput[] = []
  if (unit.floorPlan) plans.push({ assetId: unit.floorPlan.assetId, label: unit.level.trim() || 'Main floor plan' })
  unit.floorPlans.forEach((p, i) => plans.push({ assetId: p.assetId, label: p.label.trim() || `Floor plan ${i + 2}` }))
  return plans
}

/** Identifies the unit's plan images; when it changes, any reading of the old images is stale. */
export function floorPlanSetKey(unit: UnitRow): string {
  return [unit.floorPlan?.assetId ?? '', ...unit.floorPlans.map((p) => p.assetId)].join('|')
}

/**
 * Adds an uploaded plan image to a unit: it becomes the main floor plan when the unit has none,
 * otherwise an extra plan with `label` (e.g. "Upper level").
 */
export function attachFloorPlan(unit: UnitRow, image: EditorImage, label: string): UnitRow {
  if (!unit.floorPlan) return { ...unit, floorPlan: image }
  return { ...unit, floorPlans: [...unit.floorPlans, { ...image, label: label.trim() }] }
}

type UnknownRecord = Record<string, unknown>
function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function str(r: UnknownRecord, key: string, max: number, opts: { required?: boolean } = {}): string {
  const value = r[key]
  let s: string
  if (typeof value === 'string') s = value.trim()
  else if (typeof value === 'number' && Number.isFinite(value)) s = String(value)
  else throw new Error(`"${key}" must be a string`)
  if (s.length > max) throw new Error(`"${key}" is longer than ${max} characters`)
  if (opts.required && s === '') throw new Error(`"${key}" is empty`)
  return s
}

const FT_IN = String.raw`\d+′(?:\d+(?:\.\d+)?″)?`
const SITE_SIZE = new RegExp(`^${FT_IN} × ${FT_IN}$`)

/**
 * Puts a size into the site's format: prime ′, double prime ″ and a spaced ×
 * ("16' x 20'" -> "16′ × 20′", "11'-4\" x 12'" -> "11′4″ × 12′"). Does not guess at anything else.
 */
export function normalizeRoomSize(size: string): string {
  return size
    .trim()
    .replace(/''|[”“″"]/g, '″')
    .replace(/[’‘'′]/g, '′')
    .replace(/′\s*-?\s*(?=\d)/g, '′')
    .replace(/\s*(?:[xX×]|by)\s*/g, ' × ')
}

/**
 * Room names in sentence case ("Living / Dining Room" -> "Living / dining room"); the model often returns
 * title case. Words with digits or all capitals ("1N", "HVAC") are kept as written.
 */
export function sentenceCaseRoom(name: string): string {
  return name
    .split(/(\s+)/)
    .map((word, i) => {
      if (/\d/.test(word) || (word.length > 1 && word === word.toUpperCase() && /[A-Z]/.test(word))) return word
      return i === 0 ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : word.toLowerCase()
    })
    .join('')
}

export function isSiteRoomSize(size: string): boolean {
  return SITE_SIZE.test(size)
}

/**
 * Strictly validates a reading (from the model, or the route's JSON response).
 * Throws on any structural problem; sizes not in the site's format are returned as warnings.
 */
export function parseFloorPlanReading(raw: unknown): FloorPlanReadResult {
  if (!isRecord(raw)) throw new Error('The reading is not an object')
  const allowed = ['residenceType', 'beds', 'baths', 'levels', 'summary', 'interiorSqft', 'rooms', 'notes']
  const extra = Object.keys(raw).filter((k) => !allowed.includes(k))
  if (extra.length > 0) throw new Error(`The reading has unexpected keys: ${extra.join(', ')}`)

  // Plans often don't show a bath count (or even beds), so these may be empty; when present they must be numbers.
  const beds = str(raw, 'beds', 10)
  if (beds !== '' && !/^\d+(\.\d+)?$/.test(beds)) throw new Error(`"beds" must be a number, got "${beds}"`)
  const baths = str(raw, 'baths', 10)
  if (baths !== '' && !/^\d+(\.\d+)?$/.test(baths)) throw new Error(`"baths" must be a number, got "${baths}"`)
  const levels = str(raw, 'levels', 100)
  const interiorSqft = str(raw, 'interiorSqft', 20)
  if (interiorSqft !== '' && !/^\d{1,3}(,\d{3})*$|^\d+$/.test(interiorSqft)) {
    throw new Error(`"interiorSqft" must be a number like 2,450, got "${interiorSqft}"`)
  }

  if (!Array.isArray(raw.rooms)) throw new Error('"rooms" must be a list')
  if (raw.rooms.length === 0) throw new Error('"rooms" is empty')
  if (raw.rooms.length > 60) throw new Error('"rooms" has more than 60 rows')
  const warnings: string[] = []
  const rooms = raw.rooms.map((item, i) => {
    if (!isRecord(item)) throw new Error(`rooms[${i}] is not an object`)
    const extraRoomKeys = Object.keys(item).filter((k) => k !== 'room' && k !== 'size')
    if (extraRoomKeys.length > 0) throw new Error(`rooms[${i}] has unexpected keys: ${extraRoomKeys.join(', ')}`)
    const room = sentenceCaseRoom(str(item, 'room', 200, { required: true }))
    const size = normalizeRoomSize(str(item, 'size', 100, { required: true }))
    if (!isSiteRoomSize(size)) warnings.push(`${room}: size "${size}" is not in the usual 16′ × 20′ form, check it before saving.`)
    return { room, size }
  })

  return {
    reading: {
      residenceType: str(raw, 'residenceType', 200),
      beds,
      baths,
      levels,
      // Built here rather than trusted from the model, so an empty value can't leave "· bath ·" behind.
      summary: [beds && `${beds} bed`, baths && `${baths} bath`, levels].filter(Boolean).join(' · '),
      interiorSqft,
      rooms,
      notes: str(raw, 'notes', 1000),
    },
    warnings,
  }
}

type ReadingUnitField = 'residenceType' | 'summary' | 'beds' | 'baths' | 'interiorSqft'
const UNIT_FIELDS: { key: ReadingUnitField; label: string }[] = [
  { key: 'residenceType', label: 'Residence type' },
  { key: 'summary', label: 'Summary' },
  { key: 'beds', label: 'Bedrooms' },
  { key: 'baths', label: 'Bathrooms' },
  { key: 'interiorSqft', label: 'Interior sq ft' },
]

export type FloorPlanOverwrite = { label: string; before: string; after: string }

/** Existing non-empty unit values that applying the reading would replace with something different. */
export function floorPlanOverwrites(unit: UnitRow, reading: FloorPlanReading): FloorPlanOverwrite[] {
  const out: FloorPlanOverwrite[] = []
  for (const { key, label } of UNIT_FIELDS) {
    const before = unit[key].trim()
    const after = reading[key]
    if (after !== '' && before !== '' && before !== after) out.push({ label, before, after })
  }
  if (unit.dimensions.length > 0) {
    out.push({
      label: 'Room dimensions',
      before: `${unit.dimensions.length} row${unit.dimensions.length === 1 ? '' : 's'}`,
      after: `${reading.rooms.length} row${reading.rooms.length === 1 ? '' : 's'}`,
    })
  }
  return out
}

/** Replaces the unit's rooms and fills the fields the reading has. Empty reading values leave the unit's value. */
export function applyFloorPlanReading(unit: UnitRow, reading: FloorPlanReading): UnitRow {
  const next: UnitRow = { ...unit, dimensions: reading.rooms.map((r) => ({ _key: newKey(), room: r.room, size: r.size })) }
  for (const { key } of UNIT_FIELDS) {
    if (reading[key] !== '') next[key] = reading[key]
  }
  return next
}
