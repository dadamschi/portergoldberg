import { client, writeClient } from '@/lib/client'
import {
  LISTING_DRAFT_IDS_QUERY,
  LISTING_EDITOR_BY_ID_QUERY,
  LISTING_EDITOR_LIST_QUERY,
} from '@/lib/queries'
import {
  STATUS_TYPES,
  type EditorImage,
  type ListingEditorDoc,
  type ListingFormValues,
  type ListingStatusType,
  type Representation,
  type SanityCrop,
  type SanityHotspot,
} from '@/lib/listing-editor'

// -----------------------------------------------------------------------------
// Raw document shapes returned by the editor queries
// -----------------------------------------------------------------------------

type RawEditorImage = {
  _key?: string
  asset: { _id: string; url: string } | null
  alt?: string | null
  hotspot?: (SanityHotspot & { _type?: string }) | null
  crop?: (SanityCrop & { _type?: string }) | null
}

type RawListing = {
  _id: string
  _rev: string
  _updatedAt: string
  address?: string | null
  neighborhood?: string | null
  city?: string | null
  price?: string | null
  beds?: string | null
  baths?: string | null
  sqft?: string | null
  status?: string | null
  statusType?: string | null
  brochureUrl?: string | null
  featured?: boolean | null
  isHalcyonProject?: boolean | null
  units?: number | null
  representation?: string | null
  customRepresentationLabel?: string | null
  closingHighlight?: boolean | null
  closingHighlightDetails?: {
    order?: number | null
    highlightText?: string | null
    successStory?: string | null
  } | null
  slug?: string | null
  detailPageEnabled?: boolean | null
  image?: RawEditorImage | null
  gallery?: RawEditorImage[] | null
  detailPage?: {
    overview?: { show?: boolean | null; description?: string | null } | null
    features?: { show?: boolean | null; items?: string[] | null } | null
    gallery?: { show?: boolean | null } | null
    floorPlans?: { show?: boolean | null; images?: RawEditorImage[] | null } | null
    video?: { show?: boolean | null; url?: string | null } | null
    brochure?: { show?: boolean | null } | null
    contact?: { show?: boolean | null } | null
  } | null
}

export type ListingListRow = {
  _id: string
  _updatedAt: string
  address: string | null
  neighborhood: string | null
  statusType: string | null
  detailPageEnabled: boolean | null
  slug: string | null
  thumbUrl: string | null
}

// -----------------------------------------------------------------------------
// Reads
// -----------------------------------------------------------------------------

/** Drafts are invisible to the default perspective, so draft checks use "raw". */
const rawClient = writeClient.withConfig({ perspective: 'raw' })

function toEditorImage(raw: RawEditorImage, path: string): EditorImage {
  if (!raw.asset) throw new Error(`${path} has no asset (reference is broken)`)
  if (!raw._key) throw new Error(`${path} is missing its _key`)
  return {
    _key: raw._key,
    assetId: raw.asset._id,
    url: raw.asset.url,
    alt: raw.alt ?? '',
    hotspot: raw.hotspot ? pickHotspot(raw.hotspot) : undefined,
    crop: raw.crop ? pickCrop(raw.crop) : undefined,
  }
}

function pickHotspot(h: SanityHotspot): SanityHotspot {
  return { x: h.x, y: h.y, height: h.height, width: h.width }
}

function pickCrop(c: SanityCrop): SanityCrop {
  return { top: c.top, bottom: c.bottom, left: c.left, right: c.right }
}

function toStatusType(value: string | null | undefined): ListingStatusType {
  if (!value || !(STATUS_TYPES as readonly string[]).includes(value)) {
    throw new Error(`Listing has an invalid statusType: ${String(value)}`)
  }
  return value as ListingStatusType
}

function toRepresentation(value: string | null | undefined): Representation | '' {
  if (value === undefined || value === null || value === '') return ''
  if (value !== 'buyer' && value !== 'seller') throw new Error(`Invalid representation: ${value}`)
  return value
}

