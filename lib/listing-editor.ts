/**
 * Shared types, normalization and validation for the internal listing editor (/client/listings).
 * Client-safe: used by the form (to show errors before saving) and by the server action.
 *
 * Mirrors studio/schemas/listing.js and studio/schemas/listingPropertySite.js.
 */

import {
  PROPERTY_HIDEABLE_SECTIONS,
  isPropertyHideableSection,
  isPropertyUnitStatus,
  type PropertyHideableSection,
  type PropertyUnitStatus,
} from '@/lib/property-sections'
import type { PropertyLegendColor } from '@/types'

export const STATUS_TYPES = ['active', 'coming', 'underContract', 'sold'] as const
export type ListingStatusType = (typeof STATUS_TYPES)[number]

export const STATUS_TYPE_LABELS: Record<ListingStatusType, string> = {
  active: 'Active',
  coming: 'Coming Soon',
  underContract: 'Under Contract',
  sold: 'Sold',
}

export type Representation = 'buyer' | 'seller'

export const LEGEND_COLORS: readonly PropertyLegendColor[] = ['gold', 'navy', 'green']

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024
export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
] as const

/** Vercel caps request bodies at ~4.5MB and a PDF cannot be downscaled in the browser. */
export const MAX_PDF_BYTES = 4 * 1024 * 1024

export type SanityHotspot = { x: number; y: number; height: number; width: number }
export type SanityCrop = { top: number; bottom: number; left: number; right: number }

/**
 * An image as edited in the form. `assetId` is the Sanity asset document id; `url` is for previews only.
 * `label`, `caption` and `credit` are only persisted where the schema has them (see IMAGE_TEXT_FIELDS
 * in lib/listing-editor-server.ts) and are '' elsewhere.
 */
export type EditorImage = {
  _key: string
  assetId: string
  url: string
  alt: string
  label: string
  caption: string
  credit: string
  hotspot?: SanityHotspot
  crop?: SanityCrop
}

export type EditorFile = { assetId: string; url: string; filename: string }

export type LabelValueRow = { _key: string; label: string; value: string }
export type ResidenceTypeRow = { _key: string; name: string; summary: string; highlights: string[] }
export type RoomDimensionRow = { _key: string; room: string; size: string }
export type UnitRow = {
  _key: string
  name: string
  residenceType: string
  summary: string
  hidden: boolean
  status: PropertyUnitStatus | ''
  price: string
  beds: string
  baths: string
  interiorSqft: string
  outdoorSqft: string
  level: string
  floorPlan: EditorImage | null
  floorPlans: EditorImage[]
  photos: EditorImage[]
  dimensions: RoomDimensionRow[]
}
export type FeatureGroupRow = { _key: string; title: string; items: string[] }
export type LegendGroupRow = { _key: string; title: string; color: PropertyLegendColor | ''; places: string[] }
export type AgentRefRow = { _key: string; agentId: string }

export type PropertySiteValues = {
  enabled: boolean
  hiddenSections: PropertyHideableSection[]
  // Hero
  heroImage: EditorImage | null
  postalCode: string
  tagline: string
  deliveryDate: string
  facts: LabelValueRow[]
  seoDescription: string
  // Intro
  introHeading: string
  introParagraphs: string[]
  glance: LabelValueRow[]
  // Residences
  residencesHeading: string
  residencesIntro: string
  residenceTypes: ResidenceTypeRow[]
  units: UnitRow[]
  floorPlanNote: string
  // Features
  featureGroups: FeatureGroupRow[]
  // Gallery
  galleryHeading: string
  galleryIntro: string
  gallery: EditorImage[]
  galleryNote: string
  // Location
  locationHeading: string
  locationIntro: string
  mapImage: EditorImage | null
  legendGroups: LegendGroupRow[]
  // Developer
  developerName: string
  developerBio: string[]
  developerQuote: string
  developerQuoteAttribution: string
  showDeveloperGallery: boolean
  // Contact
  agents: AgentRefRow[]
  legalDisclaimer: string
}

export type BrochureValues = {
  pages: EditorImage[]
  pdf: EditorFile | null
  description: string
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
  image: EditorImage | null
  slug: string
  propertySite: PropertySiteValues
  brochure: BrochureValues
}

export type ListingEditorDoc = {
  _id: string
  _rev: string
  _updatedAt: string
  values: ListingFormValues
}

