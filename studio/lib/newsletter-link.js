/**
 * The link forms a newsletter section's "Link URL" may hold.
 *
 * One rule for both sides: Studio validates the field with it (../schemas/newsletter.js) and the
 * site's renderer picks the link type with it (components/newsletter/SectionLinks.tsx in the Next
 * app), so Studio accepts exactly what the site can render. Plain JS with no imports, because the
 * Studio and the app are separate packages.
 *
 * Supported forms:
 * - external: `https://example.com/page` (or `http://`)
 * - internal: a site path, `/vendors`
 * - contact:  `#contact:Your message` opens the contact form with the message filled in
 * - email:    `mailto:name@example.com`
 *
 * Anything else is rejected, most often a domain typed without `https://`, which the browser
 * would treat as a path on portergoldberg.com.
 */

const CONTACT_PREFIX = "#contact:"
const SITE_HOST = "portergoldberg.com"

/** @typedef {'external' | 'internal' | 'contact' | 'email'} NewsletterLinkKind */

/**
 * The parsed URL when `value` is an absolute http(s) URL with a real host, otherwise null.
 * Never throws.
 *
 * @param {string} value
 * @returns {URL | null}
 */
export function parseHttpUrl(value) {
  if (!/^https?:\/\/\S+$/.test(value)) return null
  let url
  try {
    url = new URL(value)
  } catch {
    return null
  }
  // "https://vendor" or "https://.com" is a typo, not a site.
  if (!/^[^.]+(\.[^.]+)+$/.test(url.hostname)) return null
  // "https://jane@vendor.com" is an email address with https:// put in front: it would open the
  // vendor.com website, not an email.
  if (url.username || url.password) return null
  return url
}

/**
 * True for portergoldberg.com and its subdomains.
 *
 * @param {string} hostname
 * @returns {boolean}
 */
export function isSiteHost(hostname) {
  return hostname === SITE_HOST || hostname.endsWith(`.${SITE_HOST}`)
}

/**
 * Which supported form a link value has, or null when it has none.
 *
 * @param {string} value
 * @returns {NewsletterLinkKind | null}
 */
export function classifyNewsletterLink(value) {
  if (typeof value !== "string" || value === "" || value !== value.trim()) return null
  if (value.startsWith(CONTACT_PREFIX)) return "contact"
  // "//host" is a protocol-relative URL to another site, not a path on this one. So is "/\host":
  // browsers read a backslash as a slash, so a path may not hold one.
  if (/^\/(?!\/)[^\s\\]*$/.test(value)) return "internal"
  if (parseHttpUrl(value)) return "external"
  if (/^mailto:[^\s@?]+@[^\s@?]+\.[^\s@?]+$/.test(value)) return "email"
  return null
}

/**
 * Sanity custom validation for the Link URL field: true, or the message Studio shows.
 *
 * @param {unknown} value
 * @returns {true | string}
 */
export function validateNewsletterLinkUrl(value) {
  if (value === undefined || value === null || value === "") return true
  if (typeof value !== "string") return "The link must be text."
  if (value !== value.trim()) return "Remove the space at the start or end of the link."
  if (classifyNewsletterLink(value)) return true

  if (value.startsWith("tel:")) return "Put phone numbers in the Phone Number field, not in the link."
  if (value.startsWith("//")) return `Start the link with https:, for example https:${value}`
  if (/^https?:\/\//i.test(value) && !/^https?:\/\//.test(value)) {
    return `Write the start of the link in lower case: ${value.replace(/^https?:\/\//i, (scheme) => scheme.toLowerCase())}`
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^https?:\/\//.test(value)) {
    return "This kind of link is not supported. Use https://..., a site path such as /vendors, #contact:Your message, or mailto:name@example.com."
  }
  if (/^https?:\/\/[^\s/?#]*@/.test(value)) {
    return "A web address cannot have a name and @ in front of the domain. For an email link use mailto:name@example.com, or the Email Address field."
  }
  if (/^https?:\/\//.test(value)) return "This is not a complete web address. Check for spaces or a missing domain."
  // An email address also looks like a domain without https://, so it is checked first.
  if (/^[^\s@/:]+@[^\s@/]+\.[a-z]{2,}$/i.test(value)) {
    return `Add mailto: in front (mailto:${value}), or use the Email Address field.`
  }
  if (/^[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(value)) {
    return `Add https:// in front (https://${value}). Without it the link opens a page on portergoldberg.com that does not exist.`
  }
  return "Use a full web address starting with https://, a site path starting with / (such as /vendors), #contact:Your message, or mailto:name@example.com."
}
