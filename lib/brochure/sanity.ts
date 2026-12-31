/**
 * Maps a verified extraction onto the `development` and unit `listing` schemas and writes them as drafts.
 * Ids are fixed per slug, `_key`s are derived from content, and assets are named by their hash, so a re-run
 * with the same PDFs changes nothing. Never publishes, never writes a published document.
 */
import { createHash } from 'node:crypto'
import { createClient, type SanityClient } from '@sanity/client'
import type { BrochureExtraction } from './extraction'
import type { PdfDocument, PdfImage } from './pdf'
import { IMPORT_OWNED_SETTINGS, type FloorPlanOverride, type ImportSettings, type ImportSettingsDoc } from './settings'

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

/**
 * A unit's reference to its development while the development may have no published version (a first
 * import, or a property taken off the website). Weak, so Sanity accepts it; publishing makes it strong.
 * Studio writes the same shape for a reference to a draft.
 */
export function weakDevelopmentReference(devId: string): Reference & { _weak: true; _strengthenOnPublish: { type: 'development' } } {
  return { _type: 'reference', _ref: devId, _weak: true, _strengthenOnPublish: { type: 'development' } }
}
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
      // Weak until publish: the development may be a draft only.
      parentDevelopment: weakDevelopmentReference(devId),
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

/** A unit of this development that the brochure no longer has. */
export type StaleUnit = {
  /** Published id. */
  id: string
  unitNumber: string
  /** Still on the website. The import leaves it alone; take it off in the tool's units table. */
  live: boolean
  /** It was never published (or is off the website), so its draft was deleted. */
  draftDeleted: boolean
}

export type WriteResult = {
  changes: DocChange[]
  settingsChanged: boolean
  staleUnits: StaleUnit[]
  assetsToUpload: PlannedAsset[]
  assetsReused: number
}

/** Units pointing at the development that are not in the plan, one entry per unit. */
export function findStaleUnits(current: { _id: string; unitNumber?: string }[], plannedDraftIds: Set<string>): StaleUnit[] {
  const byId = new Map<string, StaleUnit>()
  for (const doc of current) {
    if (doc._id.startsWith('versions.')) continue
    const isDraft = doc._id.startsWith('drafts.')
    const id = isDraft ? doc._id.slice('drafts.'.length) : doc._id
    if (plannedDraftIds.has(`drafts.${id}`)) continue
    const unit = byId.get(id) ?? { id, unitNumber: doc.unitNumber ?? id, live: false, draftDeleted: false }
    if (isDraft) unit.draftDeleted = id.startsWith('listing-brochure-')
    else unit.live = true
    byId.set(id, unit)
  }
  // A unit that is still live keeps its draft too: the tool keeps a draft of every live page.
  return [...byId.values()].map((unit) => (unit.live ? { ...unit, draftDeleted: false } : unit))
}

async function existingDoc(client: SanityClient, draftId: string): Promise<SanityDoc | null> {
  const publishedId = draftId.slice('drafts.'.length)
  const docs = await client.fetch<SanityDoc[]>(`*[_id in [$draftId, $publishedId]]`, { draftId, publishedId })
  return docs.find((doc) => doc._id === draftId) ?? docs.find((doc) => doc._id === publishedId) ?? null
}

/**
 * Compares the plan with the dataset and, unless `dryRun`, uploads missing assets and writes the drafts in
 * one transaction. Units of this development that the brochure no longer has: a draft that was never
 * published is deleted; a unit that is live is left alone and reported.
 *
 * The slow part (asset uploads) runs first and the current documents are read right before the write, so
 * a price or status saved in the tool while the import ran is kept.
 */
export async function writePlan(
  client: SanityClient,
  plan: Plan,
  options: { dryRun: boolean; importInfo: Record<string, string>; settings: ImportSettingsDoc }
): Promise<WriteResult> {
  const docs = [
    { planned: plan.development, owned: DEVELOPMENT_FIELDS, createOnly: [] as readonly string[], label: 'development' },
    ...plan.units.map((unit) => ({ planned: unit, owned: UNIT_FIELDS, createOnly: UNIT_CREATE_ONLY_FIELDS, label: `unit ${String(unit.unitNumber)}` })),
  ]
  for (const { planned } of docs) {
    if (!planned._id.startsWith('drafts.')) throw new Error(`Refusing to write ${planned._id}: the import writes drafts only`)
  }

  const assetIds = plan.assets.map((asset) => asset.id)
  const present = new Set(await client.fetch<string[]>(`*[_id in $ids]._id`, { ids: assetIds }))
  const assetsToUpload = plan.assets.filter((asset) => !present.has(asset.id))
  if (!options.dryRun) {
    for (const asset of assetsToUpload) {
      const uploaded = await client.assets.upload(asset.kind, asset.bytes, { filename: asset.filename, contentType: asset.contentType })
      if (uploaded._id !== asset.id) {
        throw new Error(`Sanity stored ${asset.filename} as ${uploaded._id}, expected ${asset.id}. The asset id scheme changed; update planDocuments.`)
      }
    }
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
  const currentUnits = await client.fetch<{ _id: string; unitNumber?: string }[]>(
    `*[_type == "listing" && parentDevelopment._ref == $id]{ _id, unitNumber }`,
    { id: devPublishedId }
  )
  const staleUnits = findStaleUnits(currentUnits, new Set(plan.units.map((unit) => unit._id)))

  const storedSettings = await client.getDocument<Record<string, unknown>>(options.settings._id)
  const nextSettings: Record<string, unknown> = options.settings
  const settingsChanged = !storedSettings || IMPORT_OWNED_SETTINGS.some((field) => stable(storedSettings[field]) !== stable(nextSettings[field]))
  const result: WriteResult = { changes, settingsChanged, staleUnits, assetsToUpload, assetsReused: plan.assets.length - assetsToUpload.length }

  const docsUnchanged = changes.every((change) => change.status === 'unchanged') && staleUnits.every((stale) => !stale.draftDeleted)
  if (options.dryRun || (docsUnchanged && !settingsChanged)) return result

  const transaction = client.transaction()
  if (storedSettings) {
    // Only the import's own fields: replaced floor plans and what is off the website stay as they are now.
    const owned = Object.fromEntries(IMPORT_OWNED_SETTINGS.filter((field) => nextSettings[field] !== undefined).map((field) => [field, nextSettings[field]]))
    const deleted = new Set(staleUnits.filter((stale) => stale.draftDeleted).map((stale) => stale.id))
    const held = Array.isArray(storedSettings.unpublishedUnits) ? storedSettings.unpublishedUnits.filter((id): id is string => typeof id === 'string') : []
    transaction.patch(options.settings._id, {
      set: held.some((id) => deleted.has(id)) ? { ...owned, unpublishedUnits: held.filter((id) => !deleted.has(id)) } : owned,
    })
  } else {
    transaction.create(options.settings)
  }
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
    if (stale.draftDeleted) transaction.delete(`drafts.${stale.id}`)
  }
  await transaction.commit({ visibility: 'sync' })
  return result
}
