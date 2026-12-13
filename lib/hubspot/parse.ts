/**
 * Boundary validators for HubSpot API responses. Every response is `unknown` until it passes
 * through these helpers; any shape drift throws with the request context in the message.
 */

export class HubSpotResponseShapeError extends Error {
  constructor(context: string, detail: string) {
    super(`Unexpected HubSpot response shape (${context}): ${detail}`)
    this.name = 'HubSpotResponseShapeError'
  }
}

export type JsonObject = Record<string, unknown>

function describe(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

export function expectObject(value: unknown, context: string): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new HubSpotResponseShapeError(context, `expected an object, got ${describe(value)}`)
  }
  return value as JsonObject
}

export function expectArray(value: unknown, context: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new HubSpotResponseShapeError(context, `expected an array, got ${describe(value)}`)
  }
  return value
}

export function expectString(obj: JsonObject, key: string, context: string): string {
  const value = obj[key]
  if (typeof value !== 'string') {
    throw new HubSpotResponseShapeError(context, `"${key}" should be a string, got ${describe(value)}`)
  }
  return value
}

export function expectNumber(obj: JsonObject, key: string, context: string): number {
  const value = obj[key]
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new HubSpotResponseShapeError(context, `"${key}" should be a number, got ${describe(value)}`)
  }
  return value
}

export function expectBoolean(obj: JsonObject, key: string, context: string): boolean {
  const value = obj[key]
  if (typeof value !== 'boolean') {
    throw new HubSpotResponseShapeError(context, `"${key}" should be a boolean, got ${describe(value)}`)
  }
  return value
}

/** A key that may be absent or null. Present values must be strings. */
export function optionalString(obj: JsonObject, key: string, context: string): string | null {
  const value = obj[key]
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') {
    throw new HubSpotResponseShapeError(context, `"${key}" should be a string or null, got ${describe(value)}`)
  }
  return value
}

/** HubSpot IDs arrive as strings in v3 and as numbers in v4 associations. Normalise to string. */
export function expectId(obj: JsonObject, key: string, context: string): string {
  const value = obj[key]
  if (typeof value === 'string' && /^\d+$/.test(value)) return value
  if (typeof value === 'number' && Number.isInteger(value)) return String(value)
  throw new HubSpotResponseShapeError(context, `"${key}" should be a numeric id, got ${describe(value)}`)
}

/**
 * CRM record `properties`: HubSpot returns every value as a string or null, whatever the property type.
 */
export function expectPropertyBag(value: unknown, context: string): Record<string, string | null> {
  const obj = expectObject(value, context)
  const bag: Record<string, string | null> = {}
  for (const [key, raw] of Object.entries(obj)) {
    if (raw !== null && typeof raw !== 'string') {
      throw new HubSpotResponseShapeError(context, `property "${key}" should be a string or null, got ${describe(raw)}`)
    }
    bag[key] = raw
  }
  return bag
}

/** v3/v4 cursor pagination: `paging.next.after`, or null on the last page. */
export function nextAfter(response: JsonObject, context: string): string | null {
  const paging = response.paging
  if (paging === undefined || paging === null) return null
  const next = expectObject(paging, `${context} paging`).next
  if (next === undefined || next === null) return null
  return expectString(expectObject(next, `${context} paging.next`), 'after', `${context} paging.next`)
}
