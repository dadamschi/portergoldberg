/**
 * Pure state-machine logic for the listing sync: which transition a website_status asks for, the steps of
 * each transition, idempotency keys, structured-field value diffs, and the Sanity action plans for
 * publish / unpublish / incremental sync. No I/O here (scripts/pipeline/check-sync.ts tests it).
 */

import type { Action, PatchOperations } from '@sanity/client'
import type { ListingStatusType } from '../../types'
import { InputValueError, mapListingStatus, mapPrice } from '../ai/mapping'
import type { ListingRecord } from '../hubspot/records'
import { listingStatusLabel, NEVER_PUBLISHED_LISTING_STATUSES, type WebsiteStatus } from '../hubspot/listing-properties'
import { propertyPath, standaloneListingPath, unitPath } from '../inventory'

// ---------------------------------------------------------------------------------------------
// Transitions and steps
// ---------------------------------------------------------------------------------------------

export type Transition = 'generate' | 'publish' | 'unpublish' | 'incremental'

/**
 * Driver statuses (Development or standalone Listing) the engine acts on. Everything else waits.
 * `incremental` (no AI, no status change): structured fields onto the existing docs, take-downs of excluded
 * units, and the "Website Out of Date" check. Draft Ready and Published drivers both get it.
 */
export function transitionFor(status: WebsiteStatus | null): Transition | null {
  switch (status) {
    case 'generate_ai_draft':
      return 'generate'
    case 'publish_to_website':
      return 'publish'
    case 'unpublish':
      return 'unpublish'
    case 'published':
    case 'draft_ready':
      return 'incremental'
    case 'internal_only':
    case 'sync_error':
    case null:
      return null
  }
}

/** Order of work in a run: take pages down first, then publish, then structured sync, then (one) AI draft. */
export const TRANSITION_PRIORITY: Record<Transition, number> = { unpublish: 0, publish: 1, incremental: 2, generate: 3 }

/**
 * Steps per keyed transition. The website_status flip is always last: until it lands the record stays in its
 * action status, so a crashed run is picked up again with the same key and repeats only the unfinished tail.
 * Generate's `baseline` stores the fingerprint of the exact build input (computed in `build`, kept in its output)
 * in `pipelineFingerprint.<id>`, the reference for the out-of-date check. Its `hubspot-fields` also writes the AI
 * (and adopted) text into the EMPTY Website Copy fields, after re-reading them; `copy-backup` records every field's
 * text in `pipelineCopy.<id>`.
 */
export const TRANSITION_STEPS = {
  generate: ['build', 'baseline', 'hubspot-fields', 'copy-backup', 'hubspot-status'],
  publish: ['publish', 'revalidate', 'hubspot-fields', 'hubspot-status'],
  unpublish: ['unpublish', 'revalidate', 'hubspot-fields', 'hubspot-status'],
} as const satisfies Record<Exclude<Transition, 'incremental'>, readonly string[]>

export type KeyedTransition = keyof typeof TRANSITION_STEPS
export type StepName = (typeof TRANSITION_STEPS)[KeyedTransition][number]

export const ALL_STEP_NAMES: readonly StepName[] = [
  ...new Set<StepName>([...TRANSITION_STEPS.generate, ...TRANSITION_STEPS.publish, ...TRANSITION_STEPS.unpublish]),
]

export function isStepName(value: string): value is StepName {
  return (ALL_STEP_NAMES as readonly string[]).includes(value)
}

/** `<documentId>:<transition>:<website_status changedAt>`. A new flip of the status gives a new key. */
export function idempotencyKey(documentId: string, transition: KeyedTransition, changedAt: string): string {
  const ms = Date.parse(changedAt)
  if (Number.isNaN(ms)) throw new Error(`website_status changedAt "${changedAt}" is not a date`)
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(documentId)) throw new Error(`"${documentId}" is not a published Sanity document id`)
  return `${documentId}:${transition}:${new Date(ms).toISOString()}`
}

export type StepRecord = { doneAt: string; output: string }

