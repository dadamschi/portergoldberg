/**
 * HubSpot write-back for the listing sync: batch update of Projects (0-970) and Listings (0-420).
 * `lib/hubspot/` stays read-only; this is the only module that writes to HubSpot for the pipeline.
 *
 * - print mode: logs the exact request (method, path, JSON body) and sends nothing.
 * - write mode: sends, but only for record ids in the allowlist (approved test records, or `all` at rollout).
 * A 207 multi-status (some inputs failed) throws with the failed ids.
 */

import { copyPropertyLimits } from '../ai/copy-fields'
import { MAX_NOTES_CHARS } from '../ai/notes'
import { isWebsiteStatus } from '../hubspot/listing-properties'
import { DEVELOPMENT_OBJECT, LISTING_OBJECT } from '../hubspot/object-types'
import { isCopyProperty, WRITABLE_PROPERTIES, type RecordUpdate, type SyncObjectTypeId } from './payloads'

const HUBSPOT_API_BASE = 'https://api.hubapi.com'
const BATCH_LIMIT = 100
const MAX_RATE_LIMIT_RETRIES = 3

export type HubSpotWriteMode = 'print' | 'write'

export type RecordAllowlist = { kind: 'all' } | { kind: 'ids'; ids: ReadonlySet<string> }

/** `all`, or a comma-separated list of numeric HubSpot record ids. */
export function parseRecordAllowlist(raw: string): RecordAllowlist {
  const value = raw.trim()
  if (value === 'all') return { kind: 'all' }
  const ids = value
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id.length > 0)
  if (ids.length === 0) throw new Error('The HubSpot record allowlist is empty: pass record ids (comma-separated) or "all"')
  for (const id of ids) if (!/^\d+$/.test(id)) throw new Error(`HubSpot record allowlist entry "${id}" is not a numeric record id`)
  return { kind: 'ids', ids: new Set(ids) }
}

export type BatchRequest = { method: 'POST'; path: string; body: { inputs: { id: string; properties: Record<string, string> }[] } }

export interface HubSpotWriter {
  readonly mode: HubSpotWriteMode
  /** Whether this writer may write the record (print mode: every record). */
  allows(id: string): boolean
  /** Sends (or prints) the updates as batch requests, one object type at a time. */
  update(updates: RecordUpdate[], label: string): Promise<void>
  /** Every request built so far, printed or sent (for reports and tests). */
  readonly requests: readonly { label: string; request: BatchRequest }[]
}

function propertiesOf(update: RecordUpdate): Record<string, string> {
  const properties: Record<string, string> = {}
  for (const [key, value] of Object.entries(update.properties)) {
    if (value === undefined) continue
    if (!(WRITABLE_PROPERTIES as readonly string[]).includes(key)) {
      throw new Error(`The listing sync refuses to write HubSpot property "${key}" (record ${update.id})`)
    }
    if (typeof value !== 'string') throw new Error(`HubSpot property ${key} on record ${update.id} must be a string`)
    if (key === 'website_status' && !isWebsiteStatus(value)) throw new Error(`"${value}" is not a website_status option`)
    if (key === 'last_synced_at' && Number.isNaN(Date.parse(value))) throw new Error(`last_synced_at "${value}" is not a date`)
    if (key === 'website_out_of_date' && value !== 'true' && value !== 'false') throw new Error(`website_out_of_date must be "true" or "false", got "${value}"`)
    if (key === 'ai_sync_notes' && value.length > MAX_NOTES_CHARS) throw new Error(`ai_sync_notes for record ${update.id} has ${value.length} characters (limit ${MAX_NOTES_CHARS})`)
    if (isCopyProperty(key)) {
      // Website Copy is only ever written into an empty field (AI fill or adopted website text), never cleared.
      const limit = copyPropertyLimits().get(key)
      if (limit === undefined) throw new Error(`No length limit for Website Copy property ${key}`)
      if (value.trim() === '') throw new Error(`The listing sync never clears Website Copy (${key} on record ${update.id})`)
      if (value.length > limit) throw new Error(`${key} for record ${update.id} has ${value.length} characters (limit ${limit})`)
    }
    properties[key] = value
  }
  if (Object.keys(properties).length === 0) throw new Error(`Update for HubSpot record ${update.id} has no properties`)
  return properties
}

/** Pure: groups updates per object type into batch requests (≤ 100 inputs each). Duplicate ids throw. */
export function buildBatchRequests(updates: RecordUpdate[]): BatchRequest[] {
  const byType = new Map<SyncObjectTypeId, { id: string; properties: Record<string, string> }[]>()
  for (const update of updates) {
    if (update.objectTypeId !== DEVELOPMENT_OBJECT.objectTypeId && update.objectTypeId !== LISTING_OBJECT.objectTypeId) {
      throw new Error(`The listing sync only writes Projects and Listings, not ${String(update.objectTypeId)}`)
    }
    if (!/^\d+$/.test(update.id)) throw new Error(`HubSpot record id must be numeric, got "${update.id}"`)
    const inputs = byType.get(update.objectTypeId) ?? []
    if (inputs.some((input) => input.id === update.id)) throw new Error(`HubSpot record ${update.id} appears twice in one write`)
    inputs.push({ id: update.id, properties: propertiesOf(update) })
    byType.set(update.objectTypeId, inputs)
  }
  const requests: BatchRequest[] = []
  for (const [objectTypeId, inputs] of byType) {
    for (let start = 0; start < inputs.length; start += BATCH_LIMIT) {
      requests.push({ method: 'POST', path: `/crm/v3/objects/${objectTypeId}/batch/update`, body: { inputs: inputs.slice(start, start + BATCH_LIMIT) } })
    }
  }
  return requests
}

