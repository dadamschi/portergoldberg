import { createHash, timingSafeEqual } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import {
  ReviewLinkRequestError,
  createAndSaveReviewLink,
  parseReviewLinkContactIds,
} from '@/lib/review-links'

/** Compares via SHA-256 digests so neither the value nor its length leaks through timing. */
function bearerMatches(header: string | null, secret: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest()
  return timingSafeEqual(digest(header ?? ''), digest(`Bearer ${secret}`))
}

/**
 * Webhook endpoint for HubSpot workflows to generate review links.
 * Requires `Authorization: Bearer <HUBSPOT_WEBHOOK_SECRET>`; fails closed if the secret is unset.
 *
 * Formats supported:
 * - Single contact: { "contactId": "12345" }
 * - Multiple contacts: { "contactIds": ["12345", "67890"] }
 * - HubSpot workflow: { "object": { "objectId": 12345 } }
 */
export async function POST(request: NextRequest) {
  const expectedSecret = process.env.HUBSPOT_WEBHOOK_SECRET
  if (!expectedSecret) {
    console.error('HUBSPOT_WEBHOOK_SECRET is not configured; refusing /api/generate-review-link')
    return NextResponse.json({ error: 'Webhook secret not configured' }, { status: 503 })
  }
  if (!bearerMatches(request.headers.get('authorization'), expectedSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let contactIds: string[]
  try {
    contactIds = parseReviewLinkContactIds(await request.json())
  } catch (error) {
    if (error instanceof ReviewLinkRequestError || error instanceof SyntaxError) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    throw error
  }

  try {
    const reviewLink = await createAndSaveReviewLink(contactIds)
    return NextResponse.json({ success: true, contactIds, reviewLink })
  } catch (error) {
    console.error('Generate review link error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