export type PipelineState = {
  key: string
  transition: KeyedTransition
  runId: string
  startedAt: string
  /** Step name → when it finished and its JSON output (used by later steps on a resumed run). */
  steps: Partial<Record<StepName, StepRecord>>
  completedAt: string | null
  failed: { step: string; message: string; at: string; runId: string } | null
}

export type StepPlan = {
  /** The stored state belongs to this key (a resumed run). */
  resumed: boolean
  alreadyComplete: boolean
  done: StepName[]
  todo: StepName[]
}

/** Which steps still have to run for this key. A state for another key (an older flip) is ignored. */
export function planSteps(state: PipelineState | null, key: string, transition: KeyedTransition): StepPlan {
  const steps: readonly StepName[] = TRANSITION_STEPS[transition]
  if (!state || state.key !== key) return { resumed: false, alreadyComplete: false, done: [], todo: [...steps] }
  if (state.transition !== transition) throw new Error(`Pipeline state for key ${key} records transition ${state.transition}`)
  const done = steps.filter((step) => state.steps[step] !== undefined)
  const todo = steps.filter((step) => state.steps[step] === undefined)
  // A failed run is retried from its failed step only when the status was never moved to Sync Error
  // (then the key is the same); after a Sync Error the agent's next flip gives a new key.
  return { resumed: true, alreadyComplete: state.completedAt !== null && todo.length === 0, done, todo }
}

// ---------------------------------------------------------------------------------------------
// Sanity documents as the sync reads them
// ---------------------------------------------------------------------------------------------

export type SyncRef = { _type?: string; _ref: string; _weak?: boolean; _strengthenOnPublish?: unknown }

export type SyncDoc = {
  _id: string
  _type: string
  _rev: string
  hubspotId: string | null
  slug: string | null
  name: string | null
  address: string | null
  unitNumber: string | null
  statusType: ListingStatusType | null
  listingType: string | null
  price: string | null
  mlsNumber: string | null
  unitsAvailable: number | null
  parentDevelopment: SyncRef | null
  /** Website Copy fields (the copy mirror compares them with HubSpot; copy-sync.ts). */
  headline: string | null
  architectureNarrative: string | null
  finishPackages: { title: string; items: string[] | null }[] | null
  seoTitle: string | null
  seoDescription: string | null
  description: string | null
}

export type DocPair = { draft: SyncDoc | null; published: SyncDoc | null }

export function draftId(publishedId: string): string {
  return `drafts.${publishedId}`
}

export function currentOf(pair: DocPair): SyncDoc | null {
  return pair.draft ?? pair.published
}

// ---------------------------------------------------------------------------------------------
// Structured fields (the only fields the sync changes on a published page)
// ---------------------------------------------------------------------------------------------

/** Listing fields the incremental sync may patch on an existing doc (published and draft). */
export const INCREMENTAL_LISTING_FIELDS = ['price', 'statusType', 'mlsNumber'] as const
/** Development fields the incremental sync may patch. `unitsAvailable` follows the units' listing_status. */
export const INCREMENTAL_DEVELOPMENT_FIELDS = ['unitsAvailable'] as const

export type StructuredListingValues = { price: string | null; statusType: ListingStatusType; mlsNumber: string | null }

export type FieldPatch = { set: Record<string, string | number>; unset: string[]; changed: string[] }

export type ListingTarget =
  | { kind: 'publishable'; values: StructuredListingValues }
  /** Internal Only or a never-published listing_status: the unit must not be on the site. */
  | { kind: 'remove'; reason: string; internalOnly: boolean }
  | { kind: 'problem'; problem: string }

