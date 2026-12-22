/**
 * Maps a verified extraction onto the `development` and unit `listing` schemas and writes them as drafts.
 * Ids are fixed per slug, `_key`s are derived from content, and assets are named by their hash, so a re-run
 * with the same PDFs changes nothing. Never publishes, never writes a published document.
 */
import { createHash } from 'node:crypto'
import { createClient, type SanityClient } from '@sanity/client'
import type { BrochureExtraction } from './extraction'
import type { PdfDocument, PdfImage } from './pdf'
import type { FloorPlanOverride, ImportSettings, SettingsDoc } from './settings'

export type Dataset = 'staging' | 'production'

export function parseDataset(value: string | undefined): Dataset {
  if (value !== 'staging' && value !== 'production') throw new Error(`Unknown Sanity dataset "${value ?? ''}" (expected staging or production)`)
  return value
}

/**
 * Write client for the import. Production writes stay off until the user approves them: they need
 * PROPERTY_IMPORT_ALLOW_PRODUCTION=true in the environment.
 */
export function sanityClient(dataset: Dataset): SanityClient {
  const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID
  const token = process.env.SANITY_API_WRITE_TOKEN
  if (!projectId) throw new Error('NEXT_PUBLIC_SANITY_PROJECT_ID is not set (.env.local)')
  if (!token) throw new Error('SANITY_API_WRITE_TOKEN is not set (.env.local)')
  if (dataset === 'production' && process.env.PROPERTY_IMPORT_ALLOW_PRODUCTION !== 'true') {
    throw new Error('The property import is not approved for the production dataset yet (PROPERTY_IMPORT_ALLOW_PRODUCTION is not "true").')
  }
  return createClient({ projectId, dataset, token, apiVersion: '2024-01-01', useCdn: false, perspective: 'raw' })
}

/** The website's own dataset (NEXT_PUBLIC_SANITY_DATASET): what the internal tool imports into. */
export function siteDataset(): Dataset {
  return parseDataset(process.env.NEXT_PUBLIC_SANITY_DATASET)
}

// ---------------------------------------------------------------------------------------------
// Ids, keys, assets
// ---------------------------------------------------------------------------------------------

export function developmentId(slug: string): string {
  return `development-brochure-${slug}`
}

export function unitSlug(unitNumber: string): string {
  return `unit-${unitNumber.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`
}

export function unitId(slug: string, unitNumber: string): string {
  return `listing-brochure-${slug}-${unitSlug(unitNumber).slice('unit-'.length)}`
}

function key(...parts: (string | number)[]): string {
  return createHash('sha1').update(parts.join('\u0000')).digest('hex').slice(0, 12)
}

type Reference = { _type: 'reference'; _ref: string }
type ImageValue = { _type: 'image'; asset: Reference; alt: string }

/** An asset the import needs. Sanity names assets by content hash, so the id is known before upload. */
export type PlannedAsset = {
  id: string
  kind: 'image' | 'file'
  filename: string
  contentType: string
  bytes: Buffer
}

function imageAsset(image: PdfImage, filename: string): PlannedAsset {
  return {
    id: `image-${image.sha1}-${image.width}x${image.height}-${image.ext}`,
    kind: 'image',
    filename: `${filename}.${image.ext}`,
    contentType: image.mimeType,
    bytes: image.bytes,
  }
}

// ---------------------------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------------------------

export type SanityDoc = { _id: string; _type: string } & Record<string, unknown>

/** Fields the import owns. Everything else on an existing doc (SEO, price, status...) is kept. */
export const DEVELOPMENT_FIELDS = [
  'name',
  'slug',
  'address',
  'neighborhood',
  'city',
  'developer',
  'isHalcyonProject',
  'projectType',
  'totalUnits',
  'headline',
  'architectureNarrative',
  'sharedAmenities',
  'finishPackages',
  'image',
  'photos',
  'brochureFile',
  'deliveryLabel',
  'heroFacts',
  'atAGlance',
  'pricingNote',
  'residenceTypes',
  'interiorHighlights',
  'galleryNote',
  'neighborhoodHeading',
  'neighborhoodIntro',
  'neighborhoodMap',
  'mapCredit',
  'mapLegend',
  'developerAbout',
  'developerStats',
  'listingAgents',
  'disclaimer',
] as const