export function rawListingToValues(raw: RawListing): ListingFormValues {
  const dp = raw.detailPage ?? {}
  const imageList = (images: RawEditorImage[] | null | undefined, path: string) =>
    (images ?? []).map((img, i) => toEditorImage(img, `${path}[${i}]`))

  return {
    address: raw.address ?? '',
    neighborhood: raw.neighborhood ?? '',
    city: raw.city ?? '',
    price: raw.price ?? '',
    beds: raw.beds ?? '',
    baths: raw.baths ?? '',
    sqft: raw.sqft ?? '',
    status: raw.status ?? '',
    statusType: toStatusType(raw.statusType),
    brochureUrl: raw.brochureUrl ?? '',
    featured: raw.featured === true,
    isHalcyonProject: raw.isHalcyonProject === true,
    units: raw.units === null || raw.units === undefined ? '' : String(raw.units),
    representation: toRepresentation(raw.representation),
    customRepresentationLabel: raw.customRepresentationLabel ?? '',
    closingHighlight: raw.closingHighlight === true,
    closingHighlightDetails: {
      order:
        raw.closingHighlightDetails?.order === null || raw.closingHighlightDetails?.order === undefined
          ? ''
          : String(raw.closingHighlightDetails.order),
      highlightText: raw.closingHighlightDetails?.highlightText ?? '',
      successStory: raw.closingHighlightDetails?.successStory ?? '',
    },
    slug: raw.slug ?? '',
    detailPageEnabled: raw.detailPageEnabled === true,
    image: raw.image?.asset ? toEditorImage({ ...raw.image, _key: 'main' }, 'image') : null,
    gallery: imageList(raw.gallery, 'gallery'),
    detailPage: {
      overview: {
        show: dp.overview?.show === true,
        description: dp.overview?.description ?? '',
      },
      features: { show: dp.features?.show === true, items: dp.features?.items ?? [] },
      gallery: { show: dp.gallery?.show === true },
      floorPlans: {
        show: dp.floorPlans?.show === true,
        images: imageList(dp.floorPlans?.images, 'detailPage.floorPlans.images'),
      },
      video: { show: dp.video?.show === true, url: dp.video?.url ?? '' },
      brochure: { show: dp.brochure?.show === true },
      contact: { show: dp.contact?.show === true },
    },
  }
}

export async function fetchListingRows(): Promise<{ rows: ListingListRow[]; draftIds: Set<string> }> {
  const [rows, drafts] = await Promise.all([
    client.fetch<ListingListRow[]>(LISTING_EDITOR_LIST_QUERY),
    rawClient.fetch<string[]>(LISTING_DRAFT_IDS_QUERY),
  ])
  return { rows, draftIds: new Set(drafts.map((id) => id.replace(/^drafts\./, ''))) }
}

export async function fetchListingForEditor(
  id: string
): Promise<{ doc: ListingEditorDoc; hasDraft: boolean } | null> {
  const raw = await client.fetch<RawListing | null>(LISTING_EDITOR_BY_ID_QUERY, { id })
  if (!raw) return null
  const draftCount = await rawClient.fetch<number>('count(*[_id == $draftId])', {
    draftId: `drafts.${id}`,
  })
  return {
    doc: { _id: raw._id, _rev: raw._rev, _updatedAt: raw._updatedAt, values: rawListingToValues(raw) },
    hasDraft: draftCount > 0,
  }
}

// -----------------------------------------------------------------------------
// Writes
// -----------------------------------------------------------------------------

type SanityImageValue = {
  _type: 'image'
  _key?: string
  asset: { _type: 'reference'; _ref: string }
  alt: string
  hotspot?: SanityHotspot & { _type: 'sanity.imageHotspot' }
  crop?: SanityCrop & { _type: 'sanity.imageCrop' }
}

function toSanityImage(img: EditorImage, withKey: boolean): SanityImageValue {
  return {
    _type: 'image',
    ...(withKey ? { _key: img._key } : {}),
    asset: { _type: 'reference', _ref: img.assetId },
    alt: img.alt,
    ...(img.hotspot ? { hotspot: { _type: 'sanity.imageHotspot' as const, ...img.hotspot } } : {}),
    ...(img.crop ? { crop: { _type: 'sanity.imageCrop' as const, ...img.crop } } : {}),
  }
}

type SetValue = string | number | boolean | object

/** Key-order independent serialisation for change detection. */
function comparable(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
      return Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y)))
    }
    return v
  })
}

function stripUrls(v: ListingFormValues): ListingFormValues {
  const clean = (img: EditorImage): EditorImage => ({ ...img, url: '' })
  return {
    ...v,
    image: v.image ? clean(v.image) : null,
    gallery: v.gallery.map(clean),
    detailPage: {
      ...v.detailPage,
      floorPlans: { ...v.detailPage.floorPlans, images: v.detailPage.floorPlans.images.map(clean) },
    },
  }
}

type PatchOps = { set: Record<string, SetValue>; unset: string[] }