/** HubSpot → the structured values a unit/standalone listing should show (or why it must come off the site). */
export function listingTarget(listing: ListingRecord, label: string, options: { isUnit: boolean }): ListingTarget {
  if (options.isUnit && listing.sync.website_status === 'internal_only') {
    return { kind: 'remove', reason: 'Website Status is Internal Only', internalOnly: true }
  }
  const status = listing.unit.listing_status
  if (status === null) return { kind: 'problem', problem: `${label}: Website Listing Status is empty.` }
  if ((NEVER_PUBLISHED_LISTING_STATUSES as readonly string[]).includes(status)) {
    return { kind: 'remove', reason: `Website Listing Status is "${listingStatusLabel(status)}" (never published)`, internalOnly: false }
  }
  const statusType = mapListingStatus(status)
  if (statusType === null) throw new Error(`listing_status ${status} maps to no statusType but is not in NEVER_PUBLISHED_LISTING_STATUSES`)
  let price: string | null = null
  if (listing.native.hs_price !== null) {
    try {
      price = mapPrice(listing.native.hs_price)
    } catch (error) {
      if (error instanceof InputValueError) return { kind: 'problem', problem: `${label}: ${error.message}` }
      throw error
    }
  }
  const mls = listing.unit.mls_number?.trim() ?? ''
  return { kind: 'publishable', values: { price, statusType, mlsNumber: mls.length > 0 ? mls : null } }
}

/** Value diff of the structured listing fields. Null when the doc already shows the HubSpot values. */
export function diffListingFields(target: StructuredListingValues, doc: Pick<SyncDoc, 'price' | 'statusType' | 'mlsNumber'>): FieldPatch | null {
  const patch: FieldPatch = { set: {}, unset: [], changed: [] }
  const compare = (field: (typeof INCREMENTAL_LISTING_FIELDS)[number], want: string | null, have: string | null) => {
    if (want === have) return
    patch.changed.push(field)
    if (want === null) patch.unset.push(field)
    else patch.set[field] = want
  }
  compare('price', target.price, doc.price)
  compare('statusType', target.statusType, doc.statusType)
  compare('mlsNumber', target.mlsNumber, doc.mlsNumber)
  return patch.changed.length > 0 ? patch : null
}

export function diffDevelopmentFields(unitsAvailable: number, doc: Pick<SyncDoc, 'unitsAvailable'>): FieldPatch | null {
  if (doc.unitsAvailable === unitsAvailable) return null
  return { set: { unitsAvailable }, unset: [], changed: ['unitsAvailable'] }
}

function assertIncrementalPatch(type: 'listing' | 'development', patch: FieldPatch): void {
  const allowed: readonly string[] = type === 'listing' ? INCREMENTAL_LISTING_FIELDS : INCREMENTAL_DEVELOPMENT_FIELDS
  for (const field of [...Object.keys(patch.set), ...patch.unset]) {
    if (!allowed.includes(field)) throw new Error(`The sync refuses to patch "${field}" on a published ${type}: structured fields only`)
  }
}

function patchOperations(patch: FieldPatch): PatchOperations {
  return { set: patch.set, ...(patch.unset.length > 0 ? { unset: patch.unset } : {}) }
}

// ---------------------------------------------------------------------------------------------
// References
// ---------------------------------------------------------------------------------------------

export function isWeakRef(ref: SyncRef | null): boolean {
  return ref !== null && ref._weak === true
}

/** A weak ref the publish action will not strengthen by itself (no `_strengthenOnPublish`). */
export function needsExplicitStrengthen(ref: SyncRef | null): boolean {
  return ref !== null && ref._weak === true && ref._strengthenOnPublish === undefined
}

export function strongRef(id: string): { _type: 'reference'; _ref: string } {
  return { _type: 'reference', _ref: id }
}

/** Weak until the development is published again; the publish action strengthens it then. */
export function weakRefUntilPublished(id: string): { _type: 'reference'; _ref: string; _weak: true; _strengthenOnPublish: { type: 'development' } } {
  return { _type: 'reference', _ref: id, _weak: true, _strengthenOnPublish: { type: 'development' } }
}

// ---------------------------------------------------------------------------------------------
// Slugs
// ---------------------------------------------------------------------------------------------

export type SlugCandidate = { _id: string; _type: string; parentRef: string | null; label: string | null }
export type SlugScope = { kind: 'top' } | { kind: 'unit'; parentId: string }

/**
 * Other documents that hold the slug in the same URL namespace: developments and standalone listings share
 * `/inventory/<slug>` (legacy listings too); unit slugs only need to be unique within their parent.
 */
