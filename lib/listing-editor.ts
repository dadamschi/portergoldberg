/**
 * Shared types and validation for the internal listing editor (/client/listings).
 * Used by both the client form and the server actions.
 */

export const STATUS_TYPES = ['active', 'coming', 'underContract', 'sold'] as const
export type ListingStatusType = (typeof STATUS_TYPES)[number]

export const STATUS_TYPE_LABELS: Record<ListingStatusType, string> = {
  active: 'Active',
  coming: 'Coming Soon',
  underContract: 'Under Contract',
  sold: 'Sold',
}

export type Representation = 'buyer' | 'seller'

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024
export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
] as const

export type SanityHotspot = { x: number; y: number; height: number; width: number }
export type SanityCrop = { top: number; bottom: number; left: number; right: number }

/** An image as edited in the form. `assetId` is the Sanity asset document id. */
export type EditorImage = {
  _key: string
  assetId: string
  /** Preview URL only; never persisted */
  url: string
  alt: string
  hotspot?: SanityHotspot
  crop?: SanityCrop
}

export type ListingFormValues = {
  address: string
  neighborhood: string
  city: string
  price: string
  beds: string
  baths: string
  sqft: string
  status: string
  statusType: ListingStatusType
  brochureUrl: string
  featured: boolean
  isHalcyonProject: boolean
  /** Numeric text; empty means unset */
  units: string
  representation: Representation | ''
  customRepresentationLabel: string
  closingHighlight: boolean
  closingHighlightDetails: {
    /** Numeric text */
    order: string
    highlightText: string
    successStory: string
  }
  slug: string
  detailPageEnabled: boolean
  image: EditorImage | null
  gallery: EditorImage[]
  detailPage: {
    overview: { show: boolean; description: string }
    features: { show: boolean; items: string[] }
    gallery: { show: boolean }
    floorPlans: { show: boolean; images: EditorImage[] }
    video: { show: boolean; url: string }
    brochure: { show: boolean }
    contact: { show: boolean }
  }
}

export type ListingEditorDoc = {
  _id: string
  _rev: string
  _updatedAt: string
  values: ListingFormValues
}

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96)
}

export type VideoEmbed = { provider: 'youtube' | 'vimeo'; id: string; embedUrl: string }

/** Returns null when the URL is not a recognised YouTube or Vimeo video URL. */
export function parseVideoUrl(raw: string): VideoEmbed | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  const host = url.hostname.replace(/^(www|m)\./, '')

  if (host === 'youtu.be') {
    const id = url.pathname.slice(1)
    return /^[\w-]{11}$/.test(id)
      ? { provider: 'youtube', id, embedUrl: `https://www.youtube.com/embed/${id}` }
      : null
  }
  if (host === 'youtube.com') {
    const fromWatch = url.pathname === '/watch' ? url.searchParams.get('v') : null
    const fromPath = /^\/(embed|shorts)\/([\w-]{11})$/.exec(url.pathname)?.[2] ?? null
    const id = fromWatch ?? fromPath
    return id && /^[\w-]{11}$/.test(id)
      ? { provider: 'youtube', id, embedUrl: `https://www.youtube.com/embed/${id}` }
      : null
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = /^(?:\/video)?\/(\d+)/.exec(url.pathname)?.[1]
    return id
      ? { provider: 'vimeo', id, embedUrl: `https://player.vimeo.com/video/${id}` }
      : null
  }
  return null
}

// -----------------------------------------------------------------------------
// Runtime validation (server side). Throws on the first problem.
// -----------------------------------------------------------------------------

type UnknownRecord = Record<string, unknown>

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function reqRecord(value: unknown, path: string): UnknownRecord {
  if (!isRecord(value)) throw new Error(`${path} must be an object`)
  return value
}

function reqString(value: unknown, path: string, maxLength = 500): string {
  if (typeof value !== 'string') throw new Error(`${path} must be a string`)
  if (value.length > maxLength) throw new Error(`${path} must be at most ${maxLength} characters`)
  return value.trim()
}

