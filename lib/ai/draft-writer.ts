/**
 * Safe draft writes. Only `drafts.<id>` is ever written, through Sanity Actions in one transaction per
 * bundle; published documents are never touched. Only allowlisted (sync/AI-owned) fields are set or
 * unset; Studio-only fields are rejected outright. Slugs are set once and never changed.
 */

import type { Action, SanityClient } from '@sanity/client'
import { InputValueError } from './mapping'

export type DocType = 'development' | 'listing'

export type FieldValue = string | number | boolean | FieldValue[] | { [key: string]: FieldValue }

/** Fields the sync/AI owns on `development` (studio/schemas/development.js). */
export const DEVELOPMENT_FIELDS = [
  'name',
  'address',
  'neighborhood',
  /** From the Project's Building City (`building_city`). */
  'city',
  /** The Project's Primary (else only) associated Company name. */
  'developer',
  /** Sync-owned on developments only: the Project's company is in HALCYON_COMPANY_IDS (user decision 2026-12-13). */
  'isHalcyonProject',
  'projectType',
  'totalUnits',
  'unitsAvailable',
  'estimatedDeliveryDate',
  /** AI marketing headline shown at the top of the development page (6–12 words). */
  'headline',
  'architectureNarrative',
  'sharedAmenities',
  'finishPackages',
  'image',
  'photos',
  'brochureFile',
  'seo',
  'hubspotId',
] as const

/** Fields the sync/AI owns on `listing` (units and standalone listings). */
export const LISTING_FIELDS = [
  'address',
  'neighborhood',
  'city',
  'listingType',
  'parentDevelopment',
  'unitNumber',
  'price',
  'beds',
  'baths',
  'sqft',
  'statusType',
  'mlsNumber',
  'hoaMonthly',
  'annualTaxes',
  'parking',
  'outdoorSpace',
  'exposure',
  'floor',
  'floorplanFile',
  'floorplanImage',
  'rooms',
  'description',
  'photos',
  'image',
  'seo',
  /** Only when HubSpot has a brochure (or to clear one the pipeline set): hand-set links are never touched. */
  'brochureUrl',
  'hubspotId',
] as const

/**
 * Set by a developer in Studio only. The pipeline never sets or unsets these, except where a type's allowlist
 * names one (`isHalcyonProject` is sync-owned on `development`, Studio-only on `listing`).
 */
export const STUDIO_ONLY_FIELDS = [
  'featured',
  'featuredOrder',
  'isHalcyonProject',
  'halcyonOrder',
  'soldOrder',
  'closingHighlight',
  'closingHighlightDetails',
  'closingHighlightOrder',
  'representation',
  'customRepresentationLabel',
] as const

/** Units never carry building data: these stay off unit drafts (read via parentDevelopment->). */
export const UNIT_EXCLUDED_FIELDS = ['address', 'neighborhood', 'city'] as const

export type DevelopmentField = (typeof DEVELOPMENT_FIELDS)[number]
export type ListingField = (typeof LISTING_FIELDS)[number]

export function allowedFields(type: DocType): readonly string[] {
  return type === 'development' ? DEVELOPMENT_FIELDS : LISTING_FIELDS
}

/** Throws on any key outside the allowlist for the type (slug is handled separately, create-once). */
export function assertAllowlisted(type: DocType, keys: readonly string[]): void {
  const allowed = new Set(allowedFields(type))
  const studioOnly = new Set<string>(STUDIO_ONLY_FIELDS.filter((field) => !allowed.has(field)))
  for (const key of keys) {
    if (studioOnly.has(key)) throw new Error(`Draft writer refuses Studio-only field "${key}" on ${type}`)
    if (!allowed.has(key)) throw new Error(`Draft writer refuses non-allowlisted field "${key}" on ${type}`)
  }
}

// ---------------------------------------------------------------------------------------------
// Ids
// ---------------------------------------------------------------------------------------------

const DOCUMENT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/

export function deterministicDocumentId(type: DocType, hubspotId: string): string {
  if (!/^\d+$/.test(hubspotId)) throw new Error(`HubSpot record id must be numeric, got "${hubspotId}"`)
  return `${type}-hs-${hubspotId}`
}

/** HubSpot `sanity_id` when set (must be a published id: no dots, no drafts. prefix), else deterministic. */
export function resolveDocumentId(type: DocType, hubspotId: string, sanityId: string | null): string {
  if (sanityId === null) return deterministicDocumentId(type, hubspotId)
  const trimmed = sanityId.trim()
  if (!DOCUMENT_ID.test(trimmed)) {
    throw new InputValueError(
      `Website Record ID (sanity_id) "${sanityId}" on HubSpot record ${hubspotId} is not a Sanity document id. ` +
        'Clear it so the sync can set it.'
    )
  }
  return trimmed
}