export function slugConflicts(candidates: SlugCandidate[], scope: SlugScope, ownPublishedId: string): SlugCandidate[] {
  const own = new Set([ownPublishedId, draftId(ownPublishedId)])
  return candidates.filter((doc) => {
    if (own.has(doc._id) || doc._id.startsWith('versions.')) return false
    if (doc._type !== 'development' && doc._type !== 'listing') return false
    return scope.kind === 'top' ? doc.parentRef === null : doc._type === 'listing' && doc.parentRef === scope.parentId
  })
}

export function slugConflictProblem(slug: string, path: string, conflicts: SlugCandidate[]): string {
  const holders = conflicts.map((doc) => `${doc._type} ${doc._id}${doc.label ? ` ("${doc.label}")` : ''}`).join(', ')
  return (
    `The page URL ${path} (slug "${slug}") is already used by ${holders}. The sync does not publish over another page: ` +
    'retire or rename that listing in Studio (ask the developer), then set Website Status to Publish to Website again.'
  )
}

// ---------------------------------------------------------------------------------------------
// Publish
// ---------------------------------------------------------------------------------------------

export type PublishedDoc = { hubspotId: string; documentId: string; role: 'development' | 'unit' | 'standalone'; path: string }
export type RemovedDoc = { hubspotId: string | null; documentId: string; reason: string; internalOnly: boolean }

export type PublishPlan = {
  actions: Action[]
  /** Everything live after the transaction (newly published or already published and current). */
  live: PublishedDoc[]
  /** Docs the transaction actually publishes (subset of live). */
  publishedNow: string[]
  /** Units taken down because HubSpot now excludes them (or they left the Project). */
  removed: RemovedDoc[]
  problems: string[]
  /** Slugs to check for collisions before committing. */
  slugChecks: { slug: string; path: string; scope: SlugScope; documentId: string }[]
}

export type PublishUnitInput = {
  hubspotId: string
  label: string
  documentId: string
  pair: DocPair
  target: ListingTarget
}

export type DevelopmentPublishInput = {
  hubspotId: string
  documentId: string
  pair: DocPair
  unitsAvailable: number
  units: PublishUnitInput[]
  /** Sanity units of this development whose HubSpot Listing is no longer associated with the Project. */
  orphans: { documentId: string; pair: DocPair }[]
}

function verifyDoc(doc: SyncDoc, type: 'development' | 'listing', hubspotId: string, label: string, problems: string[]): void {
  if (doc._type !== type) problems.push(`${label}: Sanity document ${doc._id} is a ${doc._type}, not a ${type}.`)
  if (doc.hubspotId !== hubspotId) {
    problems.push(`${label}: Sanity document ${doc._id} belongs to HubSpot record ${doc.hubspotId ?? '(none)'}, not ${hubspotId}.`)
  }
}

function publishActions(documentId: string, pair: DocPair, edit: PatchOperations | null): Action[] {
  const actions: Action[] = []
  if (edit) {
    actions.push({ actionType: 'sanity.action.document.edit', draftId: draftId(documentId), publishedId: documentId, patch: edit })
  }
  actions.push({
    actionType: 'sanity.action.document.publish',
    draftId: draftId(documentId),
    publishedId: documentId,
    // An edit earlier in the transaction changes the draft revision, so the guard only applies without one;
    // the caller re-reads every revision just before committing.
    ...(edit === null && pair.draft ? { ifDraftRevisionId: pair.draft._rev } : {}),
    ...(pair.published ? { ifPublishedRevisionId: pair.published._rev } : {}),
  })
  return actions
}

function unpublishAction(documentId: string): Action {
  return { actionType: 'sanity.action.document.unpublish', draftId: draftId(documentId), publishedId: documentId }
}

/**
 * One transaction: publish the development, then each included unit (structured fields brought up to date
 * and weak parent refs strengthened on the way), then take down units HubSpot now excludes.
 */
