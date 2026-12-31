import { classifyNewsletterLink, isSiteHost, parseHttpUrl } from '@/studio/lib/newsletter-link'

/** How a newsletter section's Link URL is rendered on the site (components/newsletter/SectionLinks.tsx). */
export type SectionLinkTarget =
  /** `#contact:Message`: opens the contact form. */
  | { type: 'contact' }
  /** A page on this site. An absolute portergoldberg.com URL is reduced to its path. */
  | { type: 'local'; path: string }
  /** A Jameson property brochure. */
  | { type: 'brochure' }
  /** Everything else, opened in a new tab with the href as stored. */
  | { type: 'external' }

/**
 * The link forms are the ones Studio accepts (studio/lib/newsletter-link.js).
 *
 * A value in none of those forms (saved before the Studio check existed, for example a domain
 * without https://) is 'external' and rendered as stored: it is never parsed, so this cannot
 * throw, and it is not rewritten here. The fix for such a value is in Sanity.
 */
export function getSectionLinkTarget(url: string): SectionLinkTarget {
  const kind = classifyNewsletterLink(url)
  if (kind === 'contact') return { type: 'contact' }
  if (kind === 'internal') return { type: 'local', path: url }
  if (kind === 'external') {
    const parsed = parseHttpUrl(url)
    if (parsed && isSiteHost(parsed.hostname)) return { type: 'local', path: parsed.pathname }
  }
  if (url.includes('jamesonps.com')) return { type: 'brochure' }
  return { type: 'external' }
}
