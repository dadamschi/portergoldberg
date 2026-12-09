import { writeClient } from '@/lib/client'
import {
  LISTING_DRAFT_IDS_QUERY,
  LISTING_EDITOR_AGENTS_QUERY,
  LISTING_EDITOR_BY_ID_QUERY,
  LISTING_EDITOR_LIST_QUERY,
} from '@/lib/queries'
import {
  LEGEND_COLORS,
  STATUS_TYPES,
  normalizeValues,
  type AgentOption,
  type EditorFile,
  type EditorImage,
  type LabelValueRow,
  type ListingEditorDoc,
  type ListingFormValues,
  type ListingStatusType,
  type Representation,
  type SanityCrop,
  type SanityHotspot,
  type UnitRow,
} from '@/lib/listing-editor'
import { isPropertyUnitStatus, parseHiddenSections } from '@/lib/property-sections'
import type { PropertyLegendColor } from '@/types'

// -----------------------------------------------------------------------------
// Raw document shapes returned by LISTING_EDITOR_BY_ID_QUERY
// -----------------------------------------------------------------------------

type Maybe<T> = T | null | undefined

type RawImage = {
  _key?: Maybe<string>
  asset: Maybe<{ _id: string; url: string }>
  alt?: Maybe<string>
  label?: Maybe<string>
  caption?: Maybe<string>
  credit?: Maybe<string>
  hotspot?: Maybe<SanityHotspot & { _type?: string }>
  crop?: Maybe<SanityCrop & { _type?: string }>
}

type RawLabelValue = { _key: string; label?: Maybe<string>; value?: Maybe<string> }

type RawUnit = {
  _key: string
  name?: Maybe<string>
  residenceType?: Maybe<string>
  summary?: Maybe<string>
  hidden?: Maybe<boolean>
  status?: Maybe<string>
  price?: Maybe<string>
  beds?: Maybe<string>
  baths?: Maybe<string>
  interiorSqft?: Maybe<string>
  outdoorSqft?: Maybe<string>
  level?: Maybe<string>
  floorPlan?: Maybe<RawImage>
  floorPlans?: Maybe<RawImage[]>
  photos?: Maybe<RawImage[]>
  dimensions?: Maybe<{ _key: string; room?: Maybe<string>; size?: Maybe<string> }[]>
}

type RawPropertySite = {
  enabled?: Maybe<boolean>
  hiddenSections?: Maybe<string[]>
  heroImage?: Maybe<RawImage>
  postalCode?: Maybe<string>
  tagline?: Maybe<string>
  deliveryDate?: Maybe<string>
  facts?: Maybe<RawLabelValue[]>
  seoDescription?: Maybe<string>
  introHeading?: Maybe<string>
  introParagraphs?: Maybe<string[]>
  glance?: Maybe<RawLabelValue[]>
  residencesHeading?: Maybe<string>
  residencesIntro?: Maybe<string>
  residenceTypes?: Maybe<{ _key: string; name?: Maybe<string>; summary?: Maybe<string>; highlights?: Maybe<string[]> }[]>
  units?: Maybe<RawUnit[]>
  floorPlanNote?: Maybe<string>
  featureGroups?: Maybe<{ _key: string; title?: Maybe<string>; items?: Maybe<string[]> }[]>
  galleryHeading?: Maybe<string>
  galleryIntro?: Maybe<string>
  gallery?: Maybe<RawImage[]>
  galleryNote?: Maybe<string>
  locationHeading?: Maybe<string>
  locationIntro?: Maybe<string>
  mapImage?: Maybe<RawImage>
  legendGroups?: Maybe<{ _key: string; title?: Maybe<string>; color?: Maybe<string>; places?: Maybe<string[]> }[]>
  developerName?: Maybe<string>
  developerBio?: Maybe<string[]>
  developerQuote?: Maybe<string>
  developerQuoteAttribution?: Maybe<string>
  showDeveloperGallery?: Maybe<boolean>
  agents?: Maybe<{ _key: string; agentId: Maybe<string> }[]>
  legalDisclaimer?: Maybe<string>
}