export function planDevelopmentPublish(input: DevelopmentPublishInput): PublishPlan {
  const plan: PublishPlan = { actions: [], live: [], publishedNow: [], removed: [], problems: [], slugChecks: [] }
  const devLabel = `Development ${input.hubspotId}`
  const dev = currentOf(input.pair)
  if (!dev) {
    plan.problems.push(`${devLabel}: there is no website draft yet. Set Website Status to Generate AI Draft first.`)
    return plan
  }
  verifyDoc(dev, 'development', input.hubspotId, devLabel, plan.problems)
  if (!dev.name) plan.problems.push(`${devLabel}: the draft has no building name.`)
  if (!dev.address) plan.problems.push(`${devLabel}: the draft has no address.`)
  if (!dev.slug) plan.problems.push(`${devLabel}: the draft has no page URL slug.`)

  const included = input.units.filter((unit) => unit.target.kind !== 'remove')
  if (included.length === 0) plan.problems.push(`${devLabel}: no unit can be published (all are Internal Only or never published).`)

  // Development first: its units' references need it to exist.
  if (dev.slug) {
    const path = propertyPath(dev.slug)
    plan.slugChecks.push({ slug: dev.slug, path, scope: { kind: 'top' }, documentId: input.documentId })
    const devPatch = diffDevelopmentFields(input.unitsAvailable, dev)
    if (devPatch) assertIncrementalPatch('development', devPatch)
    if (input.pair.draft || devPatch) {
      plan.actions.push(...publishActions(input.documentId, input.pair, devPatch ? patchOperations(devPatch) : null))
      plan.publishedNow.push(input.documentId)
    }
    plan.live.push({ hubspotId: input.hubspotId, documentId: input.documentId, role: 'development', path })
  }

  for (const unit of input.units) {
    const doc = currentOf(unit.pair)
    if (unit.target.kind === 'remove') {
      if (unit.pair.published) {
        plan.removed.push({ hubspotId: unit.hubspotId, documentId: unit.documentId, reason: unit.target.reason, internalOnly: unit.target.internalOnly })
      }
      continue
    }
    if (unit.target.kind === 'problem') {
      plan.problems.push(unit.target.problem)
      continue
    }
    if (!doc) {
      plan.problems.push(`${unit.label}: there is no website draft for this unit yet. Set the Development to Generate AI Draft first.`)
      continue
    }
    verifyDoc(doc, 'listing', unit.hubspotId, unit.label, plan.problems)
    if (!doc.slug) plan.problems.push(`${unit.label}: the draft has no page URL slug.`)
    if (!doc.unitNumber) plan.problems.push(`${unit.label}: the draft has no unit number.`)
    if (doc.parentDevelopment?._ref !== input.documentId) {
      plan.problems.push(`${unit.label}: the draft belongs to development ${doc.parentDevelopment?._ref ?? '(none)'}, not ${input.documentId}.`)
    }
    if (!doc.slug || !dev.slug) continue
    plan.slugChecks.push({ slug: doc.slug, path: unitPath(dev.slug, doc.slug), scope: { kind: 'unit', parentId: input.documentId }, documentId: unit.documentId })

    const fieldPatch = diffListingFields(unit.target.values, doc)
    if (fieldPatch) assertIncrementalPatch('listing', fieldPatch)
    const edit: PatchOperations | null =
      fieldPatch || needsExplicitStrengthen(doc.parentDevelopment)
        ? {
            set: {
              ...(fieldPatch ? fieldPatch.set : {}),
              ...(needsExplicitStrengthen(doc.parentDevelopment) ? { parentDevelopment: strongRef(input.documentId) } : {}),
            },
            ...(fieldPatch && fieldPatch.unset.length > 0 ? { unset: fieldPatch.unset } : {}),
          }
        : null
    if (unit.pair.draft || edit) {
      plan.actions.push(...publishActions(unit.documentId, unit.pair, edit))
      plan.publishedNow.push(unit.documentId)
    }
    plan.live.push({ hubspotId: unit.hubspotId, documentId: unit.documentId, role: 'unit', path: unitPath(dev.slug, doc.slug) })
  }

  for (const orphan of input.orphans) {
    if (orphan.pair.published) {
      plan.removed.push({
        hubspotId: null,
        documentId: orphan.documentId,
        reason: 'its HubSpot Listing is no longer associated with the Project',
        internalOnly: false,
      })
    }
  }
  for (const removed of plan.removed) plan.actions.push(unpublishAction(removed.documentId))
  return plan
}

export type StandalonePublishInput = { hubspotId: string; label: string; documentId: string; pair: DocPair; target: ListingTarget }

