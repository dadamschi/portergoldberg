/**
 * Read-only HubSpot HTTP client for the listings pipeline.
 *
 * Only GET requests and two POST reads (CRM search, v4 association batch read) exist here, by design. Write-back to HubSpot
 * (Phase 4) must live in its own module so this one stays safe to call from dry-run tooling.
 */

import type { ScopeHint } from './object-types'
import { expectObject, type JsonObject } from './parse'

export const HUBSPOT_API_BASE = 'https://api.hubapi.com'

const MAX_RATE_LIMIT_RETRIES = 3
const DEFAULT_RETRY_AFTER_SECONDS = 10

export class HubSpotApiError extends Error {
  readonly status: number
  readonly method: 'GET' | 'POST'
  readonly path: string
  readonly category: string | null
  readonly correlationId: string | null

  constructor(args: {
    status: number
    method: 'GET' | 'POST'
    path: string
    category: string | null
    correlationId: string | null
    message: string
  }) {
    super(args.message)
    this.name = 'HubSpotApiError'
    this.status = args.status
    this.method = args.method
    this.path = args.path
    this.category = args.category
    this.correlationId = args.correlationId
  }
}

export type RequestOptions = {
  /** Scopes to name in the error when HubSpot answers 403. */
  scopes?: ScopeHint
}

function getToken(): string {
  const token = process.env.HUBSPOT_API_KEY
  if (!token) {
    throw new Error('HUBSPOT_API_KEY is not set. Add the HubSpot private app token to .env.local.')
  }
  return token
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function buildError(
  response: Response,
  method: 'GET' | 'POST',
  path: string,
  options: RequestOptions
): Promise<HubSpotApiError> {
  const text = await response.text()
  let hubspotMessage = text
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)
  let category: string | null = null
  let correlationId: string | null = null
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      const body = parsed as JsonObject
      if (typeof body.message === 'string') hubspotMessage = body.message
      if (typeof body.category === 'string') category = body.category
      if (typeof body.correlationId === 'string') correlationId = body.correlationId
    }
  } catch {
    // Body is not JSON; the raw text (trimmed) is already in hubspotMessage.
  }

  let message = `HubSpot ${method} ${path} failed with ${response.status}: ${hubspotMessage}`
  if (response.status === 403) {
    const scopes = options.scopes
    const needed = scopes
      ? `The private app token needs these scopes: ${scopes.required.join(', ')}` +
        (scopes.later.length > 0 ? ` (and ${scopes.later.join(', ')} for the later write-back phase).` : '.')
      : 'The private app token is missing a scope for this endpoint.'
    message = `${message} ${needed} Add them in HubSpot > Settings > Integrations > Private Apps.`
  }
  if (response.status === 404) {
    message = `${message} The record or file does not exist (or was deleted/archived) in HubSpot.`
  }
  if (response.status === 401) {
    message = `${message} Check that HUBSPOT_API_KEY is a valid, unexpired private app token.`
  }
  if (correlationId) message = `${message} (correlationId ${correlationId})`

  return new HubSpotApiError({ status: response.status, method, path, category, correlationId, message })
}

async function request(
  method: 'GET' | 'POST',
  path: string,
  body: JsonObject | null,
  options: RequestOptions
): Promise<unknown> {
  if (!path.startsWith('/')) throw new Error(`HubSpot path must start with "/": ${path}`)
  const token = getToken()

  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${HUBSPOT_API_BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    })

    if (response.status === 429 && attempt < MAX_RATE_LIMIT_RETRIES) {
      const retryAfter = Number(response.headers.get('retry-after'))
      const seconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : DEFAULT_RETRY_AFTER_SECONDS
      await response.text()
      await sleep(seconds * 1000)
      continue
    }

    if (!response.ok) throw await buildError(response, method, path, options)

    const text = await response.text()
    try {
      return JSON.parse(text)
    } catch {
      throw new Error(`HubSpot ${method} ${path} returned non-JSON (${response.status}): ${text.slice(0, 200)}`)
    }
  }
}

export async function hubspotGet(path: string, options: RequestOptions = {}): Promise<JsonObject> {
  const json = await request('GET', path, null, options)
  return expectObject(json, `GET ${path}`)
}

export type SearchFilter = {
  propertyName: string
  operator: 'EQ' | 'NEQ' | 'IN' | 'HAS_PROPERTY' | 'NOT_HAS_PROPERTY' | 'GT' | 'GTE' | 'LT' | 'LTE'
  value?: string
  values?: string[]
}

export type SearchBody = {
  filterGroups: { filters: SearchFilter[] }[]
  properties: string[]
  limit: number
  after?: string
  sorts?: { propertyName: string; direction: 'ASCENDING' | 'DESCENDING' }[]
}

/** CRM search is a read that HubSpot exposes as POST (one of the two POSTs this module sends). */
export async function hubspotSearch(
  objectTypeId: string,
  body: SearchBody,
  options: RequestOptions = {}
): Promise<JsonObject> {
  const path = `/crm/v3/objects/${encodeURIComponent(objectTypeId)}/search`
  const json = await request('POST', path, { ...body }, options)
  return expectObject(json, `POST ${path}`)
}

/**
 * v4 association batch read, the other read HubSpot exposes as POST. Answers 207 when some ids have no
 * association (they come back in `errors`); the caller validates both lists.
 */
export async function hubspotAssociationBatchRead(
  fromObjectTypeId: string,
  toObjectTypeId: string,
  ids: readonly string[],
  options: RequestOptions = {}
): Promise<JsonObject> {
  const path = `/crm/v4/associations/${encodeURIComponent(fromObjectTypeId)}/${encodeURIComponent(toObjectTypeId)}/batch/read`
  const json = await request('POST', path, { inputs: ids.map((id) => ({ id })) }, options)
  return expectObject(json, `POST ${path}`)
}
