/**
 * Pure builders for the HubSpot properties the sync writes back, and for the `ai_sync_notes` texts it owns
 * (Sync Error, publish, unit taken down, the "Website out of date" block). The HubSpot writer validates these
 * again before sending.
 */

import { HUBSPOT_CLIENT_ID } from '../constants'
import type { FingerprintChange } from '../ai/fingerprint'
import { DEVELOPMENT_OBJECT, LISTING_OBJECT } from '../hubspot/object-types'
import type { WebsiteStatus } from '../hubspot/listing-properties'
import { MAX_NOTES_CHARS } from '../ai/notes'

export type SyncObjectTypeId = typeof DEVELOPMENT_OBJECT.objectTypeId | typeof LISTING_OBJECT.objectTypeId

/** The only HubSpot properties the sync writes. */
export const WRITABLE_PROPERTIES = [
  'website_status',
  'sanity_id',
  'website_preview_url',
  'live_website_url',
  'ai_sync_notes',
  'last_synced_at',
  'website_out_of_date',
] as const

export type WritableProperty = (typeof WRITABLE_PROPERTIES)[number]

export type SyncProperties = {
  website_status?: WebsiteStatus
  sanity_id?: string
  website_preview_url?: string
  /** '' clears it. */
  live_website_url?: string
  ai_sync_notes?: string
  /** ISO 8601. */
  last_synced_at?: string
  /** HubSpot checkbox (`bool`): the driver's "Website Out of Date". Set on the driver only. */
  website_out_of_date?: 'true' | 'false'
}

export type RecordUpdate = { objectTypeId: SyncObjectTypeId; id: string; properties: SyncProperties }

/**
 * Base URL for `website_preview_url` and `live_website_url`, from explicit config (`PIPELINE_SITE_URL`):
 * https://www.portergoldberg.com in production; a preview deployment or http://localhost:3000 for staging runs,
 * where production links would 404. No default.
 */
export function parseSiteUrl(raw: string | undefined): string {
  const value = raw?.trim()
  if (!value) throw new Error('PIPELINE_SITE_URL is not set: the sync needs the site base URL for preview and live links')
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error(`PIPELINE_SITE_URL "${value}" is not a URL`)
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error(`PIPELINE_SITE_URL must be http(s), got ${url.protocol}`)
  if (url.pathname !== '/' || url.search || url.hash) throw new Error(`PIPELINE_SITE_URL must be a bare origin (no path), got "${value}"`)
  return url.origin
}

export function previewUrl(siteUrl: string, documentId: string): string {
  return `${siteUrl}/client/preview/${documentId}`
}

export function liveUrl(siteUrl: string, path: string): string {
  if (!path.startsWith('/')) throw new Error(`Page path must start with "/": ${path}`)
  return `${siteUrl}${path}`
}

export function hubspotRecordUrl(objectTypeId: string, id: string): string {
  return `https://app.hubspot.com/contacts/${HUBSPOT_CLIENT_ID}/record/${objectTypeId}/${id}`
}

export function objectTypeIdForRole(role: 'development' | 'unit' | 'standalone'): SyncObjectTypeId {
  return role === 'development' ? DEVELOPMENT_OBJECT.objectTypeId : LISTING_OBJECT.objectTypeId
}

// ---------------------------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------------------------

/** First line of every Sync Error note; a later success replaces a note that starts with it. */
export const SYNC_ERROR_HEADING = 'SYNC ERROR'

function stamp(at: Date): string {
  return `${at.toISOString().replace('T', ' ').slice(0, 16)} UTC`
}

function capNotes(text: string): string {
  if (text.length <= MAX_NOTES_CHARS) return text
  const marker = '\n… (truncated; full details in the sync log)'
  return text.slice(0, MAX_NOTES_CHARS - marker.length) + marker
}

export type SyncErrorNoteInput = {
  at: Date
  runId: string
  transition: string
  step: string
  message: string
  problems: string[]
}