export function planStandalonePublish(input: StandalonePublishInput): PublishPlan {
  const plan: PublishPlan = { actions: [], live: [], publishedNow: [], removed: [], problems: [], slugChecks: [] }
  const doc = currentOf(input.pair)
  if (!doc) {
    plan.problems.push(`${input.label}: there is no website draft yet. Set Website Status to Generate AI Draft first.`)
    return plan
  }
  verifyDoc(doc, 'listing', input.hubspotId, input.label, plan.problems)
  if (doc.parentDevelopment) plan.problems.push(`${input.label}: the draft is a development unit, but the Listing has no Development.`)
  if (!doc.address) plan.problems.push(`${input.label}: the draft has no address.`)
  if (input.target.kind === 'problem') plan.problems.push(input.target.problem)
  if (input.target.kind === 'remove') plan.problems.push(`${input.label}: ${input.target.reason}, so it cannot be published.`)
  const path = standaloneListingPath({ slug: doc.slug, hubspotId: input.hubspotId })
  if (!path || !doc.slug) {
    plan.problems.push(`${input.label}: the draft has no page URL slug. Set Website Status to Generate AI Draft first.`)
    return plan
  }
  plan.slugChecks.push({ slug: doc.slug, path, scope: { kind: 'top' }, documentId: input.documentId })
  if (input.target.kind !== 'publishable') return plan
  const fieldPatch = diffListingFields(input.target.values, doc)
  if (fieldPatch) assertIncrementalPatch('listing', fieldPatch)
  if (input.pair.draft || fieldPatch) {
    plan.actions.push(...publishActions(input.documentId, input.pair, fieldPatch ? patchOperations(fieldPatch) : null))
    plan.publishedNow.push(input.documentId)
  }
  plan.live.push({ hubspotId: input.hubspotId, documentId: input.documentId, role: 'standalone', path })
  return plan
}

// ---------------------------------------------------------------------------------------------
// Unpublish
// ---------------------------------------------------------------------------------------------

export type UnpublishPlan = { actions: Action[]; removed: { hubspotId: string | null; documentId: string; role: 'development' | 'unit' | 'standalone' }[] }

export type DevelopmentUnpublishInput = {
  documentId: string
  hubspotId: string
  pair: DocPair
  /** Every Sanity unit of the development (from HubSpot and from `parentDevelopment` in Sanity). */
  units: { documentId: string; hubspotId: string | null; pair: DocPair }[]
}

/**
 * Units first, then the development. Unpublishing leaves (or creates) each unit draft; a strong parent ref on
 * those drafts would block removing the development, so they become weak refs that the next publish strengthens.
 */
export function planDevelopmentUnpublish(input: DevelopmentUnpublishInput): UnpublishPlan {
  const plan: UnpublishPlan = { actions: [], removed: [] }
  for (const unit of input.units) {
    if (!unit.pair.published) continue
    plan.actions.push(unpublishAction(unit.documentId))
    plan.removed.push({ hubspotId: unit.hubspotId, documentId: unit.documentId, role: 'unit' })
  }
  if (input.pair.published) {
    for (const unit of input.units) {
      // After unpublish the draft is the existing draft, or a copy of the published doc.
      const draft = unit.pair.draft ?? unit.pair.published
      if (!draft || draft.parentDevelopment === null || isWeakRef(draft.parentDevelopment)) continue
      if (draft.parentDevelopment._ref !== input.documentId) continue
      plan.actions.push({
        actionType: 'sanity.action.document.edit',
        draftId: draftId(unit.documentId),
        publishedId: unit.documentId,
        patch: { set: { parentDevelopment: weakRefUntilPublished(input.documentId) } },
      })
    }
    plan.actions.push(unpublishAction(input.documentId))
    plan.removed.push({ hubspotId: input.hubspotId, documentId: input.documentId, role: 'development' })
  }
  return plan
}

export function planStandaloneUnpublish(input: { documentId: string; hubspotId: string; pair: DocPair }): UnpublishPlan {
  if (!input.pair.published) return { actions: [], removed: [] }
  return {
    actions: [unpublishAction(input.documentId)],
    removed: [{ hubspotId: input.hubspotId, documentId: input.documentId, role: 'standalone' }],
  }
}

