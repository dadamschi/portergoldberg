/**
 * Review, unit edits, publish and discard for the property import tool (/client/property-import).
 * Server-only: uses the write token. Publishing and discarding go through the Sanity Actions API, so the
 * development and its units change together in one transaction.
 */
import type { SanityClient } from '@sanity/client'
import type { DiscardAction, PublishAction } from '@sanity/client'
import { developmentId, short, stable, type SanityDoc } from './sanity'
import { UNIT_STATUSES, importSettingsOf, listSettings, loadSettings, settingsId, type FloorPlanOverride, type ImportSettings, type UnitStatus } from './settings'

export type UnitRow = {
  id: string
  unitNumber: string
  price: string | null
  statusType: UnitStatus | null
  mlsNumber: string | null
  hasDraft: boolean
  isPublished: boolean
  /** The plan the unit shows now (draft first), as a CDN URL with its size. */
  floorPlan: { url: string; width: number; height: number } | null
  /** Set when the plan was replaced in the tool, instead of coming from the brochure. */
  replacedPlan: { fileName: string } | null
}

export type PendingChange = { id: string; label: string; kind: 'new' | 'changed'; fields: string[] }

export type PropertyReview = {
  slug: string
  settings: ImportSettings
  developmentId: string
  address: string | null
  isPublished: boolean
  units: UnitRow[]
  pending: PendingChange[]
  lastImport: { fileName: string; importedAt: string } | null
}

export type PropertySummary = {
  slug: string
  address: string | null
  state: 'not imported' | 'draft only' | 'published' | 'unpublished changes'
  updatedAt: string
}

/** The Actions API needs a newer API version than the rest of the site's queries. */
const ACTIONS_API_VERSION = '2025-02-19'

/** Runs actions in one transaction, turning Sanity's error responses into readable messages. */
async function runActions(client: SanityClient, actions: (PublishAction | DiscardAction)[], what: string): Promise<void> {
  try {
    await client.withConfig({ apiVersion: ACTIONS_API_VERSION }).action(actions)
  } catch (error) {
    const body = typeof error === 'object' && error !== null && 'responseBody' in error ? String(error.responseBody) : null
    throw new Error(`Sanity could not ${what}: ${body ?? (error instanceof Error ? error.message : String(error))}`, { cause: error })
  }
}

const publishedIdOf = (id: string) => (id.startsWith('drafts.') ? id.slice('drafts.'.length) : id)

type Versions = { draft: SanityDoc | null; published: SanityDoc | null }

/** Draft and published versions of the development and each of its units, by published id. */
async function propertyDocs(client: SanityClient, slug: string): Promise<{ development: Versions; units: Map<string, Versions> }> {
  const devId = developmentId(slug)
  const docs = await client.fetch<SanityDoc[]>(
    `*[_id in [$id, "drafts." + $id] || (_type == "listing" && parentDevelopment._ref == $id)]`,
    { id: devId }
  )
  const development: Versions = { draft: null, published: null }
  const units = new Map<string, Versions>()
  for (const doc of docs) {
    const isDraft = doc._id.startsWith('drafts.')
    if (doc._id.startsWith('versions.')) continue
    const target = publishedIdOf(doc._id) === devId ? development : units.get(publishedIdOf(doc._id)) ?? { draft: null, published: null }
    if (isDraft) target.draft = doc
    else target.published = doc
    if (target !== development) units.set(publishedIdOf(doc._id), target)
  }
  return { development, units }
}

const SYSTEM_FIELD = /^_/

function pendingChange(id: string, label: string, versions: Versions): PendingChange | null {
  if (!versions.draft) return null
  if (!versions.published) return { id, label, kind: 'new', fields: [] }
  const fields = new Set([...Object.keys(versions.draft), ...Object.keys(versions.published)].filter((field) => !SYSTEM_FIELD.test(field)))
  const changed = [...fields]
    .filter((field) => field !== 'brochureImport' && field !== 'parentDevelopment')
    .filter((field) => stable(versions.draft?.[field]) !== stable(versions.published?.[field]))
    .sort()
    .map((field) => `${field}: ${short(versions.published?.[field])} → ${short(versions.draft?.[field])}`)
  return { id, label, kind: 'changed', fields: changed }
}