export const UNIT_FIELDS = [
  'address',
  'neighborhood',
  'city',
  'listingType',
  'parentDevelopment',
  'unitNumber',
  'residenceType',
  'slug',
  'beds',
  'baths',
  'outdoorSpace',
  'rooms',
  'floorplanImage',
] as const

/**
 * Set when a unit is first imported, then edited per unit in the import tool (price, status, MLS number are
 * never touched by a re-import).
 */
const UNIT_CREATE_ONLY_FIELDS = ['statusType'] as const

export type Plan = {
  development: SanityDoc
  units: SanityDoc[]
  assets: PlannedAsset[]
}

type AgentDoc = { _id: string; name: string; email: string; phone?: string }

export async function listingAgents(client: SanityClient, data: BrochureExtraction): Promise<{ refs: Reference[]; warnings: string[] }> {
  const agents = await client.fetch<AgentDoc[]>(`*[_type == "agent" && !(_id in path("drafts.**"))]{ _id, name, email, phone }`)
  const warnings: string[] = []
  const refs = data.agents.map((printed) => {
    const match = agents.find((agent) => agent.email.toLowerCase() === printed.email.toLowerCase())
    if (!match) {
      throw new Error(
        `The brochure lists agent ${printed.name} <${printed.email}>, but no published agent doc has that email in this dataset. ` +
          'Add the agent in Studio first.'
      )
    }
    const digits = (value: string | undefined) => (value ?? '').replace(/\D/g, '').slice(-10)
    if (digits(match.phone) !== digits(printed.phone)) {
      warnings.push(`Agent ${match.name}: the brochure prints ${printed.phone}, the agent doc has ${match.phone ?? 'no phone'}. The page shows the agent doc.`)
    }
    return { _type: 'reference' as const, _ref: match._id }
  })
  return { refs, warnings }
}

