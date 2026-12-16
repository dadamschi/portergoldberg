/**
 * Sanity reads and writes for the listing sync. The client is `createPipelineClient(dataset)` (raw
 * perspective, write token). Publish/unpublish go through the Actions API in one transaction per bundle;
 * structured-field patches on published docs go through one mutation transaction with revision guards.
 */

import type { Action, PatchOperations } from '@sanity/client'
import { draftId, type DocPair, type DocPatch, type SlugCandidate, type SyncDoc } from './transitions'

/** A private bookkeeping document (lock, state, watermark, fingerprint): dotted `_id`, plain JSON fields. */
export type SyncDocument = { _id: string; _type: string } & Record<string, string | number | boolean | null>

/**
 * The part of `SanityClient` the sync uses. `createPipelineClient()` satisfies it; scripts/pipeline/check-sync.ts
 * runs whole syncs against an in-memory implementation.
 */
export interface SyncClient {
  fetch<R>(query: string, params: Record<string, string | string[]>): Promise<R>
  create(doc: SyncDocument): Promise<unknown>
  createOrReplace(doc: SyncDocument): Promise<unknown>
  delete(id: string): Promise<unknown>
  patch(id: string): { ifRevisionId(rev: string): { set(fields: Record<string, string>): { commit(): Promise<unknown> } } }
  transaction(): SyncTransaction
  action(actions: Action[], options: { dryRun: boolean }): Promise<{ transactionId: string }>
}

export interface SyncTransaction {
  patch(id: string, operations: PatchOperations & { ifRevisionID: string }): SyncTransaction
  commit(options: { dryRun: boolean; visibility: 'sync' }): Promise<{ transactionId: string }>
}

const SYNC_DOC_PROJECTION = `{
  _id, _type, _rev, hubspotId,
  "slug": slug.current,
  name, address, unitNumber, statusType, listingType, price, mlsNumber, unitsAvailable,
  parentDevelopment,
  headline, architectureNarrative, "finishPackages": finishPackages[]{title, items},
  "seoTitle": seo.title, "seoDescription": seo.description, description
}`

function publishedIdOf(id: string): string {
  return id.startsWith('drafts.') ? id.slice('drafts.'.length) : id
}

/** Draft + published doc for each published id (both null when the doc does not exist). */
export async function fetchPairs(client: SyncClient, publishedIds: string[]): Promise<Map<string, DocPair>> {
  const unique = [...new Set(publishedIds)]
  const ids = unique.flatMap((id) => [id, draftId(id)])
  const docs = await client.fetch<SyncDoc[]>(`*[_id in $ids]${SYNC_DOC_PROJECTION}`, { ids })
  const pairs = new Map<string, DocPair>(unique.map((id) => [id, { draft: null, published: null }]))
  for (const doc of docs) {
    const pair = pairs.get(publishedIdOf(doc._id))
    if (!pair) throw new Error(`Unexpected document ${doc._id} in the sync read`)
    if (doc._id.startsWith('drafts.')) pair.draft = doc
    else pair.published = doc
  }
  return pairs
}

export function pairOf(pairs: Map<string, DocPair>, id: string): DocPair {
  const pair = pairs.get(id)
  if (!pair) throw new Error(`No Sanity read for ${id}`)
  return pair
}

/** Published ids of every unit (draft or published) whose parent is the development. */
export async function fetchUnitIdsOfDevelopment(client: SyncClient, developmentId: string): Promise<string[]> {
  const ids = await client.fetch<string[]>(
    `*[_type == "listing" && parentDevelopment._ref == $developmentId && !(_id in path("versions.**"))]._id`,
    { developmentId }
  )
  return [...new Set(ids.map(publishedIdOf))]
}

/** Every development/listing (draft or published) holding the slug, for the publish-time collision check. */
export async function fetchSlugCandidates(client: SyncClient, slug: string): Promise<SlugCandidate[]> {
  return client.fetch<SlugCandidate[]>(
    `*[_type in ["development", "listing"] && slug.current == $slug]{_id, _type, "parentRef": parentDevelopment._ref, "label": coalesce(name, address, unitNumber)}`,
    { slug }
  )
}

/**
 * Edit actions cannot carry revision guards, so right before a commit every doc read at the start is read
 * again; anything created, changed or deleted in between aborts the write (same approach as lib/ai).
 */
export async function assertPairsUnchanged(client: SyncClient, pairs: Map<string, DocPair>): Promise<void> {
  const expected = new Map<string, string>()
  const ids: string[] = []
  for (const [publishedId, pair] of pairs) {
    ids.push(publishedId, draftId(publishedId))
    if (pair.draft) expected.set(pair.draft._id, pair.draft._rev)
    if (pair.published) expected.set(pair.published._id, pair.published._rev)
  }
  const current = await client.fetch<{ _id: string; _rev: string }[]>(`*[_id in $ids]{_id, _rev}`, { ids })
  const currentById = new Map(current.map((doc) => [doc._id, doc._rev]))
  const changed = ids.filter((id) => expected.get(id) !== currentById.get(id))
  if (changed.length > 0) {
    throw new Error(`These documents changed while the sync was planning, so nothing was written: ${changed.join(', ')}. The next run retries.`)
  }
}

export async function commitActions(client: SyncClient, actions: Action[], dryRun: boolean): Promise<string> {
  if (actions.length === 0) throw new Error('No Sanity actions to commit')
  const result = await client.action(actions, { dryRun })
  if (!result.transactionId) throw new Error('Sanity returned no transaction id for the sync actions')
  return result.transactionId
}

export async function commitPatches(client: SyncClient, patches: DocPatch[], dryRun: boolean): Promise<string> {
  if (patches.length === 0) throw new Error('No Sanity patches to commit')
  const transaction = client.transaction()
  for (const patch of patches) transaction.patch(patch.id, { ...patch.operations, ifRevisionID: patch.rev })
  const result = await transaction.commit({ dryRun, visibility: 'sync' })
  if (!result.transactionId) throw new Error('Sanity returned no transaction id for the sync patches')
  return result.transactionId
}

/** After a publish: every live unit must point at the development with a strong reference. */
export async function assertStrongParentRefs(client: SyncClient, unitIds: string[], developmentId: string): Promise<void> {
  if (unitIds.length === 0) return
  const docs = await client.fetch<{ _id: string; ref: { _ref: string; _weak?: boolean } | null }[]>(
    `*[_id in $ids]{_id, "ref": parentDevelopment}`,
    { ids: unitIds }
  )
  const bad = unitIds.filter((id) => {
    const doc = docs.find((candidate) => candidate._id === id)
    return !doc || !doc.ref || doc.ref._ref !== developmentId || doc.ref._weak === true
  })
  if (bad.length > 0) throw new Error(`Published unit(s) ${bad.join(', ')} do not have a strong reference to ${developmentId}`)
}