type RawListing = {
  _id: string
  _rev: string
  _updatedAt: string
  address?: Maybe<string>
  neighborhood?: Maybe<string>
  city?: Maybe<string>
  price?: Maybe<string>
  beds?: Maybe<string>
  baths?: Maybe<string>
  sqft?: Maybe<string>
  status?: Maybe<string>
  statusType?: Maybe<string>
  brochureUrl?: Maybe<string>
  featured?: Maybe<boolean>
  isHalcyonProject?: Maybe<boolean>
  units?: Maybe<number>
  representation?: Maybe<string>
  customRepresentationLabel?: Maybe<string>
  closingHighlight?: Maybe<boolean>
  closingHighlightDetails?: Maybe<{ order?: Maybe<number>; highlightText?: Maybe<string>; successStory?: Maybe<string> }>
  image?: Maybe<RawImage>
  slug?: Maybe<string>
  propertySite?: Maybe<RawPropertySite>
  brochure?: Maybe<{
    pages?: Maybe<RawImage[]>
    pdf?: Maybe<{ _id: string; url: string; originalFilename?: Maybe<string> }>
    description?: Maybe<string>
  }>
}

export type ListingListRow = {
  _id: string
  _updatedAt: string
  address: string | null
  neighborhood: string | null
  statusType: string | null
  propertySiteEnabled: boolean
  slug: string | null
  thumbUrl: string | null
}

// -----------------------------------------------------------------------------
// Reads (always the write client: no CDN, and drafts need the raw perspective)
// -----------------------------------------------------------------------------

const rawClient = writeClient.withConfig({ perspective: 'raw' })

const s = (value: Maybe<string>) => value ?? ''
const strings = (value: Maybe<string[]>) => value ?? []

function pickHotspot(h: SanityHotspot): SanityHotspot {
  return { x: h.x, y: h.y, height: h.height, width: h.width }
}

function pickCrop(c: SanityCrop): SanityCrop {
  return { top: c.top, bottom: c.bottom, left: c.left, right: c.right }
}

function toEditorImage(raw: RawImage, key: string): EditorImage {
  if (!raw.asset) throw new Error(`Image ${key} has no asset (broken reference)`)
  return {
    _key: key,
    assetId: raw.asset._id,
    url: raw.asset.url,
    alt: s(raw.alt),
    label: s(raw.label),
    caption: s(raw.caption),
    credit: s(raw.credit),
    hotspot: raw.hotspot ? pickHotspot(raw.hotspot) : undefined,
    crop: raw.crop ? pickCrop(raw.crop) : undefined,
  }
}

/** A single image field without an asset is empty in Studio, so it is empty here too. */
function singleImage(raw: Maybe<RawImage>, key: string): EditorImage | null {
  return raw?.asset ? toEditorImage(raw, key) : null
}

function imageList(raw: Maybe<RawImage[]>, path: string): EditorImage[] {
  return (raw ?? []).map((img, i) => {
    if (!img._key) throw new Error(`${path}[${i}] is missing its _key`)
    if (!img.asset) throw new Error(`${path}[${i}] has no image. Remove the empty item in Studio first.`)
    return toEditorImage(img, img._key)
  })
}

function labelValueRows(raw: Maybe<RawLabelValue[]>): LabelValueRow[] {
  return (raw ?? []).map((r) => ({ _key: r._key, label: s(r.label), value: s(r.value) }))
}

function toStatusType(value: Maybe<string>): ListingStatusType {
  if (!value || !(STATUS_TYPES as readonly string[]).includes(value)) {
    throw new Error(`Listing has an invalid statusType: ${String(value)}`)
  }
  return value as ListingStatusType
}

function toRepresentation(value: Maybe<string>): Representation | '' {
  if (!value) return ''
  if (value !== 'buyer' && value !== 'seller') throw new Error(`Invalid representation: ${value}`)
  return value
}