const IMAGE_ASSET_ID = /^image-([a-f0-9]+)-(\d+)x(\d+)-([a-z]+)$/

/** CDN URL and size of an image asset, read from its id (Sanity ids carry the hash, size and format). */
function imageAssetInfo(client: SanityClient, assetId: string): { url: string; width: number; height: number } {
  const match = IMAGE_ASSET_ID.exec(assetId)
  if (!match) throw new Error(`Unexpected image asset id "${assetId}"`)
  const [, hash, width, height, format] = match
  const { projectId, dataset } = client.config()
  if (!projectId || !dataset) throw new Error('The Sanity client has no project id or dataset')
  return { url: `https://cdn.sanity.io/images/${projectId}/${dataset}/${hash}-${width}x${height}.${format}`, width: Number(width), height: Number(height) }
}

function floorPlanRef(doc: SanityDoc): string | null {
  const image = doc.floorplanImage as { asset?: { _ref?: unknown } } | undefined
  return typeof image?.asset?._ref === 'string' ? image.asset._ref : null
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

function unitStatus(value: unknown): UnitStatus | null {
  return UNIT_STATUSES.find((status) => status === value) ?? null
}

export async function loadPropertyReview(client: SanityClient, slug: string): Promise<PropertyReview | null> {
  const settings = await loadSettings(client, slug)
  if (!settings) return null
  const { development, units } = await propertyDocs(client, slug)
  const devDoc = development.draft ?? development.published
  const brochureImport = devDoc?.brochureImport as { fileName?: string; importedAt?: string } | undefined

  const unitRows: UnitRow[] = [...units.entries()]
    .map(([id, versions]) => {
      const doc = versions.draft ?? versions.published
      if (!doc) throw new Error(`Unit ${id} has no versions`)
      const unitNumber = text(doc.unitNumber) ?? id
      const planRef = floorPlanRef(doc)
      const replaced = settings.floorPlans.find((plan) => plan.unitNumber === unitNumber)
      return {
        id,
        unitNumber,
        price: text(doc.price),
        statusType: unitStatus(doc.statusType),
        mlsNumber: text(doc.mlsNumber),
        hasDraft: versions.draft !== null,
        isPublished: versions.published !== null,
        floorPlan: planRef ? imageAssetInfo(client, planRef) : null,
        replacedPlan: replaced ? { fileName: replaced.fileName } : null,
      }
    })
    .sort((a, b) => a.unitNumber.localeCompare(b.unitNumber, 'en', { numeric: true }))

  const pending = [
    pendingChange(developmentId(slug), 'Development', development),
    ...unitRows.map((row) => {
      const versions = units.get(row.id)
      if (!versions) throw new Error(`Unit ${row.id} disappeared`)
      return pendingChange(row.id, `Unit ${row.unitNumber}`, versions)
    }),
  ].filter((change): change is PendingChange => change !== null)

  return {
    slug,
    settings: importSettingsOf(settings),
    developmentId: developmentId(slug),
    address: text(devDoc?.address),
    isPublished: development.published !== null,
    units: unitRows,
    pending,
    lastImport:
      brochureImport?.fileName && brochureImport.importedAt
        ? { fileName: brochureImport.fileName, importedAt: brochureImport.importedAt }
        : null,
  }
}

export async function listProperties(client: SanityClient): Promise<PropertySummary[]> {
  const settings = await listSettings(client)
  return Promise.all(
    settings.map(async ({ slug, updatedAt }) => {
      const { development, units } = await propertyDocs(client, slug)
      const anyDraft = development.draft !== null || [...units.values()].some((versions) => versions.draft !== null)
      const devDoc = development.draft ?? development.published
      const state: PropertySummary['state'] = !devDoc
        ? 'not imported'
        : !development.published
          ? 'draft only'
          : anyDraft
            ? 'unpublished changes'
            : 'published'
      return { slug, address: text(devDoc?.address), state, updatedAt }
    })
  )
}

export type UnitDetails = { price: string | null; statusType: UnitStatus; mlsNumber: string | null }

/** The unit's current version and a draft copy of it to edit (made from the published unit if needed). */
async function unitForEdit(client: SanityClient, slug: string, unitId: string): Promise<{ base: SanityDoc; draft: SanityDoc }> {
  const { units } = await propertyDocs(client, slug)
  const versions = units.get(unitId)
  if (!versions) throw new Error(`Unit ${unitId} does not belong to ${slug}.`)
  const base = versions.draft ?? versions.published
  if (!base) throw new Error(`Unit ${unitId} has no versions`)
  const draft: SanityDoc = { ...base, _id: `drafts.${unitId}` }
  delete draft._rev
  delete draft._createdAt
  delete draft._updatedAt
  return { base, draft }
}

/** Saves price, status and MLS number on the unit's draft (made from the published unit if needed). */
export async function saveUnitDetails(client: SanityClient, slug: string, unitId: string, details: UnitDetails): Promise<void> {
  const { base, draft } = await unitForEdit(client, slug, unitId)
  draft.statusType = details.statusType
  for (const [field, value] of [['price', details.price], ['mlsNumber', details.mlsNumber]] as const) {
    if (value === null) delete draft[field]
    else draft[field] = value
  }
  const unchanged = ['price', 'statusType', 'mlsNumber'].every((field) => stable(base[field]) === stable(draft[field]))
  if (unchanged) return
  await client.createOrReplace(draft, { visibility: 'sync' })
}

/** Below this width a plan still looks soft on the page (shown about 740px wide, twice that on sharp screens). */
const SHARP_PLAN_WIDTH = 1400

const PLAN_SIGNATURES: { type: string; matches: (bytes: Buffer) => boolean }[] = [
  { type: 'image/png', matches: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { type: 'image/jpeg', matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: 'image/webp', matches: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
]

/**
 * Puts a sharper floor plan on the unit's draft and records it in the import settings, so every later
 * import keeps it instead of the brochure image. One transaction: the draft and the settings change together.
 * Returns a message for the tool, with a warning when the new plan is still small.
 */
export async function replaceFloorPlan(
  client: SanityClient,
  slug: string,
  unitId: string,
  upload: { bytes: Buffer; fileName: string }
): Promise<string> {
  const contentType = PLAN_SIGNATURES.find((signature) => signature.matches(upload.bytes))?.type
  if (!contentType) throw new Error('The floor plan must be a PNG, JPEG or WebP image.')

  const settings = await loadSettings(client, slug)
  if (!settings) throw new Error(`No property "${slug}" is set up for import.`)
  const { draft } = await unitForEdit(client, slug, unitId)
  const unitNumber = text(draft.unitNumber)
  if (!unitNumber) throw new Error(`Unit ${unitId} has no unit number`)

  const asset = await client.assets.upload('image', upload.bytes, { filename: `${slug}-plan-${unitNumber.toLowerCase()}-replaced.${contentType.slice('image/'.length)}`, contentType })
  const dimensions = asset.metadata?.dimensions
  if (!dimensions) throw new Error(`Sanity returned no dimensions for ${asset._id}`)

  const existing = settings.floorPlans.find((plan) => plan.unitNumber === unitNumber)
  const override: FloorPlanOverride = {
    _key: `plan-${unitNumber.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    unitNumber,
    assetId: asset._id,
    // Replacing twice still restores the brochure plan, not the first replacement.
    previousAssetId: existing ? existing.previousAssetId : floorPlanRef(draft),
    fileName: upload.fileName,
    replacedAt: new Date().toISOString(),
  }
  draft.floorplanImage = { _type: 'image', asset: { _type: 'reference', _ref: asset._id }, alt: `Unit ${unitNumber} floor plan, ${text(draft.address) ?? slug}` }

  await client
    .transaction()
    .createOrReplace(draft)
    .patch(settingsId(slug), (patch) => patch.set({ floorPlans: [...settings.floorPlans.filter((plan) => plan.unitNumber !== unitNumber), override] }))
    .commit({ visibility: 'sync' })

  const size = `${dimensions.width} × ${dimensions.height} px`
  return dimensions.width < SHARP_PLAN_WIDTH
    ? `Replaced as a draft (${size}). This plan is still small and may look soft; a file at least ${SHARP_PLAN_WIDTH} px wide looks sharp.`
    : `Replaced as a draft (${size}).`
}

/** Puts the brochure's floor plan back on the unit's draft and forgets the replacement. */
export async function restoreBrochureFloorPlan(client: SanityClient, slug: string, unitId: string): Promise<void> {
  const settings = await loadSettings(client, slug)
  if (!settings) throw new Error(`No property "${slug}" is set up for import.`)
  const { draft } = await unitForEdit(client, slug, unitId)
  const unitNumber = text(draft.unitNumber)
  const replaced = settings.floorPlans.find((plan) => plan.unitNumber === unitNumber)
  if (!replaced) throw new Error(`Unit ${unitNumber ?? unitId} uses the brochure floor plan already.`)

  if (replaced.previousAssetId) {
    draft.floorplanImage = { _type: 'image', asset: { _type: 'reference', _ref: replaced.previousAssetId }, alt: `Unit ${replaced.unitNumber} floor plan, ${text(draft.address) ?? slug}` }
  } else {
    delete draft.floorplanImage
  }
  await client
    .transaction()
    .createOrReplace(draft)
    .patch(settingsId(slug), (patch) => patch.set({ floorPlans: settings.floorPlans.filter((plan) => plan !== replaced) }))
    .commit({ visibility: 'sync' })
}

/**
 * Publishes every draft of the property (development first, then units) in one Actions transaction.
 * Returns the published ids, so the caller can revalidate their pages.
 */
export async function publishProperty(client: SanityClient, slug: string): Promise<{ published: string[]; unitSlugs: string[] }> {
  const devId = developmentId(slug)
  const { development, units } = await propertyDocs(client, slug)
  if (!development.draft && !development.published) throw new Error('There is no development to publish yet. Import the brochure first.')

  const actions: PublishAction[] = []
  if (development.draft) {
    actions.push({ actionType: 'sanity.action.document.publish', draftId: `drafts.${devId}`, publishedId: devId, ifDraftRevisionId: String(development.draft._rev) })
  }
  for (const [id, versions] of units) {
    if (versions.draft) {
      actions.push({ actionType: 'sanity.action.document.publish', draftId: `drafts.${id}`, publishedId: id, ifDraftRevisionId: String(versions.draft._rev) })
    }
  }
  if (actions.length === 0) throw new Error('Nothing to publish: there are no unpublished changes.')
  await runActions(client, actions, 'publish')

  const unitSlugs = [...units.values()]
    .map((versions) => (versions.draft ?? versions.published)?.slug)
    .map((value) => (typeof value === 'object' && value !== null && 'current' in value && typeof value.current === 'string' ? value.current : null))
    .filter((value): value is string => value !== null)
  return { published: actions.map((action) => action.publishedId), unitSlugs }
}

/** Deletes every draft of the property in one Actions transaction. Published versions stay as they are. */
export async function discardChanges(client: SanityClient, slug: string): Promise<{ discarded: string[] }> {
  const devId = developmentId(slug)
  const { development, units } = await propertyDocs(client, slug)
  const actions: DiscardAction[] = []
  // Units first: a unit draft must not outlive the development draft it points at.
  for (const [id, versions] of units) {
    if (versions.draft) actions.push({ actionType: 'sanity.action.document.discard', draftId: `drafts.${id}` })
  }
  if (development.draft) actions.push({ actionType: 'sanity.action.document.discard', draftId: `drafts.${devId}` })
  if (actions.length === 0) throw new Error('Nothing to discard: there are no unpublished changes.')
  await runActions(client, actions, 'discard the drafts')
  return { discarded: actions.map((action) => action.draftId) }
}