export function planDocuments(input: {
  data: BrochureExtraction
  settings: ImportSettings
  /** Plans replaced in the tool win over the brochure images. */
  floorPlans: FloorPlanOverride[]
  brochure: PdfDocument
  images: PdfImage[]
  agentRefs: Reference[]
}): Plan {
  const { data, settings, brochure, agentRefs } = input
  const replacedPlans = new Map(input.floorPlans.map((plan) => [plan.unitNumber, plan]))
  const slug = settings.slug
  const devId = developmentId(slug)
  const { address, neighborhood, city } = data.building
  const assets = new Map<string, PlannedAsset>()
  const imageById = new Map(input.images.map((image) => [image.id, image]))

  const imageField = (imageId: string, filename: string, alt: string): ImageValue => {
    const image = imageById.get(imageId)
    if (!image) throw new Error(`Image ${imageId} disappeared between verification and mapping`)
    const asset = imageAsset(image, `${slug}-${filename}`)
    if (!assets.has(asset.id)) assets.set(asset.id, asset)
    return { _type: 'image', asset: { _type: 'reference', _ref: asset.id }, alt }
  }

  const brochureAsset: PlannedAsset = {
    id: `file-${brochure.sha1}-pdf`,
    kind: 'file',
    filename: `${slug}-brochure.pdf`,
    contentType: 'application/pdf',
    bytes: brochure.bytes,
  }
  assets.set(brochureAsset.id, brochureAsset)

  const isBuildingGroup = (title: string) => /^(the )?building$/i.test(title.trim())
  const buildingGroup = data.featureGroups.find((group) => isBuildingGroup(group.title))
  const labeled = (items: { value: string; label: string }[], prefix: string) =>
    items.map((item) => ({ _key: key(prefix, item.value, item.label), value: item.value, label: item.label }))

  const development: SanityDoc = {
    _id: `drafts.${devId}`,
    _type: 'development',
    name: address,
    slug: { _type: 'slug', current: slug },
    address,
    neighborhood,
    city,
    developer: data.building.developer,
    isHalcyonProject: settings.isHalcyonProject,
    projectType: data.building.projectType ?? undefined,
    totalUnits: data.building.totalResidences,
    headline: data.headline ?? undefined,
    architectureNarrative: data.narrative.length > 0 ? data.narrative.join('\n\n') : undefined,
    sharedAmenities: buildingGroup?.items,
    finishPackages: data.featureGroups
      .filter((group) => group !== buildingGroup)
      .map((group) => ({ _key: key('finish', group.title), title: group.title, items: group.items })),
    image: imageField(data.heroImageId, 'cover', `${address}, ${neighborhood}, ${city}`),
    photos: data.gallery.map((item, index) => ({
      _key: key('photo', item.imageId),
      ...imageField(item.imageId, `gallery-${index + 1}`, `${item.caption}, ${address}`),
      caption: item.caption,
    })),
    brochureFile: { _type: 'file', asset: { _type: 'reference', _ref: brochureAsset.id } },
    deliveryLabel: data.building.deliveryLabel ?? undefined,
    heroFacts: labeled(data.heroFacts, 'hero'),
    atAGlance: labeled(data.atAGlance, 'glance'),
    pricingNote: data.pricingNote ?? undefined,
    residenceTypes: data.residenceTypes.map((type) => ({
      _key: key('type', type.type),
      type: type.type,
      summary: type.summary ?? undefined,
      note: type.note ?? undefined,
    })),
    interiorHighlights: data.interiorHighlights.map((item) => ({ _key: key('highlight', item.title), title: item.title, text: item.text })),
    galleryNote: data.galleryNote ?? undefined,
    neighborhoodHeading: data.neighborhood.heading ?? undefined,
    neighborhoodIntro: data.neighborhood.intro ?? undefined,
    neighborhoodMap: data.neighborhood.mapImageId
      ? imageField(data.neighborhood.mapImageId, 'map', `Map of ${neighborhood} around ${address}, numbered to match the legend`)
      : undefined,
    mapCredit: data.neighborhood.mapCredit ?? undefined,
    mapLegend: data.neighborhood.legend.map((group) => ({
      _key: key('legend', group.title),
      title: group.title,
      places: group.places.map((place) => ({ _key: key('place', place.number), number: place.number, name: place.name })),
    })),
    developerAbout: data.developerSection.paragraphs.length > 0 ? data.developerSection.paragraphs.join('\n\n') : undefined,
    developerStats: labeled(data.developerSection.stats, 'stat'),
    listingAgents: agentRefs.map((ref) => ({ ...ref, _key: key('agent', ref._ref) })),
    disclaimer: data.disclaimer ?? undefined,
  }

  const units: SanityDoc[] = data.units.map((unit) => {
    const type = data.residenceTypes.find((item) => item.unitNumbers.includes(unit.unitNumber))
    if (!type) throw new Error(`Unit ${unit.unitNumber} has no residence type`)
    const replacedPlan = replacedPlans.get(unit.unitNumber)
    if (!unit.floorPlanImageId && !replacedPlan) throw new Error(`Unit ${unit.unitNumber} has no floor plan image`)
    const planAlt = `Unit ${unit.unitNumber} floor plan, ${address}`
    return {
      _id: `drafts.${unitId(slug, unit.unitNumber)}`,
      _type: 'listing',
      address,
      neighborhood,
      city,
      listingType: 'developmentUnit',
      // Weak until publish: the development may be a draft only. Studio does the same for draft references.
      parentDevelopment: { _type: 'reference', _ref: devId, _weak: true, _strengthenOnPublish: { type: 'development' } },
      unitNumber: unit.unitNumber,
      residenceType: type.type,
      slug: { _type: 'slug', current: unitSlug(unit.unitNumber) },
      beds: type.beds,
      baths: type.baths,
      statusType: settings.unitStatus,
      outdoorSpace: type.outdoorSpace ?? undefined,
      rooms: unit.rooms.map((room, index) => ({
        _key: key('room', unit.unitNumber, index, room.name),
        _type: 'room',
        name: room.name,
        dimensionsRaw: room.dimensions,
        // Printed in a table, not read off a drawing.
        confidence: 'high',
      })),
      floorplanImage: replacedPlan
        ? { _type: 'image', asset: { _type: 'reference', _ref: replacedPlan.assetId }, alt: planAlt }
        : imageField(String(unit.floorPlanImageId), `plan-${unit.unitNumber.toLowerCase()}`, planAlt),
    }
  })

  return { development: dropUndefined(development), units: units.map(dropUndefined), assets: [...assets.values()] }
}

