/**
 * Review, unit edits, publish and discard for the property import tool (/client/property-import).
 * Server-only: uses the write token. Publishing and discarding go through the Sanity Actions API, so the
 * development and its units change together in one transaction.
 */
import type { SanityClient } from '@sanity/client'
import type { DiscardAction, PublishAction } from '@sanity/client'
import { developmentId, short, stable, type SanityDoc } from './sanity'
import { UNIT_STATUSES, importSettingsOf, listSettings, loadSettings, type ImportSettings, type UnitStatus } from './settings'

export type UnitRow = {
  id: string
  unitNumber: string
  price: string | null
  statusType: UnitStatus | null
  mlsNumber: string | null
  hasDraft: boolean
  isPublished: boolean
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
      return {
        id,
        unitNumber: text(doc.unitNumber) ?? id,
        price: text(doc.price),
        statusType: unitStatus(doc.statusType),
        mlsNumber: text(doc.mlsNumber),
        hasDraft: versions.draft !== null,
        isPublished: versions.published !== null,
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

/** Saves price, status and MLS number on the unit's draft (made from the published unit if needed). */
export async function saveUnitDetails(client: SanityClient, slug: string, unitId: string, details: UnitDetails): Promise<void> {
  const { units } = await propertyDocs(client, slug)
  const versions = units.get(unitId)
  if (!versions) throw new Error(`Unit ${unitId} does not belong to ${slug}.`)
  const base = versions.draft ?? versions.published
  if (!base) throw new Error(`Unit ${unitId} has no versions`)

  const draft: SanityDoc = { ...base, _id: `drafts.${unitId}` }
  delete draft._rev
  delete draft._createdAt
  delete draft._updatedAt
  draft.statusType = details.statusType
  for (const [field, value] of [['price', details.price], ['mlsNumber', details.mlsNumber]] as const) {
    if (value === null) delete draft[field]
    else draft[field] = value
  }
  const unchanged = ['price', 'statusType', 'mlsNumber'].every((field) => stable(base[field]) === stable(draft[field]))
  if (unchanged) return
  await client.createOrReplace(draft, { visibility: 'sync' })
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
