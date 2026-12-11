import { NextResponse } from 'next/server'
import { clientToolsUnauthorizedResponse } from '@/lib/auth/require-session'
import {
  ReviewLinkRequestError,
  createAndSaveReviewLink,
  parseReviewLinkContactIds,
} from '@/lib/review-links'

/**
 * Review Links tool (/client/review-links): creates a review link for the selected contacts and
 * saves it to HubSpot. Requires the internal-tools session.
 */
export async function POST(request: Request) {
  const unauthorized = await clientToolsUnauthorizedResponse()
  if (unauthorized) return unauthorized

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
    console.error('Review link generation failed:', error)
    return NextResponse.json({ error: 'Failed to generate review link' }, { status: 500 })
  }
}