export function renderSyncErrorNotes(input: SyncErrorNoteInput): string {
  const lines = [
    `${SYNC_ERROR_HEADING} ${stamp(input.at)} · run ${input.runId}`,
    `Step: ${input.transition} / ${input.step}`,
  ]
  if (input.problems.length > 0) {
    lines.push('Fix these, then set Website Status again:', ...input.problems.map((problem) => `  - ${problem}`))
  } else {
    lines.push(`Error: ${input.message}`)
  }
  lines.push('', 'Nothing else on this record changed. The run id is also in the website logs.')
  return capNotes(lines.join('\n'))
}

export function isSyncErrorNote(notes: string | null): boolean {
  return notes !== null && notes.startsWith(SYNC_ERROR_HEADING)
}

export function renderPublishedNote(at: Date, runId: string, url: string): string {
  return `Published ${stamp(at)} · run ${runId}\nLive page: ${url}`
}

export function renderRemovedNote(at: Date, runId: string, reason: string): string {
  return (
    `Taken off the website ${stamp(at)} · run ${runId}: ${reason}.\n` +
    'The draft is kept. To show it again, fix the status and set the Development to Publish to Website.'
  )
}

// ---------------------------------------------------------------------------------------------
// "Website out of date" block: on top of the driver's ai_sync_notes, the rest of the notes kept below
// ---------------------------------------------------------------------------------------------

/** First words of the block. Every block line is a single line, so the block ends at the first blank line. */
export const OUT_OF_DATE_HEADING = 'Website out of date'
const OUT_OF_DATE_PREFIX = `${OUT_OF_DATE_HEADING} (checked `
/** The block stays short, so the notes below it keep most of the 4,000 characters. */
export const MAX_OUT_OF_DATE_BLOCK_CHARS = 1500
const MAX_VALUE_CHARS = 60
const MAX_REDO_LINE_CHARS = 400
export const NO_AI_REWRITE_LINE = 'No AI rewrite is needed: Generate AI Draft only updates the page facts.'
const REST_CUT_MARKER = '\n… (cut to fit; Generate AI Draft rewrites these notes)'