export function draftIdFor(publishedId: string): string {
  return `drafts.${publishedId}`
}

// ---------------------------------------------------------------------------------------------
// Existing documents
// ---------------------------------------------------------------------------------------------

export type ExistingDoc = {
  _id: string
  _type: string
  _rev: string
  hubspotId: string | null
  slug: string | null
  parentRef: string | null
  description: string | null
  headline: string | null
  architectureNarrative: string | null
  finishPackages: { title: string; items: string[] | null }[] | null
  seoTitle: string | null
  seoDescription: string | null
  brochureUrl: string | null
}

export type ExistingPair = { draft: ExistingDoc | null; published: ExistingDoc | null }

const EXISTING_PROJECTION = `{
  _id, _type, _rev, hubspotId,
  "slug": slug.current,
  "parentRef": parentDevelopment._ref,
  description, headline, architectureNarrative,
  "finishPackages": finishPackages[]{title, items},
  "seoTitle": seo.title, "seoDescription": seo.description,
  brochureUrl
}`

export async function fetchExisting(client: SanityClient, publishedIds: string[]): Promise<Map<string, ExistingPair>> {
  const ids = publishedIds.flatMap((id) => [id, draftIdFor(id)])
  const docs = await client.fetch<ExistingDoc[]>(`*[_id in $ids]${EXISTING_PROJECTION}`, { ids })
  const pairs = new Map<string, ExistingPair>(publishedIds.map((id) => [id, { draft: null, published: null }]))
  for (const doc of docs) {
    const publishedId = doc._id.startsWith('drafts.') ? doc._id.slice('drafts.'.length) : doc._id
    const pair = pairs.get(publishedId)
    if (!pair) throw new Error(`Unexpected document ${doc._id} in existing-document query`)
    if (doc._id.startsWith('drafts.')) pair.draft = doc
    else pair.published = doc
  }
  return pairs
}

/** The current copy an agent reviewed: the draft when there is one, else the published doc. */
export function currentDoc(pair: ExistingPair): ExistingDoc | null {
  return pair.draft ?? pair.published
}

