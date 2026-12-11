/**
 * Source material intake (client-safe): the agent pastes text and adds PDFs / images (MLS sheets,
 * brochures, spec sheets, flyers, screenshots); a model drafts listing fields from them as a
 * listing patch (lib/listing-patch.ts) for the agent to review, Apply and Save.
 *
 * The files are sent once, inside the request, and never stored: listing material can be private
 * and Sanity asset URLs are public. Only a floor plan image the agent chooses to add to a unit is
 * uploaded (as any floor plan is). The model call is in lib/source-material-reader.ts.
 */

import type { ListingFormValues } from '@/lib/listing-editor'
import { parseListingUpdates, unitKeysOf, type ListingPatch } from '@/lib/listing-patch'

/** Vercel rejects request bodies over 4.5 MB; keep room for the form fields and multipart framing. */
export const SOURCE_MAX_BODY_BYTES = Math.floor(4.4 * 1024 * 1024)
export const SOURCE_MAX_FILES = 10
export const SOURCE_MAX_TEXT_CHARS = 50_000
/** The browser re-encodes every image to a JPEG this wide/tall at most before sending. */
export const SOURCE_IMAGE_MAX_EDGE = 2000

export type SourceMediaType = 'application/pdf' | 'image/jpeg'

export const SOURCE_FILE_KINDS = ['listing_document', 'floor_plan', 'photo', 'other'] as const
export type SourceFileKind = (typeof SOURCE_FILE_KINDS)[number]

/** What the model says one attached file is. `file` is its 1-based position in the request. */
export type SourceFileReading = {
  file: number
  kind: SourceFileKind
  /** For floor plans: the unit the plan is for, as printed ("1N"); '' when not shown */
  unitName: string
  /** For floor plans: the level or drawing ("Lower level"); '' when not shown */
  label: string
  /** For PDFs: pages that hold floor plan drawings ("5-6"); '' when none */
  floorPlanPages: string
  note: string
}

/** The route's validated reading. `updates` holds only allowlisted, valid entries (raw JSON). */
export type SourceReading = {
  updates: Record<string, unknown>
  missingPriorityFields: string[]
  files: SourceFileReading[]
  /** Where each suggestion came from, by field key */
  sources: Record<string, string>
  notes: string
  /** Suggestions the server left out, for the agent to see */
  problems: string[]
}

type UnknownRecord = Record<string, unknown>
function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function strings(value: unknown, path: string): string[] {
  if (!Array.isArray(value) || !value.every((x) => typeof x === 'string')) throw new Error(`${path} must be a list of strings`)
  return value
}

function str(value: unknown, path: string): string {
  if (typeof value !== 'string') throw new Error(`${path} must be a string`)
  return value
}

function isSourceFileKind(value: unknown): value is SourceFileKind {
  return (SOURCE_FILE_KINDS as readonly unknown[]).includes(value)
}

/** Validates the route's JSON `reading` (structure only; the updates are validated by sourcePatch). */
export function parseSourceReading(raw: unknown): SourceReading {
  if (!isRecord(raw)) throw new Error('The reading is not an object')
  if (!isRecord(raw.updates)) throw new Error('The reading has no updates object')
  if (!Array.isArray(raw.files)) throw new Error('The reading has no files list')
  if (!isRecord(raw.sources)) throw new Error('The reading has no sources')
  const files = raw.files.map((f, i): SourceFileReading => {
    if (!isRecord(f)) throw new Error(`files[${i}] is not an object`)
    if (typeof f.file !== 'number' || !Number.isInteger(f.file) || f.file < 1) throw new Error(`files[${i}].file must be a file number`)
    if (!isSourceFileKind(f.kind)) throw new Error(`files[${i}].kind is not a known kind`)
    return {
      file: f.file,
      kind: f.kind,
      unitName: str(f.unitName, `files[${i}].unitName`),
      label: str(f.label, `files[${i}].label`),
      floorPlanPages: str(f.floorPlanPages, `files[${i}].floorPlanPages`),
      note: str(f.note, `files[${i}].note`),
    }
  })
  const sources: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw.sources)) sources[key] = str(value, `sources.${key}`)
  return {
    updates: raw.updates,
    missingPriorityFields: strings(raw.missingPriorityFields, 'missingPriorityFields'),
    files,
    sources,
    notes: str(raw.notes, 'notes'),
    problems: strings(raw.problems, 'problems'),
  }
}

/** The reading as a patch against the form as it is now (units may have changed since the request). */
export function sourcePatch(reading: SourceReading, values: ListingFormValues): ListingPatch {
  const problems = [...reading.problems]
  const updates = parseListingUpdates(reading.updates, unitKeysOf(values), problems)
  return { updates, missingPriorityFields: reading.missingPriorityFields, problems }
}

/** "1.2 MB" */
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
