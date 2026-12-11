import { generateReviewToken } from '@/lib/tokens'
import { updateContactProperty } from '@/lib/hubspot'

const REVIEW_LINK_PROPERTY = 'review_link'
const CONTACT_ID_PATTERN = /^\d+$/

/** The request body didn't name valid HubSpot contact IDs (maps to a 400). */
export class ReviewLinkRequestError extends Error {}

type UnknownRecord = Record<string, unknown>

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function toContactId(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new ReviewLinkRequestError('Contact IDs must be strings or numbers')
  }
  const id = String(value)
  // HubSpot contact IDs are numeric; anything else could alter the HubSpot API path.
  if (!CONTACT_ID_PATTERN.test(id)) {
    throw new ReviewLinkRequestError(`Invalid contact ID "${id}"`)
  }
  return id
}

/**
 * Reads contact IDs from a request body. Supported formats:
 * - Multiple contacts: { "contactIds": ["12345", "67890"] }
 * - Single contact: { "contactId": "12345" } or { "objectId": 12345 }
 * - HubSpot workflow: { "object": { "objectId": 12345 } }
 */
export function parseReviewLinkContactIds(body: unknown): string[] {
  if (!isRecord(body)) throw new ReviewLinkRequestError('Request body must be a JSON object')

  if (Array.isArray(body.contactIds)) {
    if (body.contactIds.length === 0) throw new ReviewLinkRequestError('contactIds is empty')
    return body.contactIds.map(toContactId)
  }

  const nested = isRecord(body.object) ? body.object.objectId : undefined
  const singleId = body.contactId ?? nested ?? body.objectId
  if (singleId === undefined || singleId === null || singleId === '') {
    throw new ReviewLinkRequestError('Missing contactId or contactIds')
  }
  return [toContactId(singleId)]
}

/**
 * Creates one signed review link for the given contacts and saves it to each contact's
 * `review_link` property in HubSpot. Throws if any HubSpot update fails.
 */
export async function createAndSaveReviewLink(contactIds: string[]): Promise<string> {
  const token = generateReviewToken(contactIds)
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://portergoldberg.com'
  const reviewLink = `${baseUrl}/submit-review/${token}`

  const updates = await Promise.all(
    contactIds.map((id) => updateContactProperty(id, REVIEW_LINK_PROPERTY, reviewLink))
  )
  if (!updates.every(Boolean)) {
    throw new Error(`HubSpot review_link update failed for one or more of contacts ${contactIds.join(', ')}`)
  }
  return reviewLink
}