function toUnitRow(raw: RawUnit, i: number): UnitRow {
  const path = `propertySite.units[${i}]`
  const status = s(raw.status)
  if (status !== '' && !isPropertyUnitStatus(status)) throw new Error(`${path} has an invalid status: ${status}`)
  return {
    _key: raw._key,
    name: s(raw.name),
    residenceType: s(raw.residenceType),
    summary: s(raw.summary),
    hidden: raw.hidden === true,
    status,
    price: s(raw.price),
    beds: s(raw.beds),
    baths: s(raw.baths),
    interiorSqft: s(raw.interiorSqft),
    outdoorSqft: s(raw.outdoorSqft),
    level: s(raw.level),
    floorPlan: singleImage(raw.floorPlan, `${raw._key}-plan`),
    floorPlans: imageList(raw.floorPlans, `${path}.floorPlans`),
    photos: imageList(raw.photos, `${path}.photos`),
    dimensions: (raw.dimensions ?? []).map((d) => ({ _key: d._key, room: s(d.room), size: s(d.size) })),
  }
}

function toLegendColor(value: Maybe<string>): PropertyLegendColor | '' {
  if (!value) return ''
  const color = LEGEND_COLORS.find((c) => c === value)
  if (!color) throw new Error(`Invalid map legend color: ${value}`)
  return color
}

export function rawListingToValues(raw: RawListing): ListingFormValues {
  const site = raw.propertySite ?? {}
  const brochure = raw.brochure ?? {}
  return {
    address: s(raw.address),
    neighborhood: s(raw.neighborhood),
    city: s(raw.city),
    price: s(raw.price),
    beds: s(raw.beds),
    baths: s(raw.baths),
    sqft: s(raw.sqft),
    status: s(raw.status),
    statusType: toStatusType(raw.statusType),
    brochureUrl: s(raw.brochureUrl),
    featured: raw.featured === true,
    isHalcyonProject: raw.isHalcyonProject === true,
    units: raw.units === null || raw.units === undefined ? '' : String(raw.units),
    representation: toRepresentation(raw.representation),
    customRepresentationLabel: s(raw.customRepresentationLabel),
    closingHighlight: raw.closingHighlight === true,
    closingHighlightDetails: {
      order:
        raw.closingHighlightDetails?.order === null || raw.closingHighlightDetails?.order === undefined
          ? ''
          : String(raw.closingHighlightDetails.order),
      highlightText: s(raw.closingHighlightDetails?.highlightText),
      successStory: s(raw.closingHighlightDetails?.successStory),
    },
    image: singleImage(raw.image, 'main'),
    slug: s(raw.slug),
    propertySite: {
      enabled: site.enabled === true,
      hiddenSections: parseHiddenSections(site.hiddenSections, `Listing ${raw._id}`),
      heroImage: singleImage(site.heroImage, 'hero'),
      postalCode: s(site.postalCode),
      tagline: s(site.tagline),
      deliveryDate: s(site.deliveryDate),
      facts: labelValueRows(site.facts),
      seoDescription: s(site.seoDescription),
      introHeading: s(site.introHeading),
      introParagraphs: strings(site.introParagraphs),
      glance: labelValueRows(site.glance),
      residencesHeading: s(site.residencesHeading),
      residencesIntro: s(site.residencesIntro),
      residenceTypes: (site.residenceTypes ?? []).map((r) => ({
        _key: r._key,
        name: s(r.name),
        summary: s(r.summary),
        highlights: strings(r.highlights),
      })),
      units: (site.units ?? []).map(toUnitRow),
      floorPlanNote: s(site.floorPlanNote),
      featureGroups: (site.featureGroups ?? []).map((g) => ({ _key: g._key, title: s(g.title), items: strings(g.items) })),
      galleryHeading: s(site.galleryHeading),
      galleryIntro: s(site.galleryIntro),
      gallery: imageList(site.gallery, 'propertySite.gallery'),
      galleryNote: s(site.galleryNote),
      locationHeading: s(site.locationHeading),
      locationIntro: s(site.locationIntro),
      mapImage: singleImage(site.mapImage, 'map'),
      legendGroups: (site.legendGroups ?? []).map((g) => ({
        _key: g._key,
        title: s(g.title),
        color: toLegendColor(g.color),
        places: strings(g.places),
      })),
      developerName: s(site.developerName),
      developerBio: strings(site.developerBio),
      developerQuote: s(site.developerQuote),
      developerQuoteAttribution: s(site.developerQuoteAttribution),
      showDeveloperGallery: site.showDeveloperGallery === true,
      agents: (site.agents ?? []).map((a, i) => {
        if (!a.agentId) throw new Error(`propertySite.agents[${i}] is not a reference`)
        return { _key: a._key, agentId: a.agentId }
      }),
      legalDisclaimer: s(site.legalDisclaimer),
    },
    brochure: {
      pages: imageList(brochure.pages, 'brochure.pages'),
      pdf: brochure.pdf
        ? { assetId: brochure.pdf._id, url: brochure.pdf.url, filename: s(brochure.pdf.originalFilename) }
        : null,
      description: s(brochure.description),
    },
  }
}

