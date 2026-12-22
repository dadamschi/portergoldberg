/**
 * Paths and display helpers for the property pages (`/inventory/[slug]`, `/inventory/[slug]/[unit]`).
 * Contract: components/inventory/AGENTS.md
 */
import type { Metadata } from 'next'
import type {
  DevelopmentProjectType,
  ListingStatusType,
  ListingType,
  PropertyAgent,
  PublicRoom,
  ResidenceTypeValue,
  RoomLevel,
  SanityFile,
  SanityImage,
  SeoFields,
  UnitSummary,
} from '@/types'
import { textToMoney } from '@/lib/utils/text'
import { BUSINESS_INFO, SITE_URL } from '@/lib/constants'
import { addUtmParams } from '@/lib/utils/utm'

// =============================================================================
// PATHS
// =============================================================================

export const INVENTORY_PATH = '/inventory'

/** A development or a standalone listing (one slug namespace). */
export function propertyPath(slug: string): string {
  return `${INVENTORY_PATH}/${slug}`
}

/**
 * Listing types with their own page at /inventory/<slug>. The sync sets `listingType` on every
 * pipeline listing. Pre-pipeline listings have none (some carry slugs from the parked listing editor),
 * so they keep rendering as cards only.
 */
export const STANDALONE_LISTING_TYPES: readonly ListingType[] = ['sfh', 'condo']

/** The page of a standalone listing, or null when it has none (no slug, or not a pipeline listing). */
export function standaloneListingPath(listing: {
  slug?: string | null
  listingType?: ListingType | null
}): string | null {
  if (!listing.slug || !listing.listingType || !STANDALONE_LISTING_TYPES.includes(listing.listingType)) return null
  return propertyPath(listing.slug)
}

/**
 * Where a listing card links: the published property page it points at (`propertyPage`), else its own
 * standalone page, else nowhere.
 */
export function listingCardPath(listing: {
  slug?: string | null
  listingType?: ListingType | null
  propertyPageSlug?: string | null
}): string | null {
  if (listing.propertyPageSlug) return propertyPath(listing.propertyPageSlug)
  return standaloneListingPath(listing)
}

/** A unit under its development. */
export function unitPath(developmentSlug: string, unitSlug: string): string {
  return `${INVENTORY_PATH}/${developmentSlug}/${unitSlug}`
}

export function absoluteUrl(path: string): string {
  return `${SITE_URL}${path}`
}

// =============================================================================
// DEVELOPMENT NAMING
// HubSpot's Project Name is normally the building's street address, so `name` usually equals
// `address`. Then the address is the title, shown once. A distinct name (e.g. "The Burling") still works.
// =============================================================================

const ADDRESS_WORDS: Record<string, string> = {
  avenue: 'ave',
  street: 'st',
  boulevard: 'blvd',
  road: 'rd',
  drive: 'dr',
  place: 'pl',
  court: 'ct',
  parkway: 'pkwy',
  terrace: 'ter',
  lane: 'ln',
  north: 'n',
  south: 's',
  east: 'e',
  west: 'w',
}