function reqBool(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${path} must be true or false`)
  return value
}

function reqArray(value: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${path} must be a list`)
  if (value.length > max) throw new Error(`${path} can have at most ${max} items`)
  return value
}

function numericText(value: string, path: string): string {
  if (value === '') return ''
  if (!/^\d+(\.\d+)?$/.test(value)) throw new Error(`${path} must be a non-negative number`)
  return value
}

function optionalHotspot(value: unknown, path: string): SanityHotspot | undefined {
  if (value === undefined || value === null) return undefined
  const r = reqRecord(value, path)
  const { x, y, height, width } = r
  if ([x, y, height, width].some((n) => typeof n !== 'number' || !Number.isFinite(n))) {
    throw new Error(`${path} is malformed`)
  }
  return { x: x as number, y: y as number, height: height as number, width: width as number }
}

function optionalCrop(value: unknown, path: string): SanityCrop | undefined {
  if (value === undefined || value === null) return undefined
  const r = reqRecord(value, path)
  const { top, bottom, left, right } = r
  if ([top, bottom, left, right].some((n) => typeof n !== 'number' || !Number.isFinite(n))) {
    throw new Error(`${path} is malformed`)
  }
  return { top: top as number, bottom: bottom as number, left: left as number, right: right as number }
}

function parseImage(value: unknown, path: string, requireAlt: boolean): EditorImage {
  const r = reqRecord(value, path)
  const assetId = reqString(r.assetId, `${path}.assetId`, 200)
  if (!/^image-[A-Za-z0-9]+-\d+x\d+-[a-z0-9]+$/.test(assetId)) {
    throw new Error(`${path}.assetId is not a valid Sanity image asset id`)
  }
  const alt = reqString(r.alt, `${path}.alt`, 300)
  if (requireAlt && alt.length === 0) throw new Error(`${path}: alt text is required`)
  const key = reqString(r._key, `${path}._key`, 64)
  if (key.length === 0) throw new Error(`${path}._key is required`)
  return {
    _key: key,
    assetId,
    url: typeof r.url === 'string' ? r.url : '',
    alt,
    hotspot: optionalHotspot(r.hotspot, `${path}.hotspot`),
    crop: optionalCrop(r.crop, `${path}.crop`),
  }
}

function parseImageList(value: unknown, path: string): EditorImage[] {
  const items = reqArray(value, path, 100).map((item, i) => parseImage(item, `${path}[${i}]`, true))
  const keys = new Set(items.map((i) => i._key))
  if (keys.size !== items.length) throw new Error(`${path} has duplicate keys`)
  return items
}

function reqUrl(value: string, path: string): string {
  if (value === '') return ''
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error(`${path} must be a valid URL`)
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`${path} must start with http:// or https://`)
  }
  return value
}