export async function fetchListingRows(): Promise<{ rows: ListingListRow[]; draftIds: Set<string> }> {
  const [rows, drafts] = await Promise.all([
    writeClient.fetch<ListingListRow[]>(LISTING_EDITOR_LIST_QUERY),
    rawClient.fetch<string[]>(LISTING_DRAFT_IDS_QUERY),
  ])
  return { rows, draftIds: new Set(drafts.map((id) => id.replace(/^drafts\./, ''))) }
}

export async function fetchAgentOptions(): Promise<AgentOption[]> {
  return writeClient.fetch<AgentOption[]>(LISTING_EDITOR_AGENTS_QUERY)
}

export async function fetchListingForEditor(id: string): Promise<{ doc: ListingEditorDoc; hasDraft: boolean } | null> {
  const raw = await writeClient.fetch<RawListing | null>(LISTING_EDITOR_BY_ID_QUERY, { id })
  if (!raw) return null
  const draftCount = await rawClient.fetch<number>('count(*[_id == $draftId])', { draftId: `drafts.${id}` })
  return {
    doc: { _id: raw._id, _rev: raw._rev, _updatedAt: raw._updatedAt, values: rawListingToValues(raw) },
    hasDraft: draftCount > 0,
  }
}

// -----------------------------------------------------------------------------
// Values -> stored Sanity values, per managed field path
// -----------------------------------------------------------------------------

type ImageTextField = 'label' | 'caption' | 'credit'

type SanityImageValue = {
  _type: 'image'
  _key?: string
  asset: { _type: 'reference'; _ref: string }
  alt?: string
  label?: string
  caption?: string
  credit?: string
  hotspot?: SanityHotspot & { _type: 'sanity.imageHotspot' }
  crop?: SanityCrop & { _type: 'sanity.imageCrop' }
}

/** Which extra text fields each image location stores (from listingPropertySite.js / listing.js). */
const IMAGE_TEXT_FIELDS = {
  main: [],
  hero: ['label'],
  floorPlan: [],
  unitPlan: ['label'],
  unitPhoto: ['caption'],
  gallery: ['caption'],
  map: ['credit'],
  brochurePage: [],
} as const satisfies Record<string, readonly ImageTextField[]>

function toSanityImage(img: EditorImage, fields: readonly ImageTextField[], withKey: boolean): SanityImageValue {
  const value: SanityImageValue = {
    _type: 'image',
    ...(withKey ? { _key: img._key } : {}),
    asset: { _type: 'reference', _ref: img.assetId },
    ...(img.alt !== '' ? { alt: img.alt } : {}),
    ...(img.hotspot ? { hotspot: { _type: 'sanity.imageHotspot' as const, ...img.hotspot } } : {}),
    ...(img.crop ? { crop: { _type: 'sanity.imageCrop' as const, ...img.crop } } : {}),
  }
  for (const field of fields) {
    if (img[field] !== '') value[field] = img[field]
  }
  return value
}

/** JSON-compatible stored value; `undefined` means the field is unset. */
type StoredValue = string | number | boolean | object | undefined

const text = (value: string): StoredValue => (value === '' ? undefined : value)
const listOrUnset = <T,>(items: T[]): StoredValue => (items.length === 0 ? undefined : items)
const imageOrUnset = (img: EditorImage | null, fields: readonly ImageTextField[]): StoredValue =>
  img ? toSanityImage(img, fields, false) : undefined
const imagesOrUnset = (imgs: EditorImage[], fields: readonly ImageTextField[]): StoredValue =>
  listOrUnset(imgs.map((img) => toSanityImage(img, fields, true)))
const labelValuesOrUnset = (rows: LabelValueRow[]): StoredValue =>
  listOrUnset(rows.map((r) => ({ _type: 'labelValue', _key: r._key, label: r.label, value: r.value })))