export type AgentOption = { _id: string; name: string }

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

/** Same rules as the Studio slug field (studio/schemas/listingPropertySite.js). */
export function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96)
}

export function newKey(): string {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 12)
}

export function emptyImage(assetId: string, url: string): EditorImage {
  return { _key: newKey(), assetId, url, alt: '', label: '', caption: '', credit: '' }
}

export function emptyUnit(): UnitRow {
  return {
    _key: newKey(),
    name: '',
    residenceType: '',
    summary: '',
    hidden: false,
    status: '',
    price: '',
    beds: '',
    baths: '',
    interiorSqft: '',
    outdoorSqft: '',
    level: '',
    floorPlan: null,
    floorPlans: [],
    photos: [],
    dimensions: [],
  }
}

/** Studio-like conditional visibility for the sold-only fields. */
export function soldFieldsVisible(values: ListingFormValues) {
  const sold = values.statusType === 'sold'
  return {
    representation: sold,
    customRepresentationLabel: sold && values.representation !== '',
    closingHighlight: sold,
    closingHighlightDetails: values.closingHighlight,
  }
}

// -----------------------------------------------------------------------------
// Normalization: applied to both the stored and the submitted values before diffing,
// so untouched fields never produce a write.
// -----------------------------------------------------------------------------

const t = (value: string) => value.trim()
const list = (values: string[]) => values.map(t).filter((v) => v !== '')

function normalizeImage(img: EditorImage): EditorImage {
  return { ...img, alt: t(img.alt), label: t(img.label), caption: t(img.caption), credit: t(img.credit) }
}

function normalizeUnit(unit: UnitRow): UnitRow {
  return {
    ...unit,
    name: t(unit.name),
    residenceType: t(unit.residenceType),
    summary: t(unit.summary),
    price: t(unit.price),
    beds: t(unit.beds),
    baths: t(unit.baths),
    interiorSqft: t(unit.interiorSqft),
    outdoorSqft: t(unit.outdoorSqft),
    level: t(unit.level),
    floorPlan: unit.floorPlan ? normalizeImage(unit.floorPlan) : null,
    floorPlans: unit.floorPlans.map(normalizeImage),
    photos: unit.photos.map(normalizeImage),
    dimensions: unit.dimensions.map((d) => ({ ...d, room: t(d.room), size: t(d.size) })),
  }
}

export function normalizeValues(v: ListingFormValues): ListingFormValues {
  const s = v.propertySite
  const labelValues = (rows: LabelValueRow[]) => rows.map((r) => ({ ...r, label: t(r.label), value: t(r.value) }))
  const hidden = new Set(s.hiddenSections)
  return {
    ...v,
    address: t(v.address),
    neighborhood: t(v.neighborhood),
    city: t(v.city),
    price: t(v.price),
    beds: t(v.beds),
    baths: t(v.baths),
    sqft: t(v.sqft),
    status: t(v.status),
    brochureUrl: t(v.brochureUrl),
    units: t(v.units),
    customRepresentationLabel: t(v.customRepresentationLabel),
    closingHighlightDetails: {
      order: t(v.closingHighlightDetails.order),
      highlightText: t(v.closingHighlightDetails.highlightText),
      successStory: t(v.closingHighlightDetails.successStory),
    },
    image: v.image ? normalizeImage(v.image) : null,
    slug: t(v.slug),
    propertySite: {
      ...s,
      // Canonical order, so reordering ticks is not a change
      hiddenSections: PROPERTY_HIDEABLE_SECTIONS.map((x) => x.key).filter((key) => hidden.has(key)),
      heroImage: s.heroImage ? normalizeImage(s.heroImage) : null,
      postalCode: t(s.postalCode),
      tagline: t(s.tagline),
      deliveryDate: t(s.deliveryDate),
      facts: labelValues(s.facts),
      seoDescription: t(s.seoDescription),
      introHeading: t(s.introHeading),
      introParagraphs: list(s.introParagraphs),
      glance: labelValues(s.glance),
      residencesHeading: t(s.residencesHeading),
      residencesIntro: t(s.residencesIntro),
      residenceTypes: s.residenceTypes.map((r) => ({ ...r, name: t(r.name), summary: t(r.summary), highlights: list(r.highlights) })),
      units: s.units.map(normalizeUnit),
      floorPlanNote: t(s.floorPlanNote),
      featureGroups: s.featureGroups.map((g) => ({ ...g, title: t(g.title), items: list(g.items) })),
      galleryHeading: t(s.galleryHeading),
      galleryIntro: t(s.galleryIntro),
      gallery: s.gallery.map(normalizeImage),
      galleryNote: t(s.galleryNote),
      locationHeading: t(s.locationHeading),
      locationIntro: t(s.locationIntro),
      mapImage: s.mapImage ? normalizeImage(s.mapImage) : null,
      legendGroups: s.legendGroups.map((g) => ({ ...g, title: t(g.title), places: list(g.places) })),
      developerName: t(s.developerName),
      developerBio: list(s.developerBio),
      developerQuote: t(s.developerQuote),
      developerQuoteAttribution: t(s.developerQuoteAttribution),
      legalDisclaimer: t(s.legalDisclaimer),
    },
    brochure: {
      pages: v.brochure.pages.map(normalizeImage),
      pdf: v.brochure.pdf,
      description: t(v.brochure.description),
    },
  }
}