function normalizeAddress(value: string): string {
  return value
    .toLowerCase()
    .replace(/[.,#]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => ADDRESS_WORDS[word] ?? word)
    .join(' ')
}

/** True when the name is just the street address ("2150 N Seminary Avenue" = "2150 N. Seminary Ave."). */
export function nameIsAddress(name: string, address: string | null | undefined): boolean {
  return Boolean(address) && normalizeAddress(name) === normalizeAddress(address ?? '')
}

type NamedDevelopment = {
  name: string
  address?: string | null
  neighborhood?: string | null
  city?: string | null
}

export type DevelopmentNaming = {
  /** The address when the name is the address, else the name. Used for h1, breadcrumbs, JSON-LD, <title>. */
  title: string
  nameIsAddress: boolean
  /** "Neighborhood · City". */
  place: string
  /** The line under the title: `place` when the title is the address, else "Address, City". */
  subtitle: string
}

export function developmentNaming(development: NamedDevelopment): DevelopmentNaming {
  const same = nameIsAddress(development.name, development.address)
  const place = [development.neighborhood, development.city].filter(Boolean).join(' · ')
  return {
    title: same && development.address ? development.address : development.name,
    nameIsAddress: same,
    place,
    subtitle: same ? place : [development.address, development.city].filter(Boolean).join(', '),
  }
}

// =============================================================================
// STATUS & AVAILABILITY
// =============================================================================

/** Public label for `development.projectType`. A teardown is marketed as the new building. */
export const PROJECT_TYPE_LABEL: Record<DevelopmentProjectType, string> = {
  newConstruction: 'New Construction',
  gutRehab: 'Gut Rehab',
  teardown: 'New Construction',
}

export const LISTING_TYPE_LABEL: Record<ListingType, string> = {
  sfh: 'Single-Family Home',
  condo: 'Condominium',
  developmentUnit: 'Residence',
}

export const STATUS_LABEL: Record<ListingStatusType, string> = {
  active: 'Available',
  coming: 'Coming Soon',
  underContract: 'Under Contract',
  sold: 'Sold',
}

/** Units in these states count as available in "N of M available". */
export const AVAILABLE_STATUSES: readonly ListingStatusType[] = ['active', 'coming']

export function isAvailable(statusType: ListingStatusType): boolean {
  return AVAILABLE_STATUSES.includes(statusType)
}

export type UnitsSummary = {
  /** M: published units (or draft + published in preview). */
  total: number
  /** N: units that are active or coming soon. */
  available: number
  /** Every unit is sold. False when there are no units. */
  soldOut: boolean
  /** Lowest price among available units, formatted. */
  fromPrice: string | null
  /** e.g. "2–4" or "3". */
  bedsRange: string | null
}

export function summarizeUnits(units: Pick<UnitSummary, 'statusType' | 'price' | 'beds'>[]): UnitsSummary {
  const available = units.filter((unit) => isAvailable(unit.statusType))
  const availablePrices = available
    .map((unit) => parsePrice(unit.price))
    .filter((price): price is number => price !== null)
  const beds = units
    .map((unit) => (unit.beds ? parseFloat(unit.beds) : NaN))
    .filter((value) => !Number.isNaN(value))

  return {
    total: units.length,
    available: available.length,
    soldOut: units.length > 0 && units.every((unit) => unit.statusType === 'sold'),
    fromPrice: availablePrices.length > 0 ? formatMoney(Math.min(...availablePrices)) : null,
    bedsRange: formatRange(beds),
  }
}

export function availabilityLabel(summary: UnitsSummary): string {
  if (summary.total === 0) return 'Coming Soon'
  if (summary.soldOut) return 'Sold Out'
  return `${summary.available} of ${summary.total} Available`
}

function formatRange(values: number[]): string | null {
  if (values.length === 0) return null
  const min = Math.min(...values)
  const max = Math.max(...values)
  return min === max ? String(min) : `${min}–${max}`
}

// =============================================================================
// PRICES & NUMBERS
// =============================================================================

/**
 * Parses a listing price string. The sync stores plain digits ("1495000"). Legacy listings may hold
 * "$1,495,000" or millions shorthand ("1.495"), handled the same way as `textToMoney`.
 */
export function parsePrice(price: string | undefined | null): number | null {
  if (!price) return null
  const value = parseFloat(price.replace(/[^\d.]/g, ''))
  if (Number.isNaN(value)) return null
  return value < 10000 ? value * 1000000 : value
}

export function formatMoney(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount)
}

/** Same display rules as `ListingCard`: ranges stay as typed, everything else is formatted. */
export function formatPrice(price: string | undefined | null): string | null {
  if (!price) return null
  if (price.includes('–') || price.includes(' - ')) return price
  return textToMoney(price)
}

export function pluralize(value: string, singular: string): string {
  return `${value} ${singular}${value === '1' ? '' : 's'}`
}

// =============================================================================
// ROOMS
// =============================================================================

/** Interior levels first, Roof Deck always last. Matches studio/schemas/room.js. */
export const ROOM_LEVEL_ORDER: readonly RoomLevel[] = [
  'Lower Level',
  'Main Level',
  '2nd Floor',
  '3rd Floor',
  'Roof Deck',
]

/** `level` is null for rooms whose source does not say which level they are on (brochure import). */
export type RoomGroup = { level: RoomLevel | null; rooms: PublicRoom[] }

/**
 * Groups rooms by level in `ROOM_LEVEL_ORDER`, keeping the floor plan order within a level. Rooms without
 * a level come first, as one group with a null level.
 */
export function groupRoomsByLevel(rooms: PublicRoom[]): RoomGroup[] {
  for (const room of rooms) {
    if (room.level !== undefined && room.level !== null && !ROOM_LEVEL_ORDER.includes(room.level)) {
      throw new Error(`Room "${room.name}" (${room._key}) has unknown level "${room.level}"`)
    }
  }
  const unleveled: RoomGroup = { level: null, rooms: rooms.filter((room) => !room.level) }
  return [
    unleveled,
    ...ROOM_LEVEL_ORDER.map((level) => ({
      level,
      rooms: rooms.filter((room) => room.level === level),
    })),
  ].filter((group) => group.rooms.length > 0)
}

// =============================================================================
// COPY & IMAGES
// =============================================================================

/** Text fields use a blank line between paragraphs. */
export function toParagraphs(text: string | undefined | null): string[] {
  if (!text) return []
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
}

/**
 * The brochure button. An uploaded PDF downloads after the visitor gives an email (the Let's Connect
 * slider in brochure mode): Sanity's `?dl=` makes the CDN send `Content-Disposition: attachment`
 * (the `download` attribute alone is ignored cross-origin). A hosted brochure or flipbook
 * (`brochureUrl`) opens in a new tab with no form.
 */
export type BrochureLink =
  | { kind: 'download'; href: string; label: string; title: string; address: string }
  | { kind: 'hosted'; href: string; label: string }

export function brochureLink(
  file: SanityFile | null | undefined,
  hostedUrl: string | null | undefined,
  options: { title: string; address: string; campaign: string }
): BrochureLink | null {
  if (file?.asset?.url) {
    const fileName = `${options.title.replace(/[^A-Za-z0-9 .#-]+/g, '').trim()} Brochure.pdf`
    return {
      kind: 'download',
      href: `${file.asset.url}?dl=${encodeURIComponent(fileName)}`,
      label: 'Download Brochure',
      title: options.title,
      address: options.address,
    }
  }
  if (hostedUrl) {
    return { kind: 'hosted', href: addUtmParams(hostedUrl, { campaign: options.campaign }), label: 'View the Brochure' }
  }
  return null
}

/** `object-position` from a Sanity hotspot, so `object-fit: cover` keeps the subject in frame. */
export function hotspotPosition(image: SanityImage): string | undefined {
  if (!image.hotspot) return undefined
  return `${Math.round(image.hotspot.x * 100)}% ${Math.round(image.hotspot.y * 100)}%`
}

/** A photo as the client gallery needs it (small, serialisable props). */
export type GalleryPhoto = {
  key: string
  src: string
  alt: string
  caption?: string
  lqip?: string
  position?: string
}

type GallerySource = SanityImage & { _key?: string; caption?: string }

/**
 * Flattens image fields into gallery photos, in order, skipping duplicates of the same asset
 * (the main image is often also the first photo). `label` describes images that have no alt text.
 */
export function toGalleryPhotos(images: (GallerySource | null | undefined)[], label: string): GalleryPhoto[] {
  const seen = new Set<string>()
  const photos: GalleryPhoto[] = []
  for (const image of images) {
    if (!image?.asset?.url || seen.has(image.asset._id)) continue
    seen.add(image.asset._id)
    photos.push({
      key: image._key ?? image.asset._id,
      src: image.asset.url,
      alt: image.alt || `${label}, photo ${photos.length + 1}`,
      caption: image.caption || undefined,
      lqip: image.asset.metadata?.lqip || undefined,
      position: hotspotPosition(image),
    })
  }
  return photos
}

/** Sanity CDN URL at a given width (the CDN resizes and picks the format). */
export function sanityImageUrl(src: string, width: number): string {
  return `${src}?w=${width}&auto=format&q=85`
}

export function formatDeliveryDate(date: string): string {
  const [year, month] = date.split('-').map(Number)
  if (!year || !month) throw new Error(`Invalid delivery date "${date}"`)
  const season = ['Winter', 'Winter', 'Spring', 'Spring', 'Spring', 'Summer', 'Summer', 'Summer', 'Fall', 'Fall', 'Fall', 'Winter'][month - 1]
  return `${season} ${year}`
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

// =============================================================================
// BROCHURE PAGE HELPERS (pure)
// =============================================================================

export type ResidenceType = 'Duplex' | 'Simplex' | 'Penthouse'

const RESIDENCE_TYPE_ORDER: readonly ResidenceType[] = ['Duplex', 'Simplex', 'Penthouse']

type TypedUnit = { unitNumber: string; levels?: RoomLevel[] | null; residenceType?: ResidenceTypeValue | null }

/** Interior levels a unit spans (Roof Deck is outdoor space, never a level), in floor order. */
export function interiorLevels(levels: RoomLevel[] | null | undefined): RoomLevel[] {
  return ROOM_LEVEL_ORDER.filter((level) => level !== 'Roof Deck' && (levels ?? []).includes(level))
}

/**
 * Residence type: the unit's `residenceType` field when set (brochure import), else derived: "PH" in the
 * unit number is a Penthouse, otherwise 2+ interior levels (from the floor plan rooms) is a Duplex and 1 is
 * a Simplex. Null when the unit has neither, so it can't be classified.
 */
export function residenceType(unit: TypedUnit): ResidenceType | null {
  if (unit.residenceType) return unit.residenceType
  if (/ph/i.test(unit.unitNumber)) return 'Penthouse'
  const levels = interiorLevels(unit.levels).length
  if (levels >= 2) return 'Duplex'
  if (levels === 1) return 'Simplex'
  return null
}

export type ResidenceGroup<T extends TypedUnit> = { type: ResidenceType | null; units: T[] }

/** Units grouped Duplex, Simplex, Penthouse, then any unclassified units. Empty groups are dropped. */
export function groupByResidenceType<T extends TypedUnit>(units: T[]): ResidenceGroup<T>[] {
  const types: (ResidenceType | null)[] = [...RESIDENCE_TYPE_ORDER, null]
  return types
    .map((type) => ({ type, units: units.filter((unit) => residenceType(unit) === type) }))
    .filter((group) => group.units.length > 0)
}

/** The value every item shares (case and spacing ignored), or null when they differ or any is empty. */
export function sharedValue(values: (string | null | undefined)[]): string | null {
  const first = values[0]?.trim()
  if (!first) return null
  const key = first.toLowerCase().replace(/\s+/g, ' ')
  return values.every((value) => value?.trim().toLowerCase().replace(/\s+/g, ' ') === key) ? first : null
}

/** "3" + "bedrooms in every home" when all match, "2–3" + "bedrooms" for a range, null without data. */
export function bedroomsSummary(beds: (string | null | undefined)[]): { value: string; label: string } | null {
  const shared = sharedValue(beds)
  if (shared) return { value: shared, label: `bedroom${shared === '1' ? '' : 's'} in every home` }
  const numbers = beds.map((value) => (value ? parseFloat(value) : NaN)).filter((value) => !Number.isNaN(value))
  if (numbers.length === 0) return null
  const min = Math.min(...numbers)
  const max = Math.max(...numbers)
  return { value: min === max ? String(min) : `${min}–${max}`, label: 'bedrooms' }
}

const DIRECTIONS: Record<string, string> = { n: 'North', s: 'South', e: 'East', w: 'West' }

/** "2150 N. Seminary Ave." → { number: "2150", street: "North Seminary Ave." } for the hero; null when no house number. */
export function heroAddressParts(address: string): { number: string; street: string } | null {
  const match = /^\s*(\d[\d-]*[A-Za-z]?)\s+(.+?)\s*$/.exec(address)
  if (!match) return null
  const street = match[2]
    .split(/\s+/)
    .map((word) => DIRECTIONS[word.replace(/\.$/, '').toLowerCase()] ?? word)
    .join(' ')
  return { number: match[1], street }
}

/** "Lincoln Park | Chicago, IL". Every listing is in Illinois; no state or zip field exists. */
export function placeLine(neighborhood: string | null | undefined, city: string | null | undefined): string {
  return [neighborhood, city ? `${city}, ${BUSINESS_INFO.state}` : null].filter(Boolean).join(' | ')
}

export function googleMapsUrl(address: string, city: string | null | undefined): string {
  const query = [address, city, BUSINESS_INFO.state].filter(Boolean).join(', ')
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
}

/**
 * The agents a property lists, in the listed order. No ids (the field is unset) means every agent.
 * Throws when a listed agent is missing, e.g. an unpublished or deleted agent doc.
 */
export function listedAgents(agents: PropertyAgent[], ids: string[] | null | undefined): PropertyAgent[] {
  if (!ids || ids.length === 0) return agents
  return ids.map((id) => {
    const agent = agents.find((candidate) => candidate._id === id)
    if (!agent) throw new Error(`Listing agent ${id} is not among the agents (${agents.map((a) => a._id).join(', ')})`)
    return agent
  })
}

/** `tel:` link and display form ("773-988-7898") for a US phone number. Throws on anything else. */
export function phoneLink(phone: string): { href: string; display: string } {
  const digits = phone.replace(/\D/g, '')
  const local = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  if (local.length !== 10) throw new Error(`Unexpected phone number "${phone}"`)
  return { href: `tel:+1${local}`, display: `${local.slice(0, 3)}-${local.slice(3, 6)}-${local.slice(6)}` }
}

/** Ends a sentence without doubling a period an address already has ("2150 N. Seminary Ave."). */
export function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`
}

/** ["1N", "1S"] → "1N & 1S"; ["2N", "2S", "3N"] → "2N, 2S & 3N". */
export function joinAnd(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} & ${items[items.length - 1]}`
}

type ListingFactsSource = {
  statusType: ListingStatusType
  status?: string | null
  price?: string | null
  beds?: string | null
  baths?: string | null
  sqft?: string | null
  floor?: string | null
  exposure?: string | null
  outdoorSpace?: string | null
  parking?: string | null
  hoaMonthly?: number | null
  annualTaxes?: number | null
  mlsNumber?: string | null
}

/** Label/value rows for a unit or standalone listing. Only facts that are set. */
export function listingFactRows(listing: ListingFactsSource): [string, string][] {
  const rows: [string, string][] = []
  const add = (label: string, value: string | null | undefined) => {
    if (value) rows.push([label, value])
  }
  add('Price', formatPrice(listing.price))
  add('Status', listing.status || STATUS_LABEL[listing.statusType])
  add('Bedrooms', listing.beds)
  add('Bathrooms', listing.baths)
  add('Interior', listing.sqft)
  add('Floor', listing.floor)
  add('Exposure', listing.exposure)
  add('Outdoor Space', listing.outdoorSpace)
  add('Parking', listing.parking)
  if (typeof listing.hoaMonthly === 'number') add('HOA', `${formatMoney(listing.hoaMonthly)} / month`)
  if (typeof listing.annualTaxes === 'number') add('Property Taxes', `${formatMoney(listing.annualTaxes)} / year`)
  add('MLS #', listing.mlsNumber)
  return rows
}

/** Mosaic slot for each photo: rows of tall+wide, three small, landscape+small (6-column grid). */
export type MosaicSlot = 'tall' | 'wide' | 'small' | 'landscape' | 'full'

const MOSAIC_ROWS: MosaicSlot[][] = [
  ['tall', 'wide'],
  ['small', 'small', 'small'],
  ['landscape', 'small'],
]

export function mosaicLayout(count: number): MosaicSlot[] {
  const slots: MosaicSlot[] = []
  for (let row = 0; slots.length < count; row++) {
    const template = MOSAIC_ROWS[row % MOSAIC_ROWS.length]
    const remaining = count - slots.length
    if (remaining >= template.length) slots.push(...template)
    else if (remaining === 1) slots.push('full')
    else slots.push('wide', 'tall')
  }
  return slots
}

// =============================================================================
// METADATA
// =============================================================================

/** Cuts text at a word boundary so it fits a meta description. */
export function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  const cut = clean.slice(0, max - 1)
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[,.;:]$/, '')}…`
}

type PropertyMetadataInput = {
  /** The page's own name, used with the site title template when there is no SEO title. */
  name: string
  seo?: SeoFields | null
  /** Plain-text description used when there is no SEO description. */
  description: string
  path: string
  image?: SanityImage | null
  /** Draft preview pages must never be indexed. */
  draft: boolean
}

export function propertyMetadata({ name, seo, description, path, image, draft }: PropertyMetadataInput): Metadata {
  const url = absoluteUrl(path)
  const metaDescription = seo?.description || truncate(description, 160)
  const metadata: Metadata = {
    title: seo?.title ? { absolute: seo.title } : name,
    description: metaDescription,
    alternates: { canonical: url },
    openGraph: {
      type: 'website',
      locale: 'en_US',
      siteName: 'PorterGoldberg Residential',
      url,
      title: seo?.title || `${name} | PorterGoldberg Residential`,
      description: metaDescription,
      images: image?.asset?.url
        ? [{ url: `${image.asset.url}?w=1200&h=630&fit=crop&auto=format`, width: 1200, height: 630, alt: image.alt || name }]
        : undefined,
    },
  }
  // Only override robots in preview: an explicit `robots` key (even undefined) replaces the
  // layout's index/follow defaults.
  if (draft) metadata.robots = { index: false, follow: false, googleBot: { index: false, follow: false } }
  return metadata
}