function asObject(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

/**
 * Pure: checks a batch/update response. 200 must echo every requested id; 207 lists per-input errors
 * (`errors[].context.ids`) and throws with the failed ids; anything else throws.
 */
export function checkBatchResponse(status: number, body: unknown, requestedIds: string[], path: string): void {
  const json = asObject(body)
  if (status === 207) {
    const errors = Array.isArray(json?.errors) ? json.errors : []
    const failed = new Set<string>()
    const messages: string[] = []
    for (const raw of errors) {
      const error = asObject(raw)
      const ids = asObject(error?.context)?.ids
      if (Array.isArray(ids)) for (const id of ids) if (typeof id === 'string') failed.add(id)
      if (typeof error?.message === 'string') messages.push(error.message)
    }
    const failedIds = failed.size > 0 ? [...failed] : requestedIds
    throw new Error(`HubSpot POST ${path} partly failed (207) for record(s) ${failedIds.join(', ')}: ${messages.join(' | ') || 'no error message'}`)
  }
  if (status < 200 || status >= 300) {
    const message = typeof json?.message === 'string' ? json.message : JSON.stringify(body).slice(0, 300)
    const scopeHint = status === 403 ? ' The private app needs crm.objects.listings.write and crm.objects.projects.write.' : ''
    throw new Error(`HubSpot POST ${path} failed with ${status}: ${message}.${scopeHint}`)
  }
  const results = Array.isArray(json?.results) ? json.results : null
  if (!results) throw new Error(`HubSpot POST ${path} answered ${status} without results`)
  const returned = new Set(results.map((raw) => asObject(raw)?.id).filter((id): id is string => typeof id === 'string'))
  const missing = requestedIds.filter((id) => !returned.has(id))
  if (missing.length > 0) throw new Error(`HubSpot POST ${path} did not confirm record(s) ${missing.join(', ')}`)
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function send(request: BatchRequest, fetchImpl: typeof fetch): Promise<void> {
  const token = process.env.HUBSPOT_API_KEY
  if (!token) throw new Error('HUBSPOT_API_KEY is not set')
  for (let attempt = 0; ; attempt++) {
    const response = await fetchImpl(`${HUBSPOT_API_BASE}${request.path}`, {
      method: request.method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(request.body),
      cache: 'no-store',
    })
    if (response.status === 429 && attempt < MAX_RATE_LIMIT_RETRIES) {
      const retryAfter = Number(response.headers.get('retry-after'))
      await response.text()
      await sleep((Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 10) * 1000)
      continue
    }
    const text = await response.text()
    let body: unknown = text
    try {
      body = text ? JSON.parse(text) : null
    } catch {
      // Not JSON: checkBatchResponse reports the raw text.
    }
    checkBatchResponse(response.status, body, request.body.inputs.map((input) => input.id), request.path)
    return
  }
}

export function createHubSpotWriter(options: {
  mode: HubSpotWriteMode
  /** Required in write mode. */
  allow: RecordAllowlist | null
  log: (line: string) => void
  fetchImpl?: typeof fetch
}): HubSpotWriter {
  if (options.mode === 'write' && options.allow === null) {
    throw new Error('HubSpot write mode needs an explicit record allowlist (approved record ids, or "all")')
  }
  const requests: { label: string; request: BatchRequest }[] = []
  const allow = options.allow
  const allows = (id: string): boolean => {
    if (options.mode === 'print') return true
    if (allow === null) return false
    return allow.kind === 'all' || allow.ids.has(id)
  }
  return {
    mode: options.mode,
    allows,
    requests,
    async update(updates, label) {
      if (updates.length === 0) return
      const blocked = updates.filter((update) => !allows(update.id)).map((update) => update.id)
      if (blocked.length > 0) {
        throw new Error(`HubSpot write refused for record(s) ${blocked.join(', ')}: not in the approved allowlist`)
      }
      const batch = buildBatchRequests(updates)
      for (const request of batch) {
        requests.push({ label, request })
        if (options.mode === 'print') {
          options.log(`HubSpot PRINT (${label}) ${request.method} ${request.path}\n${JSON.stringify(request.body, null, 2)}`)
          continue
        }
        await send(request, options.fetchImpl ?? fetch)
        options.log(`HubSpot WRITE (${label}) ${request.method} ${request.path}: ${request.body.inputs.map((input) => input.id).join(', ')}`)
      }
    },
  }
}