// -----------------------------------------------------------------------------
// Validation (mirrors the Studio rules). Returns every problem so the form can list them.
// -----------------------------------------------------------------------------

const NUMERIC = /^\d+(\.\d+)?$/

export function validateValues(v: ListingFormValues): string[] {
  const errors: string[] = []
  const s = v.propertySite
  const visible = soldFieldsVisible(v)

  if (v.address === '') errors.push('Address is required.')
  if (v.units !== '' && !NUMERIC.test(v.units)) errors.push('Units must be a number.')
  if (v.brochureUrl !== '' && !/^https?:\/\/[^\s]+$/i.test(v.brochureUrl)) {
    errors.push('Brochure URL must start with http:// or https://')
  }
  if (visible.closingHighlight && v.closingHighlight && v.representation === '') {
    errors.push('Set "Represented" before featuring this property in Closing Highlights.')
  }
  if (visible.closingHighlightDetails) {
    const order = v.closingHighlightDetails.order
    if (order === '') errors.push('Closing highlight order is required.')
    else if (!NUMERIC.test(order)) errors.push('Closing highlight order must be a number.')
  }

  if (v.slug !== '' && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(v.slug)) {
    errors.push('Slug may only contain lowercase letters, numbers and single hyphens.')
  }
  if (s.enabled && v.slug === '') errors.push('A slug is required when the property website is enabled.')
  if (s.enabled && !s.heroImage && !v.image) {
    errors.push('The property website needs a hero image or a main photo.')
  }

  s.facts.forEach((r, i) => {
    if (r.label === '' || r.value === '') errors.push(`Hero fact ${i + 1} needs a label and a value.`)
  })
  s.glance.forEach((r, i) => {
    if (r.label === '' || r.value === '') errors.push(`At a Glance row ${i + 1} needs a label and a value.`)
  })
  s.residenceTypes.forEach((r, i) => {
    if (r.name === '') errors.push(`Residence type ${i + 1} needs a name.`)
  })
  const unitNames = new Set<string>()
  s.units.forEach((u, i) => {
    const label = u.name ? `Unit ${u.name}` : `Unit ${i + 1}`
    if (u.name === '') errors.push(`Unit ${i + 1} needs a name.`)
    else if (!/[A-Za-z0-9]/.test(u.name)) errors.push(`${label}: the name needs at least one letter or number.`)
    const anchor = u.name.replace(/[^A-Za-z0-9-]/g, '')
    if (u.name !== '' && unitNames.has(anchor)) errors.push(`${label}: another unit has the same name.`)
    unitNames.add(anchor)
    u.dimensions.forEach((d, j) => {
      if (d.room === '' || d.size === '') errors.push(`${label}, room ${j + 1}: needs a room and a size.`)
    })
  })
  s.featureGroups.forEach((g, i) => {
    if (g.title === '') errors.push(`Feature group ${i + 1} needs a title.`)
  })
  s.legendGroups.forEach((g, i) => {
    if (g.title === '') errors.push(`Map legend group ${i + 1} needs a title.`)
  })
  const agentIds = s.agents.map((a) => a.agentId)
  if (new Set(agentIds).size !== agentIds.length) errors.push('An agent is selected twice.')

  v.brochure.pages.forEach((p, i) => {
    if (p.alt === '') errors.push(`Brochure page ${i + 1} needs alt text.`)
  })
  if (v.brochure.pages.length > 0 && !v.brochure.pdf) errors.push('Add the brochure PDF when the brochure has pages.')

  return errors
}