export function parseListingFormValues(raw: unknown): ListingFormValues {
  const r = reqRecord(raw, 'form')

  const statusType = reqString(r.statusType, 'Status type', 40)
  if (!(STATUS_TYPES as readonly string[]).includes(statusType)) {
    throw new Error(`Status type must be one of: ${STATUS_TYPES.join(', ')}`)
  }

  const representation = reqString(r.representation, 'Representation', 20)
  if (representation !== '' && representation !== 'buyer' && representation !== 'seller') {
    throw new Error('Representation must be buyer or seller')
  }

  const highlight = reqRecord(r.closingHighlightDetails, 'closingHighlightDetails')
  const closingHighlight = reqBool(r.closingHighlight, 'Closing highlight')
  const details = {
    order: numericText(reqString(highlight.order, 'Highlight order', 10), 'Highlight order'),
    highlightText: reqString(highlight.highlightText, 'Highlight text', 200),
    successStory: reqString(highlight.successStory, 'Success story', 5000),
  }
  if (closingHighlight) {
    if (statusType !== 'sold') throw new Error('Closing highlights can only be used on sold listings')
    if (representation === '') {
      throw new Error('Set "Represented" before featuring this property in Closing Highlights')
    }
    if (details.order === '') throw new Error('Order is required for Closing Highlights')
  }

  const slug = reqString(r.slug, 'Slug', 96)
  if (slug !== '' && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
    throw new Error('Slug may only contain lowercase letters, numbers and single hyphens')
  }
  const detailPageEnabled = reqBool(r.detailPageEnabled, 'Detail page enabled')
  if (detailPageEnabled && slug === '') {
    throw new Error('Set a slug before enabling the detail page')
  }

  const dp = reqRecord(r.detailPage, 'detailPage')
  const overview = reqRecord(dp.overview, 'detailPage.overview')
  const features = reqRecord(dp.features, 'detailPage.features')
  const gallerySection = reqRecord(dp.gallery, 'detailPage.gallery')
  const floorPlans = reqRecord(dp.floorPlans, 'detailPage.floorPlans')
  const video = reqRecord(dp.video, 'detailPage.video')
  const brochure = reqRecord(dp.brochure, 'detailPage.brochure')
  const contact = reqRecord(dp.contact, 'detailPage.contact')

  const featureItems = reqArray(features.items, 'Features', 100).map((item, i) =>
    reqString(item, `Feature ${i + 1}`, 300)
  ).filter((item) => item !== '')
  const videoUrl = reqString(video.url, 'Video URL', 500)
  if (videoUrl !== '' && !parseVideoUrl(videoUrl)) {
    throw new Error('Video URL must be a YouTube or Vimeo video link (https)')
  }

  const brochureUrl = reqUrl(reqString(r.brochureUrl, 'Brochure URL', 1000), 'Brochure URL')
  const brochureShow = reqBool(brochure.show, 'Brochure show')
  if (brochureShow && brochureUrl === '') {
    throw new Error('Add a Brochure URL before showing the brochure section')
  }
  const videoShow = reqBool(video.show, 'Video show')
  if (videoShow && videoUrl === '') throw new Error('Add a video URL before showing the video section')

  const image = r.image === null || r.image === undefined ? null : parseImage(r.image, 'Main photo', false)
  const gallery = parseImageList(r.gallery, 'Gallery')
  const floorPlanImages = parseImageList(floorPlans.images, 'Floor plans')

  const address = reqString(r.address, 'Address', 200)
  if (address === '') throw new Error('Address is required')

  return {
    address,
    neighborhood: reqString(r.neighborhood, 'Neighborhood', 200),
    city: reqString(r.city, 'City', 200),
    price: reqString(r.price, 'Price', 100),
    beds: reqString(r.beds, 'Bedrooms', 50),
    baths: reqString(r.baths, 'Bathrooms', 50),
    sqft: reqString(r.sqft, 'Square feet', 50),
    status: reqString(r.status, 'Status label', 200),
    statusType: statusType as ListingStatusType,
    brochureUrl,
    featured: reqBool(r.featured, 'Featured'),
    isHalcyonProject: reqBool(r.isHalcyonProject, 'Halcyon project'),
    units: numericText(reqString(r.units, 'Units', 10), 'Units'),
    representation,
    customRepresentationLabel: reqString(r.customRepresentationLabel, 'Custom representation label', 200),
    closingHighlight,
    closingHighlightDetails: details,
    slug,
    detailPageEnabled,
    image,
    gallery,
    detailPage: {
      overview: {
        show: reqBool(overview.show, 'Overview show'),
        description: reqString(overview.description, 'Overview description', 10000),
      },
      features: { show: reqBool(features.show, 'Features show'), items: featureItems },
      gallery: { show: reqBool(gallerySection.show, 'Gallery show') },
      floorPlans: { show: reqBool(floorPlans.show, 'Floor plans show'), images: floorPlanImages },
      video: { show: videoShow, url: videoUrl },
      brochure: { show: brochureShow },
      contact: { show: reqBool(contact.show, 'Contact show') },
    },
  }
}