function compact(obj: Record<string, StoredValue>): Record<string, StoredValue> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined))
}

function unitValue(u: UnitRow): object {
  return compact({
    _type: 'propertyUnit',
    _key: u._key,
    name: text(u.name),
    residenceType: text(u.residenceType),
    summary: text(u.summary),
    hidden: u.hidden ? true : undefined,
    status: text(u.status),
    price: text(u.price),
    beds: text(u.beds),
    baths: text(u.baths),
    interiorSqft: text(u.interiorSqft),
    outdoorSqft: text(u.outdoorSqft),
    level: text(u.level),
    floorPlan: imageOrUnset(u.floorPlan, IMAGE_TEXT_FIELDS.floorPlan),
    floorPlans: imagesOrUnset(u.floorPlans, IMAGE_TEXT_FIELDS.unitPlan),
    photos: imagesOrUnset(u.photos, IMAGE_TEXT_FIELDS.unitPhoto),
    dimensions: listOrUnset(u.dimensions.map((d) => ({ _type: 'roomDimension', _key: d._key, room: d.room, size: d.size }))),
  })
}

function fileOrUnset(pdf: EditorFile | null): StoredValue {
  return pdf ? { _type: 'file', asset: { _type: 'reference', _ref: pdf.assetId } } : undefined
}

/** Every field the editor manages, keyed by patch path. Fields not listed here are never touched. */
function storedFields(v: ListingFormValues): Record<string, StoredValue> {
  const site = v.propertySite
  const d = v.closingHighlightDetails
  const highlightEmpty = d.order === '' && d.highlightText === '' && d.successStory === ''
  return {
    address: text(v.address),
    neighborhood: text(v.neighborhood),
    city: text(v.city),
    price: text(v.price),
    beds: text(v.beds),
    baths: text(v.baths),
    sqft: text(v.sqft),
    status: text(v.status),
    statusType: v.statusType,
    brochureUrl: text(v.brochureUrl),
    featured: v.featured,
    isHalcyonProject: v.isHalcyonProject,
    units: v.units === '' ? undefined : Number(v.units),
    representation: text(v.representation),
    customRepresentationLabel: text(v.customRepresentationLabel),
    closingHighlight: v.closingHighlight,
    closingHighlightDetails: highlightEmpty
      ? undefined
      : compact({
          order: d.order === '' ? undefined : Number(d.order),
          highlightText: text(d.highlightText),
          successStory: text(d.successStory),
        }),
    image: imageOrUnset(v.image, IMAGE_TEXT_FIELDS.main),
    slug: v.slug === '' ? undefined : { _type: 'slug', current: v.slug },

    'propertySite.enabled': site.enabled,
    'propertySite.hiddenSections': listOrUnset(site.hiddenSections),
    'propertySite.heroImage': imageOrUnset(site.heroImage, IMAGE_TEXT_FIELDS.hero),
    'propertySite.postalCode': text(site.postalCode),
    'propertySite.tagline': text(site.tagline),
    'propertySite.deliveryDate': text(site.deliveryDate),
    'propertySite.facts': labelValuesOrUnset(site.facts),
    'propertySite.seoDescription': text(site.seoDescription),
    'propertySite.introHeading': text(site.introHeading),
    'propertySite.introParagraphs': listOrUnset(site.introParagraphs),
    'propertySite.glance': labelValuesOrUnset(site.glance),
    'propertySite.residencesHeading': text(site.residencesHeading),
    'propertySite.residencesIntro': text(site.residencesIntro),
    'propertySite.residenceTypes': listOrUnset(
      site.residenceTypes.map((r) =>
        compact({ _type: 'residenceType', _key: r._key, name: r.name, summary: text(r.summary), highlights: listOrUnset(r.highlights) })
      )
    ),
    'propertySite.units': listOrUnset(site.units.map(unitValue)),
    'propertySite.floorPlanNote': text(site.floorPlanNote),
    'propertySite.featureGroups': listOrUnset(
      site.featureGroups.map((g) => compact({ _type: 'featureGroup', _key: g._key, title: g.title, items: listOrUnset(g.items) }))
    ),
    'propertySite.galleryHeading': text(site.galleryHeading),
    'propertySite.galleryIntro': text(site.galleryIntro),
    'propertySite.gallery': imagesOrUnset(site.gallery, IMAGE_TEXT_FIELDS.gallery),
    'propertySite.galleryNote': text(site.galleryNote),
    'propertySite.locationHeading': text(site.locationHeading),
    'propertySite.locationIntro': text(site.locationIntro),
    'propertySite.mapImage': imageOrUnset(site.mapImage, IMAGE_TEXT_FIELDS.map),
    'propertySite.legendGroups': listOrUnset(
      site.legendGroups.map((g) =>
        compact({ _type: 'legendGroup', _key: g._key, title: g.title, color: text(g.color), places: listOrUnset(g.places) })
      )
    ),
    'propertySite.developerName': text(site.developerName),
    'propertySite.developerBio': listOrUnset(site.developerBio),
    'propertySite.developerQuote': text(site.developerQuote),
    'propertySite.developerQuoteAttribution': text(site.developerQuoteAttribution),
    'propertySite.showDeveloperGallery': site.showDeveloperGallery,
    'propertySite.agents': listOrUnset(site.agents.map((a) => ({ _type: 'reference', _key: a._key, _ref: a.agentId }))),
    'propertySite.legalDisclaimer': text(site.legalDisclaimer),

    'brochure.pages': imagesOrUnset(v.brochure.pages, IMAGE_TEXT_FIELDS.brochurePage),
    'brochure.pdfFile': fileOrUnset(v.brochure.pdf),
    'brochure.description': text(v.brochure.description),
  }
}