function dropUndefined(doc: SanityDoc): SanityDoc {
  const out: SanityDoc = { _id: doc._id, _type: doc._type }
  for (const [field, value] of Object.entries(doc)) {
    if (value === undefined) continue
    if (Array.isArray(value) && value.length === 0) continue
    out[field] = value
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// Diff and write
// ---------------------------------------------------------------------------------------------

/** Drops `_rev`, `_createdAt`, `_updatedAt` (and other system fields except `_id`, `_type`, `_key`). */
function withoutSystemFields(doc: SanityDoc): SanityDoc {
  const out: SanityDoc = { _id: doc._id, _type: doc._type }
  for (const [field, value] of Object.entries(doc)) {
    if (field.startsWith('_')) continue
    out[field] = value
  }
  return out
}

export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`)
      .join(',')}}`
  }
  return JSON.stringify(value) ?? 'undefined'
}

export function short(value: unknown): string {
  const text = value === undefined ? '(empty)' : typeof value === 'string' ? JSON.stringify(value) : stable(value)
  return text.length > 90 ? `${text.slice(0, 87)}...` : text
}

function isReference(value: unknown): value is { _ref: string } {
  return typeof value === 'object' && value !== null && '_ref' in value && typeof value._ref === 'string'
}

export type DocChange = { id: string; label: string; status: 'new' | 'changed' | 'unchanged'; fields: string[] }

/** The doc to write: the existing draft (or published doc) with the import's fields replaced. */
function merge(existing: SanityDoc | null, planned: SanityDoc, owned: readonly string[], createOnly: readonly string[]): SanityDoc {
  const base: SanityDoc = { _id: planned._id, _type: planned._type }
  if (existing) {
    for (const [field, value] of Object.entries(existing)) {
      if (field.startsWith('_') || owned.includes(field)) continue
      base[field] = value
    }
  } else {
    for (const field of createOnly) {
      if (planned[field] !== undefined) base[field] = planned[field]
    }
  }
  for (const field of owned) {
    if (planned[field] !== undefined) base[field] = planned[field]
  }
  return base
}

function diff(existing: SanityDoc | null, planned: SanityDoc, owned: readonly string[], label: string): DocChange {
  if (!existing) return { id: planned._id, label, status: 'new', fields: [] }
  const fields = owned
    .filter((field) => stable(existing[field]) !== stable(planned[field]))
    .map((field) => `${field}: ${short(existing[field])} → ${short(planned[field])}`)
  return { id: planned._id, label, status: fields.length > 0 ? 'changed' : 'unchanged', fields }
}

export type WriteResult = {
  changes: DocChange[]
  settingsChanged: boolean
  staleUnits: { id: string; action: 'delete draft' | 'left alone (published)' }[]
  assetsToUpload: PlannedAsset[]
  assetsReused: number
}

async function existingDoc(client: SanityClient, draftId: string): Promise<SanityDoc | null> {
  const publishedId = draftId.slice('drafts.'.length)
  const docs = await client.fetch<SanityDoc[]>(`*[_id in [$draftId, $publishedId]]`, { draftId, publishedId })
  return docs.find((doc) => doc._id === draftId) ?? docs.find((doc) => doc._id === publishedId) ?? null
}

