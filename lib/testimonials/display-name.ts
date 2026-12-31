/**
 * The name a public page may show for a testimonial.
 *
 * "Show Full Name" is off for almost every testimonial, so the full name must stay on the server:
 * public pages turn each testimonial into a PublicTestimonial here, in a Server Component, and
 * pass only that to client components and to JSON-LD.
 *
 * Pure: unit tested in tests/unit.
 */

import type { PublicTestimonial, Testimonial } from '@/types'

/** First letter of the first word and of the last word: "Ann & Bob Lee" -> "AL". */
export function getInitials(name: string): string {
  const letters = name
    .split(' ')
    .map((word) => word[0])
    .join('')
  return `${letters.slice(0, 1)}${letters.slice(-1)}`.toUpperCase()
}

export function toPublicTestimonial(testimonial: Testimonial): PublicTestimonial {
  if (typeof testimonial.clientName !== 'string') {
    throw new Error(`Testimonial ${testimonial._id} has no client name`)
  }
  const initials = getInitials(testimonial.clientName)
  const showFullName = testimonial.showFullName === true

  return {
    _id: testimonial._id,
    displayName: showFullName ? testimonial.clientName : initials,
    initials,
    showFullName,
    // The title is only shown next to a full name, and a company can identify the client.
    ...(showFullName && testimonial.clientTitle ? { clientTitle: testimonial.clientTitle } : {}),
    quote: testimonial.quote,
  }
}
