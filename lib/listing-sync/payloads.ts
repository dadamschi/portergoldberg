/**
 * Pure builders for the HubSpot properties the sync writes back, and for the `ai_sync_notes` texts it owns
 * (Sync Error, publish, unit taken down). The HubSpot writer validates these again before sending.
 */

import { HUBSPOT_CLIENT_ID } from '../constants'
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
  lines.push('', 'Nothing else on this record changed. The website team got a Slack alert with this run id.')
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
// Write-back payloads per transition
// ---------------------------------------------------------------------------------------------

export type DraftedRecord = { hubspotId: string; objectTypeId: SyncObjectTypeId; documentId: string }

/** Generate AI Draft, data fields (before Slack): the status flip comes last, separately. */
export function generateFieldUpdates(siteUrl: string, records: DraftedRecord[], notesByRecord: Record<string, string>, now: Date): RecordUpdate[] {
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
 * A driver note that still shows an old Sync Error is replaced by a short publish note.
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
    if (record.hubspotId === input.driver.hubspotId && isSyncErrorNote(input.driver.currentNotes)) {
      properties.ai_sync_notes = renderPublishedNote(input.now, input.runId, url)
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