export function verifyExisting(pair: ExistingPair, type: DocType, hubspotId: string, publishedId: string): void {
  for (const doc of [pair.draft, pair.published]) {
    if (!doc) continue
    if (doc._type !== type) {
      throw new Error(`Sanity document ${doc._id} is a ${doc._type}, but HubSpot record ${hubspotId} needs a ${type}`)
    }
    if (doc.hubspotId !== null && doc.hubspotId !== hubspotId) {
      throw new Error(
        `Sanity document ${doc._id} belongs to HubSpot record ${doc.hubspotId}, not ${hubspotId}. ` +
          `Check the Website Record ID (sanity_id) on HubSpot record ${hubspotId} (it points to ${publishedId}).`
      )
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Slugs
// ---------------------------------------------------------------------------------------------

export type SlugScope = { kind: 'top' } | { kind: 'unit'; parentId: string }

/** Ids of other documents (draft or published) that already use the slug in the same URL namespace. */
export async function findSlugCollisions(
  client: SanityClient,
  slug: string,
  scope: SlugScope,
  publishedId: string
): Promise<string[]> {
  const own = [publishedId, draftIdFor(publishedId)]
  if (scope.kind === 'top') {
    // Developments and standalone listings share /inventory/<slug>.
    return client.fetch<string[]>(
      `*[_type in ["development", "listing"] && !defined(parentDevelopment) && slug.current == $slug && !(_id in $own) && !(_id in path("versions.**"))]._id`,
      { slug, own }
    )
  }
  return client.fetch<string[]>(
    `*[_type == "listing" && parentDevelopment._ref == $parentId && slug.current == $slug && !(_id in $own) && !(_id in path("versions.**"))]._id`,
    { slug, own, parentId: scope.parentId }
  )
}

// ---------------------------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------------------------

export type DraftSpec = {
  type: DocType
  publishedId: string
  hubspotId: string
  /** Allowlisted fields: a value sets it, undefined unsets it. Keys not present are left alone. */
  fields: Record<string, FieldValue | undefined>
  /** Fields waiting on an upload that a dry run skipped: neither set nor unset. */
  pending: string[]
  /** Slug for a document that has none yet. Never applied when one exists. */
  slug: string
}

export type PlannedAction = { action: Action; mode: 'create' | 'edit'; slugSet: boolean; slug: string }

export function existingSlug(pair: ExistingPair): string | null {
  return pair.draft?.slug ?? pair.published?.slug ?? null
}

/** Pure: turns a spec + the existing docs into a create or edit action on the draft. */
export function planDraftAction(spec: DraftSpec, pair: ExistingPair): PlannedAction {
  const keys = Object.keys(spec.fields)
  assertAllowlisted(spec.type, keys)
  for (const pending of spec.pending) {
    if (!keys.includes(pending)) throw new Error(`Pending field "${pending}" is not in the spec for ${spec.publishedId}`)
  }
  if (spec.fields.hubspotId !== spec.hubspotId) {
    throw new Error(`Spec for ${spec.publishedId} must set hubspotId to ${spec.hubspotId}`)
  }

  const set: Record<string, FieldValue> = {}
  const unset: string[] = []
  for (const key of keys) {
    if (spec.pending.includes(key)) continue
    const value = spec.fields[key]
    if (value === undefined) unset.push(key)
    else set[key] = value
  }

  const draftId = draftIdFor(spec.publishedId)
  const currentSlug = existingSlug(pair)
  const slugSet = currentSlug === null
  if (slugSet) set.slug = { _type: 'slug', current: spec.slug }
  const slug = currentSlug ?? spec.slug

  if (!pair.draft && !pair.published) {
    return {
      mode: 'create',
      slugSet,
      slug,
      action: {
        actionType: 'sanity.action.document.create',
        publishedId: spec.publishedId,
        attributes: { _id: draftId, _type: spec.type, ...set },
        ifExists: 'fail',
      },
    }
  }
  return {
    mode: 'edit',
    slugSet,
    slug,
    action: {
      actionType: 'sanity.action.document.edit',
      draftId,
      publishedId: spec.publishedId,
      // The Actions API rejects ifRevisionID on edit patches; assertRevisionsUnchanged() runs just before the write.
      patch: { set, ...(unset.length > 0 ? { unset } : {}) },
    },
  }
}

/** Every action must target a draft id; anything else is a bug. */
export function assertDraftOnly(actions: Action[]): void {
  for (const action of actions) {
    if (action.actionType === 'sanity.action.document.create') {
      if (action.attributes._id !== draftIdFor(action.publishedId)) {
        throw new Error(`Create action for ${action.publishedId} does not target its draft`)
      }
    } else if (action.actionType === 'sanity.action.document.edit') {
      if (action.draftId !== draftIdFor(action.publishedId)) {
        throw new Error(`Edit action for ${action.publishedId} does not target its draft`)
      }
    } else {
      throw new Error(`The draft writer only creates or edits drafts, not ${action.actionType}`)
    }
  }
}

/**
 * Edit actions carry no revision guard, so right before the write every draft/published doc read at the
 * start of the run is read again: a doc created, changed or deleted in the meantime (a Studio edit, another
 * run) aborts the write. Not atomic, but it narrows the window to the time between this read and the write.
 */
export async function assertRevisionsUnchanged(client: SanityClient, existing: Map<string, ExistingPair>): Promise<void> {
  const expected = new Map<string, string>()
  const ids: string[] = []
  for (const [publishedId, pair] of existing) {
    ids.push(publishedId, draftIdFor(publishedId))
    if (pair.draft) expected.set(pair.draft._id, pair.draft._rev)
    if (pair.published) expected.set(pair.published._id, pair.published._rev)
  }
  const current = await client.fetch<{ _id: string; _rev: string }[]>(`*[_id in $ids]{_id, _rev}`, { ids })
  const currentById = new Map(current.map((doc) => [doc._id, doc._rev]))
  const changed = ids.filter((id) => expected.get(id) !== currentById.get(id))
  if (changed.length > 0) {
    throw new Error(`These documents changed while the AI draft was being built, so nothing was written: ${changed.join(', ')}. Run it again.`)
  }
}

/** One transaction for the whole bundle. Returns the transaction id. */
export async function writeDrafts(client: SanityClient, actions: Action[], options: { dryRun: boolean }): Promise<string> {
  if (actions.length === 0) throw new Error('No draft actions to write')
  assertDraftOnly(actions)
  const result = await client.action(actions, { dryRun: options.dryRun })
  if (!result.transactionId) throw new Error('Sanity did not return a transaction id for the draft write')
  return result.transactionId
}