function oneLine(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

function formatValue(value: string | null): string {
  if (value === null) return '(empty)'
  const flat = oneLine(value, MAX_VALUE_CHARS)
  return flat === '' ? '(empty)' : flat
}

function redoLine(labels: string[]): string {
  if (labels.length === 0) return NO_AI_REWRITE_LINE
  const prefix = 'Generate AI Draft will redo: '
  const shown: string[] = []
  for (const label of labels) {
    const next = [...shown, oneLine(label, MAX_VALUE_CHARS)]
    const left = labels.length - next.length
    const line = `${prefix}${next.join(', ')}${left > 0 ? ` and ${left} more` : ''}.`
    if (line.length > MAX_REDO_LINE_CHARS && shown.length > 0) return `${prefix}${shown.join(', ')} and ${labels.length - shown.length} more.`
    shown.push(next[next.length - 1])
  }
  return `${prefix}${shown.join(', ')}.`
}

/**
 * The block, e.g.
 *   Website out of date (checked 2026-12-13 21:40 UTC):
 *   - Bedrooms (#2): 2 → 3
 *   Generate AI Draft will redo: Unit #2 description.
 * Values are flattened to one line and shortened (empty shows as "(empty)"). Past
 * MAX_OUT_OF_DATE_BLOCK_CHARS the list ends with "- … and N more changes".
 */
export function renderOutOfDateBlock(change: FingerprintChange, at: Date): string {
  if (change.changed.length === 0) throw new Error('renderOutOfDateBlock needs at least one change')
  const heading = `${OUT_OF_DATE_PREFIX}${stamp(at)}):`
  const last = redoLine(change.aiRedo)
  const lines: string[] = []
  let used = heading.length + 1 + last.length
  for (const [index, entry] of change.changed.entries()) {
    const line = `- ${oneLine(entry.label, MAX_VALUE_CHARS)}: ${formatValue(entry.before)} → ${formatValue(entry.after)}`
    const left = change.changed.length - index
    const more = `- … and ${left} more change${left === 1 ? '' : 's'}`
    const reserve = left > 1 ? more.length + 1 : 0
    if (used + line.length + 1 + reserve > MAX_OUT_OF_DATE_BLOCK_CHARS) {
      lines.push(more)
      break
    }
    lines.push(line)
    used += line.length + 1
  }
  return [heading, ...lines, last].join('\n')
}

/** Splits the driver's notes into the out-of-date block (null when there is none) and the rest. */
export function splitOutOfDateBlock(notes: string | null): { block: string | null; rest: string } {
  const text = notes ?? ''
  if (!text.startsWith(OUT_OF_DATE_PREFIX)) return { block: null, rest: text }
  const end = text.indexOf('\n\n')
  return end < 0 ? { block: text, rest: '' } : { block: text.slice(0, end), rest: text.slice(end + 2) }
}

/** The block without its "checked <time>" heading: equal bodies mean there is nothing new to tell the agent. */
export function outOfDateBlockBody(block: string): string {
  const newline = block.indexOf('\n')
  return newline < 0 ? '' : block.slice(newline + 1)
}

/** Block on top, then the rest of the notes; the rest is cut (with a marker) only when both pass 4,000 characters. */
export function withOutOfDateBlock(block: string | null, rest: string): string {
  if (block === null) return rest
  if (block.length > MAX_NOTES_CHARS) throw new Error(`The out-of-date block has ${block.length} characters`)
  if (rest === '') return block
  const room = MAX_NOTES_CHARS - block.length - 2
  if (rest.length <= room) return `${block}\n\n${rest}`
  if (room <= REST_CUT_MARKER.length) return block
  return `${block}\n\n${rest.slice(0, room - REST_CUT_MARKER.length)}${REST_CUT_MARKER}`
}

/**
 * What the check wants on the driver: the flag and a block; no flag and no block; or no change (`keep`: a flag
 * carried over from before an adopted baseline stays until Generate AI Draft).
 */
export type OutOfDateDesired = { kind: 'flag'; block: string } | { kind: 'clear' } | { kind: 'keep' }

/**
 * The driver properties to write, or null when HubSpot already shows the desired state: every HubSpot write bumps
 * hs_lastmodifieddate, so a repeat check must write nothing. A block on the record with the same body is kept as
 * it is (its "checked" time is not refreshed). `baseNotes`: the notes another write of this run puts on the
 * driver (a take-down note); the block then goes on top of those instead of the current notes.
 */
export function planOutOfDateWrite(
  current: { flag: boolean | null; notes: string | null },
  desired: OutOfDateDesired,
  baseNotes?: string
): SyncProperties | null {
  const currentBlock = splitOutOfDateBlock(current.notes).block
  const base = splitOutOfDateBlock(baseNotes ?? current.notes)
  let block: string | null
  let flag: boolean | null
  switch (desired.kind) {
    case 'flag':
      flag = true
      block = currentBlock !== null && outOfDateBlockBody(currentBlock) === outOfDateBlockBody(desired.block) ? currentBlock : desired.block
      break
    case 'clear':
      flag = false
      block = null
      break
    case 'keep':
      flag = null
      block = currentBlock
      break
  }
  const properties: SyncProperties = {}
  if (flag !== null && (current.flag === true) !== flag) properties.website_out_of_date = flag ? 'true' : 'false'
  const notes = withOutOfDateBlock(block, base.rest)
  if (notes !== (baseNotes ?? current.notes ?? '')) properties.ai_sync_notes = notes
  return Object.keys(properties).length > 0 ? properties : null
}

// ---------------------------------------------------------------------------------------------
// Write-back payloads per transition
// ---------------------------------------------------------------------------------------------

export type DraftedRecord = { hubspotId: string; objectTypeId: SyncObjectTypeId; documentId: string }

/**
 * Generate AI Draft, data fields: the status flip comes last, separately. The new notes replace the old ones (so
 * an out-of-date block goes), and the driver's Website Out of Date is unchecked: the drafts match HubSpot again.
 */
export function generateFieldUpdates(
  siteUrl: string,
  records: DraftedRecord[],
  notesByRecord: Record<string, string>,
  now: Date,
  driver: { objectTypeId: SyncObjectTypeId; hubspotId: string }
): RecordUpdate[] {
  const isDriver = (record: DraftedRecord) => record.objectTypeId === driver.objectTypeId && record.hubspotId === driver.hubspotId
  if (!records.some(isDriver)) throw new Error(`The drafted records do not include the driver ${driver.objectTypeId}/${driver.hubspotId}`)
  return records.map((record) => {
    const notes = notesByRecord[record.hubspotId]
    if (notes === undefined) throw new Error(`No ai_sync_notes for HubSpot record ${record.hubspotId}`)
    return {
      objectTypeId: record.objectTypeId,
      id: record.hubspotId,
      properties: {
        sanity_id: record.documentId,
        website_preview_url: previewUrl(siteUrl, record.documentId),
        ai_sync_notes: notes,
        last_synced_at: now.toISOString(),
        ...(isDriver(record) ? { website_out_of_date: 'false' as const } : {}),
      },
    }
  })
}

export function statusUpdates(records: { objectTypeId: SyncObjectTypeId; hubspotId: string }[], status: WebsiteStatus): RecordUpdate[] {
  return records.map((record) => ({ objectTypeId: record.objectTypeId, id: record.hubspotId, properties: { website_status: status } }))
}

export type LiveRecord = { objectTypeId: SyncObjectTypeId; hubspotId: string; path: string }
export type RemovedRecord = { objectTypeId: SyncObjectTypeId; hubspotId: string; reason: string; internalOnly: boolean }

/**
 * Publish, data fields: live links and sync time; units taken down get their link cleared and a note.
 * A driver note that still shows an old Sync Error is replaced by a short publish note. An out-of-date block
 * above it stays: publishing makes the drafts live as they are, and only Generate AI Draft clears the flag.
 */
export function publishFieldUpdates(input: {
  siteUrl: string
  live: LiveRecord[]
  removed: RemovedRecord[]
  now: Date
  runId: string
  driver: { hubspotId: string; currentNotes: string | null }
}): RecordUpdate[] {
  const updates: RecordUpdate[] = input.live.map((record) => {
    const url = liveUrl(input.siteUrl, record.path)
    const properties: SyncProperties = { live_website_url: url, last_synced_at: input.now.toISOString() }
    if (record.hubspotId === input.driver.hubspotId) {
      const { block, rest } = splitOutOfDateBlock(input.driver.currentNotes)
      if (isSyncErrorNote(rest)) properties.ai_sync_notes = withOutOfDateBlock(block, renderPublishedNote(input.now, input.runId, url))
    }
    return { objectTypeId: record.objectTypeId, id: record.hubspotId, properties }
  })
  for (const record of input.removed) {
    updates.push({
      objectTypeId: record.objectTypeId,
      id: record.hubspotId,
      properties: {
        live_website_url: '',
        ai_sync_notes: renderRemovedNote(input.now, input.runId, record.reason),
        last_synced_at: input.now.toISOString(),
      },
    })
  }
  return updates
}

/** Units taken down keep Internal Only (the agent's exclusion); others go back to Draft Ready (the draft is kept). */
export function removedStatusUpdates(removed: RemovedRecord[]): RecordUpdate[] {
  return statusUpdates(removed.filter((record) => !record.internalOnly), 'draft_ready')
}

export function unpublishFieldUpdates(records: { objectTypeId: SyncObjectTypeId; hubspotId: string }[], now: Date): RecordUpdate[] {
  return records.map((record) => ({
    objectTypeId: record.objectTypeId,
    id: record.hubspotId,
    properties: { live_website_url: '', last_synced_at: now.toISOString() },
  }))
}

export function syncErrorUpdate(objectTypeId: SyncObjectTypeId, hubspotId: string, notes: string): RecordUpdate {
  return { objectTypeId, id: hubspotId, properties: { ai_sync_notes: notes, website_status: 'sync_error' } }
}
