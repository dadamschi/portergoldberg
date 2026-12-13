/**
 * HubSpot → Sanity value mapping (approved by the user on 2026-12-13). Pure functions: every invalid
 * value throws with the HubSpot field name so the agent knows what to fix.
 */

import type { ListingStatus, ProjectType } from '../hubspot/listing-properties'
import type { DevelopmentProjectType, ListingStatusType } from '../../types'

export class InputValueError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InputValueError'
  }
}

/** `hs_price` 1495000 → "1495000" (plain digits; pages format it). */
export function mapPrice(hsPrice: number): string {
  if (!Number.isInteger(hsPrice) || hsPrice <= 0) {
    throw new InputValueError(`Price (hs_price) must be a whole number of dollars above 0, got ${hsPrice}`)
  }
  return String(hsPrice)
}

/** `hs_bedrooms` 3 → "3". */
export function mapBeds(hsBedrooms: number): string {
  if (!Number.isInteger(hsBedrooms) || hsBedrooms < 0 || hsBedrooms > 20) {
    throw new InputValueError(`Bedroom(s) (hs_bedrooms) must be a whole number from 0 to 20, got ${hsBedrooms}`)
  }
  return String(hsBedrooms)
}

/** `hs_square_footage` 2450 → "2,450 ft²". */
export function mapSqft(hsSquareFootage: number): string {
  if (!Number.isInteger(hsSquareFootage) || hsSquareFootage < 100 || hsSquareFootage > 50000) {
    throw new InputValueError(
      `Square Footage (hs_square_footage) must be a whole number from 100 to 50,000, got ${hsSquareFootage}`
    )
  }
  return `${hsSquareFootage.toLocaleString('en-US')} ft²`
}

export type BathCount = { full: number; half: number }

/** Highest plausible number of half baths; a larger digit means decimal notation was typed by mistake. */
const MAX_HALF_BATHS = 3

/**
 * Agents enter `hs_bathrooms` in MLS full.half notation: 2.1 = 2 full + 1 half, 3.2 = 3 full + 2 half.
 * A value like 2.5 (5 half baths) or 2.25 is rejected as decimal notation typed by mistake.
 */
export function parseMlsBaths(hsBathrooms: number): BathCount {
  if (!Number.isFinite(hsBathrooms) || hsBathrooms < 0) {
    throw new InputValueError(`Bathroom(s) (hs_bathrooms) must be a positive number, got ${hsBathrooms}`)
  }
  const [wholeText, fractionText = ''] = String(hsBathrooms).split('.')
  if (fractionText.length > 1) {
    throw new InputValueError(
      `Bathroom(s) (hs_bathrooms) is ${hsBathrooms}. Use MLS full.half notation with one digit after the point: ` +
        '2.1 = 2 full + 1 half bath.'
    )
  }
  const full = Number(wholeText)
  const half = fractionText === '' ? 0 : Number(fractionText)
  if (half > MAX_HALF_BATHS) {
    throw new InputValueError(
      `Bathroom(s) (hs_bathrooms) is ${hsBathrooms}, which would mean ${half} half baths. HubSpot uses MLS ` +
        `full.half notation: 2.1 = 2 full + 1 half bath (so 2.5 baths is entered as 2.1).`
    )
  }
  if (full === 0 && half === 0) throw new InputValueError('Bathroom(s) (hs_bathrooms) is 0')
  return { full, half }
}

/** Display string for the Sanity `baths` field: 3.0 → "3", 2.1 → "2.5", 3.2 → "3/2" (approved). */
export function formatBaths(count: BathCount): string {
  if (count.half === 0) return String(count.full)
  if (count.half === 1) return `${count.full}.5`
  return `${count.full}/${count.half}`
}

export function mapBaths(hsBathrooms: number): string {
  return formatBaths(parseMlsBaths(hsBathrooms))
}

/**
 * Bath count printed on a floor plan in the usual decimal convention ("2.5" = 2 full + 1 half,
 * "2/1" = 2 full + 1 half). Returns null when the text is not a bath count.
 */
export function parsePrintedBaths(text: string): BathCount | null {
  const trimmed = text.trim()
  const slash = trimmed.match(/^(\d+)\s*\/\s*(\d)$/)
  if (slash) return { full: Number(slash[1]), half: Number(slash[2]) }
  const decimal = trimmed.match(/^(\d+)(?:\.(5|0))?$/)
  if (decimal) return { full: Number(decimal[1]), half: decimal[2] === '5' ? 1 : 0 }
  return null
}

// ---------------------------------------------------------------------------------------------
// Statuses and types
// ---------------------------------------------------------------------------------------------

const STATUS_TYPE_BY_LISTING_STATUS = {
  coming_soon: 'coming',
  active: 'active',
  under_contract: 'underContract',
  sold: 'sold',
  packaging_prep: null,
  off_market: null,
} as const satisfies Record<ListingStatus, ListingStatusType | null>

/** Sanity `statusType`, or null for statuses that are never published (Packaging & Prep, Off-Market). */
export function mapListingStatus(status: ListingStatus): ListingStatusType | null {
  return STATUS_TYPE_BY_LISTING_STATUS[status]
}

const PROJECT_TYPE_MAP = {
  new_construction: 'newConstruction',
  gut_rehab: 'gutRehab',
  teardown: 'teardown',
} as const satisfies Record<ProjectType, DevelopmentProjectType>

export function mapProjectType(projectType: ProjectType): DevelopmentProjectType {
  return PROJECT_TYPE_MAP[projectType]
}

/** HubSpot datetime (midnight UTC for date-only values) → Sanity date "YYYY-MM-DD". */
export function mapDate(hubspotDateTime: string, field: string): string {
  const time = Date.parse(hubspotDateTime)
  if (Number.isNaN(time)) throw new InputValueError(`${field} is not a date: "${hubspotDateTime}"`)
  return new Date(time).toISOString().slice(0, 10)
}

/** Textarea "one per line" → trimmed non-empty lines (leading bullets removed). */
export function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•·]|\d+[.)])\s+/, '').trim())
    .filter((line) => line.length > 0)
}

// ---------------------------------------------------------------------------------------------
// Slugs
// ---------------------------------------------------------------------------------------------

const SLUG_MAX_LENGTH = 96

export function slugify(text: string): string {
  const slug = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/g, '')
  if (!slug) throw new InputValueError(`Cannot make a URL slug from "${text}"`)
  return slug
}

/** Development: from the building address, e.g. "1658 N. Burling" → "1658-n-burling". */
export function developmentSlug(buildingAddress: string): string {
  return slugify(buildingAddress)
}

/** Standalone SFH/condo: from the address, plus "-unit-<n>" for a condo with a unit number. */
export function standaloneSlug(address: string, unitNumber: string | null): string {
  return unitNumber ? slugify(`${address} unit ${unitNumber}`) : slugify(address)
}

/** Development unit: "unit-<unitNumber>", unique within its development. */
export function unitSlug(unitNumber: string): string {
  return `unit-${slugify(unitNumber.replace(/^#/, ''))}`
}