// ---------------------------------------------------------------------------------------------
// Incremental (Published)
// ---------------------------------------------------------------------------------------------

export type DocPatch = { id: string; rev: string; operations: PatchOperations; changed: string[] }

export type IncrementalPlan = {
  /** Mutations on every existing doc, published and draft (structured fields only). */
  patches: DocPatch[]
  /** Units (or a standalone listing) to take off the site. */
  unpublish: Action[]
  removed: RemovedDoc[]
  /** HubSpot record ids whose live page changed (they get last_synced_at). */
  changedRecords: string[]
  /** Live docs that cannot be updated: the agent must fix HubSpot (Sync Error). */
  problems: string[]
  /** Draft-only docs left as they are (the same problem blocks Publish later); logged, not an error. */
  skippedDrafts: string[]
}

export type IncrementalListingInput = { hubspotId: string; label: string; documentId: string; pair: DocPair; target: ListingTarget }

export type IncrementalInput = {
  development: { hubspotId: string; documentId: string; pair: DocPair; unitsAvailable: number } | null
  listings: IncrementalListingInput[]
}

function pushPatches(plan: IncrementalPlan, type: 'listing' | 'development', pair: DocPair, diff: (doc: SyncDoc) => FieldPatch | null): boolean {
  let publishedChanged = false
  for (const doc of [pair.published, pair.draft]) {
    if (!doc) continue
    const patch = diff(doc)
    if (!patch) continue
    assertIncrementalPatch(type, patch)
    plan.patches.push({ id: doc._id, rev: doc._rev, operations: patchOperations(patch), changed: patch.changed })
    if (doc === pair.published) publishedChanged = true
  }
  return publishedChanged
}

/**
 * Value diff of every existing doc (the drafts, and the live docs when a published version exists) against
 * HubSpot, for a Draft Ready or Published driver: a live building being re-drafted keeps its price, status and
 * MLS number current, and so do its new drafts. Units excluded in HubSpot come off the site only when they are
 * live; a draft-only unit is not on the site. A no-change diff yields an empty plan, so the engine writes
 * nothing and the `hs_lastmodifieddate` loop (our own `last_synced_at` write) ends.
 */
export function planIncremental(input: IncrementalInput): IncrementalPlan {
  const plan: IncrementalPlan = { patches: [], unpublish: [], removed: [], changedRecords: [], problems: [], skippedDrafts: [] }
  for (const listing of input.listings) {
    const live = listing.pair.published !== null
    if (!live && listing.pair.draft === null) continue
    const target = listing.target
    if (target.kind === 'problem') {
      if (live) plan.problems.push(target.problem)
      else plan.skippedDrafts.push(`${target.problem} (draft not updated)`)
      continue
    }
    if (target.kind === 'remove') {
      if (!live) continue
      plan.unpublish.push(unpublishAction(listing.documentId))
      plan.removed.push({ hubspotId: listing.hubspotId, documentId: listing.documentId, reason: target.reason, internalOnly: target.internalOnly })
      plan.changedRecords.push(listing.hubspotId)
      continue
    }
    if (pushPatches(plan, 'listing', listing.pair, (doc) => diffListingFields(target.values, doc))) plan.changedRecords.push(listing.hubspotId)
  }
  const development = input.development
  if (development && (development.pair.published || development.pair.draft)) {
    const changed = pushPatches(plan, 'development', development.pair, (doc) => diffDevelopmentFields(development.unitsAvailable, doc))
    if (changed || plan.changedRecords.length > 0) plan.changedRecords.unshift(development.hubspotId)
  }
  return plan
}

export function isEmptyIncrementalPlan(plan: IncrementalPlan): boolean {
  return plan.patches.length === 0 && plan.unpublish.length === 0
}

/** Whether the plan changes anything on the site (a live doc patched or taken down): only then revalidate. */
export function incrementalTouchesLivePages(plan: IncrementalPlan): boolean {
  return plan.unpublish.length > 0 || plan.patches.some((patch) => !patch.id.startsWith('drafts.'))
}