/** Key-order independent serialisation for change detection. */
function comparable(value: StoredValue): string {
  return JSON.stringify(value ?? null, (_key, v: unknown) => {
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
      return Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y)))
    }
    return v
  })
}

type PatchOps = { set: Record<string, string | number | boolean | object>; unset: string[] }

/** set/unset only for managed fields whose stored value changed. Both sides are normalized first. */
export function buildPatchOps(current: ListingFormValues, next: ListingFormValues): PatchOps {
  const before = storedFields(normalizeValues(current))
  const after = storedFields(normalizeValues(next))
  const set: PatchOps['set'] = {}
  const unset: string[] = []
  for (const [path, value] of Object.entries(after)) {
    if (comparable(before[path]) === comparable(value)) continue
    if (value === undefined) unset.push(path)
    else set[path] = value
  }
  return { set, unset }
}

/**
 * Patches the published document. ifRevisionId makes sure edits made elsewhere since the form
 * loaded are never silently overwritten. Nested objects are created first (setIfMissing) in the
 * same transaction so `propertySite.*` and `brochure.*` paths always have a parent.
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
    const setPaths = Object.keys(ops.set)
    const parents = Object.fromEntries(
      (['propertySite', 'brochure'] as const).filter((p) => setPaths.some((path) => path.startsWith(`${p}.`))).map((p) => [p, {}])
    )
    const needsParents = Object.keys(parents).length > 0
    const transaction = writeClient.transaction()
    if (needsParents) {
      transaction.patch(id, (patch) => patch.ifRevisionId(rev).setIfMissing(parents))
    }
    transaction.patch(id, (patch) => {
      let p = needsParents ? patch : patch.ifRevisionId(rev)
      if (setPaths.length > 0) p = p.set(ops.set)
      if (ops.unset.length > 0) p = p.unset(ops.unset)
      return p
    })
    await transaction.commit()
  }

  const fresh = await fetchListingForEditor(id)
  if (!fresh) throw new Error('Listing disappeared after save')
  return { doc: fresh.doc, previousSlug: existing.doc.values.slug, changed }
}

/**
 * New listings match no public query (verified against lib/queries.ts): sold with no soldOrder
 * (the inventory sold list requires defined(soldOrder)), not featured, not Halcyon, no closing
 * highlight and the property website disabled.
 */
export async function createHiddenListing(): Promise<string> {
  const created = await writeClient.create({
    _type: 'listing',
    address: 'New listing',
    city: 'Chicago',
    statusType: 'sold',
    featured: false,
    isHalcyonProject: false,
    closingHighlight: false,
    propertySite: { enabled: false },
  })
  return created._id
}
