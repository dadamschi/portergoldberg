import { client } from '@/lib/client'
import { TESTIMONIAL_IDS_BY_CONTACTS_QUERY, TESTIMONIALS_BY_IDS_QUERY } from '@/lib/queries'
import {
  resolveReviewTestimonial,
  toDraftId,
  toPublishedId,
  type ReviewTestimonial,
  type TestimonialDocument,
} from './review-target'

/**
 * Finds the testimonial that belongs to a review token's HubSpot contacts. The review page and
 * the submit route both call this, so they agree on the document and the browser never names one.
 *
 * Server-only: it reads drafts with the read token.
 */
export async function findReviewTestimonial(contactIds: string[]): Promise<ReviewTestimonial> {
  if (!process.env.SANITY_API_READ_TOKEN) {
    throw new Error('SANITY_API_READ_TOKEN is not configured; review links need it to read drafts')
  }

  const matchedIds = await client.fetch<string[]>(
    TESTIMONIAL_IDS_BY_CONTACTS_QUERY,
    { contactIds },
    { perspective: 'raw' }
  )
  if (matchedIds.length === 0) return { kind: 'none' }

  // Load both versions of every match: the contact ids may be on only one of them.
  const ids = [...new Set(matchedIds.flatMap((id) => [toPublishedId(id), toDraftId(id)]))]
  const docs = await client.fetch<TestimonialDocument[]>(
    TESTIMONIALS_BY_IDS_QUERY,
    { ids },
    { perspective: 'raw' }
  )
  return resolveReviewTestimonial(docs, contactIds)
}