/**
 * Compares the plan with the dataset and, unless `dryRun`, uploads missing assets and writes the drafts in
 * one transaction. Units of this development that the brochure no longer has: drafts made by this tool are
 * deleted; anything published is left alone and reported.
 */
export async function writePlan(
  client: SanityClient,
  plan: Plan,
  options: { dryRun: boolean; importInfo: Record<string, string>; settings: SettingsDoc }
): Promise<WriteResult> {
  const docs = [
    { planned: plan.development, owned: DEVELOPMENT_FIELDS, createOnly: [] as readonly string[], label: 'development' },
    ...plan.units.map((unit) => ({ planned: unit, owned: UNIT_FIELDS, createOnly: UNIT_CREATE_ONLY_FIELDS, label: `unit ${String(unit.unitNumber)}` })),
  ]
  for (const { planned } of docs) {
    if (!planned._id.startsWith('drafts.')) throw new Error(`Refusing to write ${planned._id}: the import writes drafts only`)
  }

  const existing = await Promise.all(docs.map(({ planned }) => existingDoc(client, planned._id)))
  // A unit's development reference is weak until both are published, and publishing strengthens it. Keep
  // whatever form is stored when it points at the same development, so publishing is not a change.
  docs.forEach(({ planned }, index) => {
    const stored = existing[index]?.parentDevelopment
    const next = planned.parentDevelopment
    if (isReference(stored) && isReference(next) && stored._ref === next._ref) planned.parentDevelopment = stored
  })
  const changes = docs.map(({ planned, owned, label }, index) => diff(existing[index], planned, owned, label))

  const devPublishedId = plan.development._id.slice('drafts.'.length)
  const plannedUnitIds = new Set(plan.units.map((unit) => unit._id))
  const currentUnits = await client.fetch<string[]>(`*[_type == "listing" && parentDevelopment._ref == $id]._id`, { id: devPublishedId })
  const staleUnits = currentUnits
    .filter((id) => !plannedUnitIds.has(id.startsWith('drafts.') ? id : `drafts.${id}`))
    .map((id) => ({
      id,
      action: id.startsWith(`drafts.listing-brochure-`) ? ('delete draft' as const) : ('left alone (published)' as const),
    }))

  const assetIds = plan.assets.map((asset) => asset.id)
  const present = new Set(await client.fetch<string[]>(`*[_id in $ids]._id`, { ids: assetIds }))
  const assetsToUpload = plan.assets.filter((asset) => !present.has(asset.id))
  const storedSettings = await client.getDocument<SettingsDoc>(options.settings._id)
  const settingsChanged = !storedSettings || stable(withoutSystemFields(storedSettings)) !== stable(options.settings)
  const result: WriteResult = { changes, settingsChanged, staleUnits, assetsToUpload, assetsReused: plan.assets.length - assetsToUpload.length }

  const docsUnchanged = changes.every((change) => change.status === 'unchanged') && staleUnits.every((s) => s.action !== 'delete draft')
  if (options.dryRun || (docsUnchanged && !settingsChanged)) return result

  for (const asset of assetsToUpload) {
    const uploaded = await client.assets.upload(asset.kind, asset.bytes, { filename: asset.filename, contentType: asset.contentType })
    if (uploaded._id !== asset.id) {
      throw new Error(`Sanity stored ${asset.filename} as ${uploaded._id}, expected ${asset.id}. The asset id scheme changed; update planDocuments.`)
    }
  }

  const transaction = client.transaction()
  transaction.createOrReplace(options.settings)
  if (!docsUnchanged) {
    docs.forEach(({ planned, owned, createOnly }, index) => {
      // Unchanged docs get no draft, so the review only lists what this import changed.
      if (changes[index].status === 'unchanged') return
      const doc = merge(existing[index], planned, owned, createOnly)
      if (planned._type === 'development') doc.brochureImport = options.importInfo
      transaction.createOrReplace(doc)
    })
  }
  for (const stale of staleUnits) {
    if (stale.action === 'delete draft') transaction.delete(stale.id)
  }
  await transaction.commit({ visibility: 'sync' })
  return result
}