// -----------------------------------------------------------------------------
// Runtime parsing of untrusted input (server actions can be called with anything).
// Throws on the first malformed value.
// -----------------------------------------------------------------------------

type UnknownRecord = Record<string, unknown>

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function rec(value: unknown, path: string): UnknownRecord {
  if (!isRecord(value)) throw new Error(`${path} must be an object`)
  return value
}

function str(value: unknown, path: string, maxLength = 500): string {
  if (typeof value !== 'string') throw new Error(`${path} must be a string`)
  if (value.length > maxLength) throw new Error(`${path} must be at most ${maxLength} characters`)
  return value
}

function bool(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${path} must be true or false`)
  return value
}

function arr(value: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${path} must be a list`)
  if (value.length > max) throw new Error(`${path} can have at most ${max} items`)
  return value
}

function key(value: unknown, path: string): string {
  const k = str(value, `${path}._key`, 64)
  if (!/^[A-Za-z0-9_-]+$/.test(k)) throw new Error(`${path}._key is invalid`)
  return k
}

function uniqueKeys<T extends { _key: string }>(rows: T[], path: string): T[] {
  if (new Set(rows.map((r) => r._key)).size !== rows.length) throw new Error(`${path} has duplicate keys`)
  return rows
}

function finiteNumbers(r: UnknownRecord, names: string[], path: string): number[] {
  return names.map((n) => {
    const value = r[n]
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${path}.${n} is malformed`)
    return value
  })
}

function hotspot(value: unknown, path: string): SanityHotspot | undefined {
  if (value === undefined || value === null) return undefined
  const [x, y, height, width] = finiteNumbers(rec(value, path), ['x', 'y', 'height', 'width'], path)
  return { x, y, height, width }
}

function crop(value: unknown, path: string): SanityCrop | undefined {
  if (value === undefined || value === null) return undefined
  const [top, bottom, left, right] = finiteNumbers(rec(value, path), ['top', 'bottom', 'left', 'right'], path)
  return { top, bottom, left, right }
}

function image(value: unknown, path: string): EditorImage {
  const r = rec(value, path)
  const assetId = str(r.assetId, `${path}.assetId`, 200)
  if (!/^image-[A-Za-z0-9]+-\d+x\d+-[a-z0-9]+$/.test(assetId)) {
    throw new Error(`${path}.assetId is not a valid Sanity image asset id`)
  }
  return {
    _key: key(r._key, path),
    assetId,
    url: str(r.url, `${path}.url`, 1000),
    alt: str(r.alt, `${path}.alt`, 500),
    label: str(r.label, `${path}.label`, 200),
    caption: str(r.caption, `${path}.caption`, 500),
    credit: str(r.credit, `${path}.credit`, 300),
    hotspot: hotspot(r.hotspot, `${path}.hotspot`),
    crop: crop(r.crop, `${path}.crop`),
  }
}

function optionalImage(value: unknown, path: string): EditorImage | null {
  return value === null ? null : image(value, path)
}

function images(value: unknown, path: string, max = 200): EditorImage[] {
  return uniqueKeys(arr(value, path, max).map((item, i) => image(item, `${path}[${i}]`)), path)
}

function file(value: unknown, path: string): EditorFile | null {
  if (value === null) return null
  const r = rec(value, path)
  const assetId = str(r.assetId, `${path}.assetId`, 200)
  if (!/^file-[A-Za-z0-9]+-[a-z0-9]+$/.test(assetId)) throw new Error(`${path}.assetId is not a valid Sanity file asset id`)
  return { assetId, url: str(r.url, `${path}.url`, 1000), filename: str(r.filename, `${path}.filename`, 300) }
}

function strings(value: unknown, path: string, max = 100, maxLength = 1000): string[] {
  return arr(value, path, max).map((item, i) => str(item, `${path}[${i}]`, maxLength))
}

function labelValues(value: unknown, path: string): LabelValueRow[] {
  return uniqueKeys(
    arr(value, path, 50).map((item, i) => {
      const r = rec(item, `${path}[${i}]`)
      return { _key: key(r._key, `${path}[${i}]`), label: str(r.label, `${path}[${i}].label`, 200), value: str(r.value, `${path}[${i}].value`, 200) }
    }),
    path
  )
}

function unit(value: unknown, path: string): UnitRow {
  const r = rec(value, path)
  const status = str(r.status, `${path}.status`, 40)
  if (status !== '' && !isPropertyUnitStatus(status)) throw new Error(`${path}.status is invalid`)
  return {
    _key: key(r._key, path),
    name: str(r.name, `${path}.name`, 60),
    residenceType: str(r.residenceType, `${path}.residenceType`, 200),
    summary: str(r.summary, `${path}.summary`, 300),
    hidden: bool(r.hidden, `${path}.hidden`),
    status,
    price: str(r.price, `${path}.price`, 100),
    beds: str(r.beds, `${path}.beds`, 50),
    baths: str(r.baths, `${path}.baths`, 50),
    interiorSqft: str(r.interiorSqft, `${path}.interiorSqft`, 50),
    outdoorSqft: str(r.outdoorSqft, `${path}.outdoorSqft`, 50),
    level: str(r.level, `${path}.level`, 100),
    floorPlan: optionalImage(r.floorPlan, `${path}.floorPlan`),
    floorPlans: images(r.floorPlans, `${path}.floorPlans`, 20),
    photos: images(r.photos, `${path}.photos`, 60),
    dimensions: uniqueKeys(
      arr(r.dimensions, `${path}.dimensions`, 60).map((item, i) => {
        const d = rec(item, `${path}.dimensions[${i}]`)
        return {
          _key: key(d._key, `${path}.dimensions[${i}]`),
          room: str(d.room, `${path}.dimensions[${i}].room`, 200),
          size: str(d.size, `${path}.dimensions[${i}].size`, 100),
        }
      }),
      `${path}.dimensions`
    ),
  }
}

function propertySite(value: unknown): PropertySiteValues {
  const s = rec(value, 'propertySite')
  const p = (name: string) => `propertySite.${name}`
  return {
    enabled: bool(s.enabled, p('enabled')),
    hiddenSections: strings(s.hiddenSections, p('hiddenSections'), PROPERTY_HIDEABLE_SECTIONS.length, 40).map((k) => {
      if (!isPropertyHideableSection(k)) throw new Error(`Unknown section "${k}"`)
      return k
    }),
    heroImage: optionalImage(s.heroImage, p('heroImage')),
    postalCode: str(s.postalCode, p('postalCode'), 20),
    tagline: str(s.tagline, p('tagline'), 300),
    deliveryDate: str(s.deliveryDate, p('deliveryDate'), 100),
    facts: labelValues(s.facts, p('facts')),
    seoDescription: str(s.seoDescription, p('seoDescription'), 1000),
    introHeading: str(s.introHeading, p('introHeading'), 300),
    introParagraphs: strings(s.introParagraphs, p('introParagraphs'), 30, 5000),
    glance: labelValues(s.glance, p('glance')),
    residencesHeading: str(s.residencesHeading, p('residencesHeading'), 300),
    residencesIntro: str(s.residencesIntro, p('residencesIntro'), 2000),
    residenceTypes: uniqueKeys(
      arr(s.residenceTypes, p('residenceTypes'), 30).map((item, i) => {
        const path = `${p('residenceTypes')}[${i}]`
        const r = rec(item, path)
        return {
          _key: key(r._key, path),
          name: str(r.name, `${path}.name`, 200),
          summary: str(r.summary, `${path}.summary`, 300),
          highlights: strings(r.highlights, `${path}.highlights`, 50, 500),
        }
      }),
      p('residenceTypes')
    ),
    units: uniqueKeys(arr(s.units, p('units'), 200).map((item, i) => unit(item, `${p('units')}[${i}]`)), p('units')),
    floorPlanNote: str(s.floorPlanNote, p('floorPlanNote'), 1000),
    featureGroups: uniqueKeys(
      arr(s.featureGroups, p('featureGroups'), 50).map((item, i) => {
        const path = `${p('featureGroups')}[${i}]`
        const r = rec(item, path)
        return { _key: key(r._key, path), title: str(r.title, `${path}.title`, 200), items: strings(r.items, `${path}.items`, 100, 500) }
      }),
      p('featureGroups')
    ),
    galleryHeading: str(s.galleryHeading, p('galleryHeading'), 300),
    galleryIntro: str(s.galleryIntro, p('galleryIntro'), 2000),
    gallery: images(s.gallery, p('gallery')),
    galleryNote: str(s.galleryNote, p('galleryNote'), 1000),
    locationHeading: str(s.locationHeading, p('locationHeading'), 300),
    locationIntro: str(s.locationIntro, p('locationIntro'), 2000),
    mapImage: optionalImage(s.mapImage, p('mapImage')),
    legendGroups: uniqueKeys(
      arr(s.legendGroups, p('legendGroups'), 20).map((item, i) => {
        const path = `${p('legendGroups')}[${i}]`
        const r = rec(item, path)
        const color = str(r.color, `${path}.color`, 20)
        if (color !== '' && !(LEGEND_COLORS as readonly string[]).includes(color)) throw new Error(`${path}.color is invalid`)
        return {
          _key: key(r._key, path),
          title: str(r.title, `${path}.title`, 200),
          color: color as PropertyLegendColor | '',
          places: strings(r.places, `${path}.places`, 100, 300),
        }
      }),
      p('legendGroups')
    ),
    developerName: str(s.developerName, p('developerName'), 200),
    developerBio: strings(s.developerBio, p('developerBio'), 30, 5000),
    developerQuote: str(s.developerQuote, p('developerQuote'), 2000),
    developerQuoteAttribution: str(s.developerQuoteAttribution, p('developerQuoteAttribution'), 300),
    showDeveloperGallery: bool(s.showDeveloperGallery, p('showDeveloperGallery')),
    agents: uniqueKeys(
      arr(s.agents, p('agents'), 20).map((item, i) => {
        const path = `${p('agents')}[${i}]`
        const r = rec(item, path)
        const agentId = str(r.agentId, `${path}.agentId`, 100)
        if (!/^[A-Za-z0-9._-]+$/.test(agentId) || agentId.startsWith('drafts.')) throw new Error(`${path}.agentId is invalid`)
        return { _key: key(r._key, path), agentId }
      }),
      p('agents')
    ),
    legalDisclaimer: str(s.legalDisclaimer, p('legalDisclaimer'), 5000),
  }
}

/** Type-checks untrusted input, then normalizes it. Validation rules are applied separately. */
export function parseListingFormValues(raw: unknown): ListingFormValues {
  const r = rec(raw, 'form')

  const statusType = str(r.statusType, 'statusType', 40)
  if (!(STATUS_TYPES as readonly string[]).includes(statusType)) {
    throw new Error(`Status type must be one of: ${STATUS_TYPES.join(', ')}`)
  }
  const representation = str(r.representation, 'representation', 20)
  if (representation !== '' && representation !== 'buyer' && representation !== 'seller') {
    throw new Error('Representation must be buyer or seller')
  }
  const highlight = rec(r.closingHighlightDetails, 'closingHighlightDetails')
  const brochure = rec(r.brochure, 'brochure')

  return normalizeValues({
    address: str(r.address, 'address', 200),
    neighborhood: str(r.neighborhood, 'neighborhood', 200),
    city: str(r.city, 'city', 200),
    price: str(r.price, 'price', 100),
    beds: str(r.beds, 'beds', 50),
    baths: str(r.baths, 'baths', 50),
    sqft: str(r.sqft, 'sqft', 50),
    status: str(r.status, 'status', 200),
    statusType: statusType as ListingStatusType,
    brochureUrl: str(r.brochureUrl, 'brochureUrl', 1000),
    featured: bool(r.featured, 'featured'),
    isHalcyonProject: bool(r.isHalcyonProject, 'isHalcyonProject'),
    units: str(r.units, 'units', 10),
    representation,
    customRepresentationLabel: str(r.customRepresentationLabel, 'customRepresentationLabel', 200),
    closingHighlight: bool(r.closingHighlight, 'closingHighlight'),
    closingHighlightDetails: {
      order: str(highlight.order, 'closingHighlightDetails.order', 10),
      highlightText: str(highlight.highlightText, 'closingHighlightDetails.highlightText', 200),
      successStory: str(highlight.successStory, 'closingHighlightDetails.successStory', 5000),
    },
    image: optionalImage(r.image, 'image'),
    slug: str(r.slug, 'slug', 96),
    propertySite: propertySite(r.propertySite),
    brochure: {
      pages: images(brochure.pages, 'brochure.pages', 300),
      pdf: file(brochure.pdf, 'brochure.pdf'),
      description: str(brochure.description, 'brochure.description', 2000),
    },
  })
}
