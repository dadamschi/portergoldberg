import { client } from '@/lib/client'
import { SITE_URL } from '@/lib/constants'
import { PROPERTY_BROCHURE_QUERY, PROPERTY_PAGE_QUERY, PROPERTY_SLUGS_QUERY } from '@/lib/queries'
import { textToMoney } from '@/lib/utils/text'
import type { LabelValue, PropertyBrochurePage, PropertyPage, SanityImage } from '@/types'

export const PROPERTY_STATUS_LABEL: Record<PropertyPage['statusType'], string> = {
  active: 'Available now',
  coming: 'Coming soon',
  underContract: 'Under contract',
  sold: 'Sold',
}

export const DEFAULT_PROPERTY_DISCLAIMER =
  "All specifications, features, designs, prices and materials are subject to change without notice. Room dimensions are approximate and vary depending on residence selected. Depicted floor plans and building images are an artist’s impression. Sotheby’s International Realty and the Sotheby’s International Realty logo are registered (or unregistered) service marks used with permission. Each office is independently owned and operated. Although information, including measurements, has been obtained from sources deemed reliable, accuracy is not guaranteed."

export async function getPropertySlugs(): Promise<{ slug: string; _updatedAt: string }[]> {
  return client.fetch<{ slug: string; _updatedAt: string }[]>(PROPERTY_SLUGS_QUERY)
}

/** Returns null when no listing with this slug has its property website enabled. */
export async function getPropertyPage(slug: string): Promise<PropertyPage | null> {
  return client.fetch<PropertyPage | null>(PROPERTY_PAGE_QUERY, { slug })
}

export async function getPropertyBrochurePage(slug: string): Promise<PropertyBrochurePage | null> {
  return client.fetch<PropertyBrochurePage | null>(PROPERTY_BROCHURE_QUERY, { slug })
}

export function propertyPath(slug: string): string {
  return `/properties/${slug}`
}

export function propertyUrl(slug: string): string {
  return `${SITE_URL}${propertyPath(slug)}`
}

const DIRECTIONS: Record<string, string> = { N: 'North', S: 'South', E: 'East', W: 'West' }

/**
 * Splits "1658 N. Burling" into { number: "1658", street: "North Burling" } for the hero title.
 * Addresses without a leading street number return the whole address as the street.
 */
export function splitAddress(address: string): { number: string | null; street: string } {
  const match = address.trim().match(/^(\d[\d-]*)\s+(.+)$/)
  if (!match) return { number: null, street: address.trim() }
  const street = match[2].replace(/^([NSEW])\.?(?=\s)/, (_, d: string) => DIRECTIONS[d])
  return { number: match[1], street }
}

export function propertyLocationLine(property: PropertyPage): string {
  const cityLine = [`${property.city || 'Chicago'}, IL`, property.site.postalCode].filter(Boolean).join(' ')
  return [property.neighborhood, cityLine].filter(Boolean).join('  |  ')
}

export function propertyHeroImage(property: PropertyPage): SanityImage & { label?: string } {
  const hero = property.site.heroImage?.asset ? property.site.heroImage : property.image
  if (!hero?.asset) {
    throw new Error(`Property "${property.slug}" has no hero image or listing image`)
  }
  return hero
}

/** Formats a listing price for display; returns null for non-numeric text like "Inquire for pricing". */
export function propertyPrice(price?: string): string | null {
  if (!price) return null
  if (price.includes('–') || price.includes(' - ')) return price
  return textToMoney(price)
}

/**
 * Hero facts: the editor's list, or facts built only from listing fields that are filled in.
 */
export function propertyFacts(property: PropertyPage): LabelValue[] {
  if (property.site.facts?.length) return property.site.facts
  const facts: LabelValue[] = []
  if (property.units && property.units > 1) facts.push({ _key: 'units', value: String(property.units), label: 'residences' })
  if (property.beds) facts.push({ _key: 'beds', value: property.beds, label: 'bedrooms' })
  if (property.baths) facts.push({ _key: 'baths', value: property.baths, label: 'baths' })
  if (property.sqft) facts.push({ _key: 'sqft', value: property.sqft, label: 'square feet' })
  const price = propertyPrice(property.price)
  if (price) facts.push({ _key: 'price', value: price, label: 'price' })
  if (property.site.deliveryDate) {
    facts.push({ _key: 'delivery', value: property.site.deliveryDate, label: 'expected delivery' })
  } else if (property.status) {
    facts.push({ _key: 'status', value: property.status, label: PROPERTY_STATUS_LABEL[property.statusType].toLowerCase() })
  }
  return facts
}

export function propertyDescription(property: PropertyPage): string {
  if (property.site.seoDescription) return property.site.seoDescription
  const parts = [
    `${property.address}${property.neighborhood ? ` in ${property.neighborhood}` : ''}, ${property.city || 'Chicago'}`,
    property.units && property.units > 1 ? `${property.units} residences` : null,
    property.beds ? `${property.beds} bedrooms` : null,
    property.baths ? `${property.baths} baths` : null,
  ].filter(Boolean)
  return `${parts.join(' · ')}. Exclusively listed by PorterGoldberg Residential.`
}

export function googleMapsUrl(property: PropertyPage): string {
  const query = [property.address, `${property.city || 'Chicago'}, IL`, property.site.postalCode].filter(Boolean).join(' ')
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
}

/** Digits-only tel: href from a stored phone like "773.576.0053 ". */
export function telHref(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  if (digits.length !== 10) {
    throw new Error(`Unexpected agent phone number format: "${phone}"`)
  }
  return `tel:+1${digits}`
}

export function displayPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`
}

export function isPortrait(image: SanityImage): boolean {
  const dimensions = image.asset.metadata?.dimensions
  if (!dimensions) {
    throw new Error(`Image ${image.asset._id} is missing dimensions`)
  }
  return dimensions.height > dimensions.width
}