/** Builds set/unset operations only for top-level fields whose value changed. */
export function buildPatchOps(current: ListingFormValues, next: ListingFormValues): PatchOps {
  const a = stripUrls(current)
  const b = stripUrls(next)
  const set: Record<string, SetValue> = {}
  const unset: string[] = []

  const text = (field: keyof ListingFormValues & string) => {
    const before = a[field] as string
    const after = b[field] as string
    if (before === after) return
    if (after === '') unset.push(field)
    else set[field] = after
  }
  const bool = (field: keyof ListingFormValues & string) => {
    if (a[field] !== b[field]) set[field] = b[field] as boolean
  }

  ;(['address', 'neighborhood', 'city', 'price', 'beds', 'baths', 'sqft', 'status', 'brochureUrl', 'customRepresentationLabel', 'representation'] as const).forEach(text)
  if (a.statusType !== b.statusType) set.statusType = b.statusType
  ;(['featured', 'isHalcyonProject', 'closingHighlight', 'detailPageEnabled'] as const).forEach(bool)

  if (a.units !== b.units) {
    if (b.units === '') unset.push('units')
    else set.units = Number(b.units)
  }

  if (comparable(a.closingHighlightDetails) !== comparable(b.closingHighlightDetails)) {
    const d = b.closingHighlightDetails
    const empty = d.order === '' && d.highlightText === '' && d.successStory === ''
    if (empty) unset.push('closingHighlightDetails')
    else {
      set.closingHighlightDetails = {
        ...(d.order !== '' ? { order: Number(d.order) } : {}),
        ...(d.highlightText !== '' ? { highlightText: d.highlightText } : {}),
        ...(d.successStory !== '' ? { successStory: d.successStory } : {}),
      }
    }
  }

  if (a.slug !== b.slug) {
    if (b.slug === '') unset.push('slug')
    else set.slug = { _type: 'slug', current: b.slug }
  }

  if (comparable(a.image) !== comparable(b.image)) {
    if (b.image === null) unset.push('image')
    else set.image = toSanityImage(b.image, false)
  }

  if (comparable(a.gallery) !== comparable(b.gallery)) {
    if (b.gallery.length === 0) unset.push('gallery')
    else set.gallery = b.gallery.map((img) => toSanityImage(img, true))
  }

  if (comparable(a.detailPage) !== comparable(b.detailPage)) {
    const dp = b.detailPage
    set.detailPage = {
      overview: {
        show: dp.overview.show,
        ...(dp.overview.description !== '' ? { description: dp.overview.description } : {}),
      },
      features: { show: dp.features.show, items: dp.features.items },
      gallery: { show: dp.gallery.show },
      floorPlans: {
        show: dp.floorPlans.show,
        images: dp.floorPlans.images.map((img) => toSanityImage(img, true)),
      },
      video: { show: dp.video.show, ...(dp.video.url !== '' ? { url: dp.video.url } : {}) },
      brochure: { show: dp.brochure.show },
      contact: { show: dp.contact.show },
    }
  }

  return { set, unset }
}

/**
 * Patches the published document. Uses ifRevisionId so edits made elsewhere
 * since the form loaded are never silently overwritten.
 */
export async function saveListingValues(
  id: string,
  rev: string,
  next: ListingFormValues
): Promise<{ doc: ListingEditorDoc; previousSlug: string; changed: string[] }> {
  const existing = await fetchListingForEditor(id)
  if (!existing) throw new Error('Listing not found')
  if (existing.doc._rev !== rev) {
    throw new Error('This listing was changed somewhere else since you opened it. Reload the page and try again.')
  }

  const ops = buildPatchOps(existing.doc.values, next)
  const changed = [...Object.keys(ops.set), ...ops.unset]
  if (changed.length > 0) {
    let patch = writeClient.patch(id).ifRevisionId(rev)
    if (Object.keys(ops.set).length > 0) patch = patch.set(ops.set)
    if (ops.unset.length > 0) patch = patch.unset(ops.unset)
    await patch.commit()
  }

  const fresh = await fetchListingForEditor(id)
  if (!fresh) throw new Error('Listing disappeared after save')
  return { doc: fresh.doc, previousSlug: existing.doc.values.slug, changed }
}

/**
 * New listings are created as "sold" with no soldOrder, featured false and
 * isHalcyonProject false, so they match no public query until the editor
 * changes them deliberately.
 */
export async function createHiddenListing(): Promise<string> {
  const created = await writeClient.create({
    _type: 'listing',
    address: 'New listing',
    city: 'Chicago',
    statusType: 'sold',
    featured: false,
    isHalcyonProject: false,
    detailPageEnabled: false,
  })
  return created._id
}
