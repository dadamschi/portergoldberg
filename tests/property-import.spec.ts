/**
 * Property Import: the logic behind publish, discard and taking pages off the website
 * (lib/brochure/review.ts), without a browser and without a dataset.
 *
 *   BASE_URL=http://localhost:3000 npx playwright test tests/property-import.spec.ts
 *
 * (BASE_URL only stops Playwright from starting the dev server; these tests never open a page.)
 *
 * The round-trip tests run against `FakeSanity`, a small in-memory stand-in for the dataset. It models the
 * two Sanity rules this code depends on: a document that is strongly referenced can't be deleted, and
 * publishing a draft makes a `_strengthenOnPublish` reference strong. It is a model, not Sanity: the same
 * flow still has to be tried once on the staging dataset.
 */
import { test, expect } from '@playwright/test'
import type { Action, Mutation, SanityClient } from '@sanity/client'
import {
  discardActions,
  discardChanges,
  heldUnitIds,
  holdUnit,
  holdUnitMutations,
  listProperties,
  loadPropertyReview,
  propertyState,
  publishActions,
  publishNotes,
  publishProperty,
  releaseUnit,
  removeProperty,
  unpublishProperty,
  unpublishPropertyMutations,
  type PropertyDocs,
  type Versions,
} from '@/lib/brochure/review'
import { developmentId, findStaleUnits, unitId, weakDevelopmentReference, type SanityDoc } from '@/lib/brochure/sanity'
import { settingsId } from '@/lib/brochure/settings'
import { sameBuilding } from '@/lib/brochure/verify'

const SLUG = '12-test-st'
const DEV = developmentId(SLUG)
const UNIT_1 = unitId(SLUG, '1N')
const UNIT_2 = unitId(SLUG, '2N')
const SETTINGS = settingsId(SLUG)

const strongRef = { _type: 'reference', _ref: DEV }

function development(id: string, fields: Record<string, unknown> = {}): SanityDoc {
  return { _id: id, _type: 'development', _rev: `rev-${id}`, name: '12 Test St', address: '12 Test St', slug: { _type: 'slug', current: SLUG }, ...fields }
}

function unit(id: string, unitNumber: string, fields: Record<string, unknown> = {}): SanityDoc {
  return {
    _id: id,
    _type: 'listing',
    _rev: `rev-${id}`,
    unitNumber,
    statusType: 'coming',
    slug: { _type: 'slug', current: `unit-${unitNumber.toLowerCase()}` },
    parentDevelopment: strongRef,
    ...fields,
  }
}

/** A property that is live, with a kept draft of every document (the state after Approve & Publish). */
function liveDocs(): PropertyDocs {
  return {
    development: { draft: development(`drafts.${DEV}`), published: development(DEV) },
    units: new Map<string, Versions>([
      [UNIT_1, { draft: unit(`drafts.${UNIT_1}`, '1N'), published: unit(UNIT_1, '1N') }],
      [UNIT_2, { draft: unit(`drafts.${UNIT_2}`, '2N'), published: unit(UNIT_2, '2N') }],
    ]),
  }
}

const noHolds = { unpublishedUnits: [] as string[] }

test.describe('propertyState', () => {
  test('no documents: not imported', () => {
    expect(propertyState({ development: { draft: null, published: null }, units: new Map() }, noHolds)).toBe('not imported')
  })

  test('drafts only: draft only, or off the website once it was taken off', () => {
    const docs: PropertyDocs = { development: { draft: development(`drafts.${DEV}`), published: null }, units: new Map() }
    expect(propertyState(docs, noHolds)).toBe('draft only')
    expect(propertyState(docs, { ...noHolds, unpublishedAt: '2026-12-31T00:00:00Z' })).toBe('off the website')
  })

  test('live with matching drafts: published', () => {
    expect(propertyState(liveDocs(), noHolds)).toBe('published')
  })

  test('live with a changed draft: unpublished changes', () => {
    const docs = liveDocs()
    docs.units.set(UNIT_1, { draft: unit(`drafts.${UNIT_1}`, '1N', { price: '$900,000' }), published: unit(UNIT_1, '1N') })
    expect(propertyState(docs, noHolds)).toBe('unpublished changes')
  })

  test('a held unit is not an unpublished change', () => {
    const docs = liveDocs()
    docs.units.set(UNIT_1, { draft: unit(`drafts.${UNIT_1}`, '1N'), published: null })
    expect(propertyState(docs, noHolds)).toBe('unpublished changes')
    expect(propertyState(docs, { unpublishedUnits: [UNIT_1] })).toBe('published')
  })

  test('a stale unpublishedAt does not hide a live property', () => {
    expect(propertyState(liveDocs(), { ...noHolds, unpublishedAt: '2026-12-31T00:00:00Z' })).toBe('published')
  })
})

test.describe('held units', () => {
  test('only units that are listed, exist and are not live count as held', () => {
    const docs = liveDocs()
    docs.units.set(UNIT_1, { draft: unit(`drafts.${UNIT_1}`, '1N'), published: null })
    const held = heldUnitIds(docs, { unpublishedUnits: [UNIT_1, UNIT_2, 'listing-brochure-gone-9z'] })
    expect([...held]).toEqual([UNIT_1])
  })

  test('publish skips a held unit and publishes the development first', () => {
    const docs: PropertyDocs = {
      development: { draft: development(`drafts.${DEV}`), published: null },
      units: new Map<string, Versions>([
        [UNIT_1, { draft: unit(`drafts.${UNIT_1}`, '1N'), published: null }],
        [UNIT_2, { draft: unit(`drafts.${UNIT_2}`, '2N'), published: null }],
      ]),
    }
    const actions = publishActions(SLUG, docs, new Set([UNIT_2]))
    expect(actions.map((action) => action.publishedId)).toEqual([DEV, UNIT_1])
    expect(actions[0].ifDraftRevisionId).toBe(`rev-drafts.${DEV}`)
  })

  test('publish has nothing to do when the drafts match the live pages', () => {
    expect(publishActions(SLUG, liveDocs(), new Set())).toEqual([])
  })

  test('discard leaves a held unit alone while the development is live', () => {
    const docs = liveDocs()
    docs.units.set(UNIT_1, { draft: unit(`drafts.${UNIT_1}`, '1N'), published: null })
    docs.units.set(UNIT_2, { draft: unit(`drafts.${UNIT_2}`, '2N', { price: '$1' }), published: unit(UNIT_2, '2N') })
    expect(discardActions(SLUG, docs, new Set([UNIT_1])).map((action) => action.draftId)).toEqual([`drafts.${UNIT_2}`])
  })

  test('discard of a never-published property removes held units too, units before the development', () => {
    const docs: PropertyDocs = {
      development: { draft: development(`drafts.${DEV}`), published: null },
      units: new Map<string, Versions>([[UNIT_1, { draft: unit(`drafts.${UNIT_1}`, '1N'), published: null }]]),
    }
    expect(discardActions(SLUG, docs, new Set([UNIT_1])).map((action) => action.draftId)).toEqual([`drafts.${UNIT_1}`, `drafts.${DEV}`])
  })
})

test.describe('taking pages off the website', () => {
  test('the whole property: units first, weak references before the development goes, then the settings', () => {
    const docs = liveDocs()
    // A unit that lost its draft (deleted in Studio): the mutations must give it one.
    docs.units.set(UNIT_2, { draft: null, published: unit(UNIT_2, '2N') })
    const mutations = unpublishPropertyMutations(SLUG, docs, '2026-12-31T12:00:00Z')
    expect(mutations).toEqual([
      { delete: { id: UNIT_1 } },
      { patch: { id: `drafts.${UNIT_1}`, set: { parentDevelopment: weakDevelopmentReference(DEV) } } },
      { create: expect.objectContaining({ _id: `drafts.${UNIT_2}`, unitNumber: '2N' }) },
      { delete: { id: UNIT_2 } },
      { patch: { id: `drafts.${UNIT_2}`, set: { parentDevelopment: weakDevelopmentReference(DEV) } } },
      { delete: { id: DEV } },
      { patch: { id: SETTINGS, set: { unpublishedAt: '2026-12-31T12:00:00Z' } } },
    ])
    // A copied draft carries no system fields from the live version.
    const created = mutations.find((mutation) => 'create' in mutation)
    expect(created && 'create' in created ? Object.keys(created.create).filter((key) => key.startsWith('_')).sort() : null).toEqual(['_id', '_type'])
  })

  test('a property that is not live cannot be taken off', () => {
    const docs: PropertyDocs = { development: { draft: development(`drafts.${DEV}`), published: null }, units: new Map() }
    expect(() => unpublishPropertyMutations(SLUG, docs, 'now')).toThrow('not on the website')
  })

  test('one live unit: its page goes and the settings remember it', () => {
    expect(holdUnitMutations(SLUG, UNIT_1, liveDocs(), { unpublishedUnits: [UNIT_2] })).toEqual([
      { delete: { id: UNIT_1 } },
      { patch: { id: SETTINGS, set: { unpublishedUnits: [UNIT_2, UNIT_1] } } },
    ])
  })

  test('one unit that is not live yet: only the settings change', () => {
    const docs = liveDocs()
    docs.units.set(UNIT_1, { draft: unit(`drafts.${UNIT_1}`, '1N'), published: null })
    expect(holdUnitMutations(SLUG, UNIT_1, docs, { unpublishedUnits: [UNIT_1] })).toEqual([
      { patch: { id: SETTINGS, set: { unpublishedUnits: [UNIT_1] } } },
    ])
  })

  test('a unit of another property is refused', () => {
    expect(() => holdUnitMutations(SLUG, 'listing-brochure-other-1n', liveDocs(), noHolds)).toThrow('does not belong')
  })
})

test.describe('import helpers', () => {
  test('stale units: one entry per unit; a live unit keeps its draft, a never-published one loses it', () => {
    const planned = new Set([`drafts.${UNIT_1}`])
    const stale = findStaleUnits(
      [
        { _id: UNIT_1, unitNumber: '1N' },
        { _id: `drafts.${UNIT_1}`, unitNumber: '1N' },
        { _id: UNIT_2, unitNumber: '2N' },
        { _id: `drafts.${UNIT_2}`, unitNumber: '2N' },
        { _id: `drafts.${unitId(SLUG, '3N')}`, unitNumber: '3N' },
        { _id: 'drafts.hand-made-unit', unitNumber: '4N' },
      ],
      planned
    )
    expect(stale).toEqual([
      { id: UNIT_2, unitNumber: '2N', live: true, draftDeleted: false },
      { id: unitId(SLUG, '3N'), unitNumber: '3N', live: false, draftDeleted: true },
      // Not made by the import: never deleted.
      { id: 'hand-made-unit', unitNumber: '4N', live: false, draftDeleted: false },
    ])
  })

  test('sameBuilding compares street numbers', () => {
    expect(sameBuilding('1658 N. Burling', '1658 North Burling Street')).toBe(true)
    expect(sameBuilding('1658 N. Burling', '2150 N. Seminary Ave.')).toBe(false)
    expect(sameBuilding('The Burling', 'THE BURLING')).toBe(true)
    expect(sameBuilding('The Burling', '1658 N. Burling')).toBe(false)
  })

  test('publish notes', () => {
    const row = { unitNumber: '1N', price: null, statusType: 'active' as const, isHeld: false, isPublished: true, inBrochure: true }
    expect(publishNotes([{ ...row, price: '$1,000,000' }])).toEqual([])
    expect(publishNotes([row])).toEqual(['Active with no price: 1N. The page shows no price for it.'])
    expect(publishNotes([{ ...row, statusType: 'coming' }])).toEqual([])
    expect(publishNotes([{ ...row, statusType: 'sold', inBrochure: false }])[0]).toContain('Not in the latest brochure but still on the website: 1N')
    expect(publishNotes([{ ...row, isHeld: true, isPublished: false }])).toEqual(['Kept off the website: 1N. Approve & Publish skips it.'])
  })
})

// ---------------------------------------------------------------------------------------------
// Round trips against an in-memory dataset
// ---------------------------------------------------------------------------------------------

type PatchOps = { set?: Record<string, unknown>; unset?: string[] }

class FakeSanity {
  readonly docs = new Map<string, SanityDoc>()
  private revision = 0

  constructor(docs: SanityDoc[]) {
    for (const doc of docs) this.put(doc)
  }

  private put(doc: SanityDoc): void {
    this.revision += 1
    this.docs.set(doc._id, { ...structuredClone(doc), _rev: `r${this.revision}` })
  }

  ids(): string[] {
    return [...this.docs.keys()].sort()
  }

  /** Sanity refuses a transaction that leaves a strong reference pointing at nothing. */
  private checkReferences(): void {
    for (const doc of this.docs.values()) {
      const ref = doc.parentDevelopment as { _ref?: string; _weak?: boolean } | undefined
      if (ref?._ref && !ref._weak && !this.docs.has(ref._ref)) {
        throw new Error(`Document "${ref._ref}" cannot be deleted as there are references to it from "${doc._id}"`)
      }
    }
  }

  private apply(mutation: Mutation): void {
    if ('create' in mutation) {
      const doc = mutation.create as SanityDoc
      if (this.docs.has(doc._id)) throw new Error(`Document "${doc._id}" already exists`)
      this.put(doc)
    } else if ('createOrReplace' in mutation) {
      this.put(mutation.createOrReplace as SanityDoc)
    } else if ('createIfNotExists' in mutation) {
      const doc = mutation.createIfNotExists as SanityDoc
      if (!this.docs.has(doc._id)) this.put(doc)
    } else if ('delete' in mutation) {
      if (!('id' in mutation.delete) || typeof mutation.delete.id !== 'string') throw new Error('FakeSanity deletes by one id only')
      this.docs.delete(mutation.delete.id)
    } else if ('patch' in mutation) {
      if (!('id' in mutation.patch) || typeof mutation.patch.id !== 'string') throw new Error('FakeSanity patches by one id only')
      this.patchDoc(mutation.patch.id, mutation.patch)
    } else {
      throw new Error('FakeSanity: unknown mutation')
    }
  }

  private patchDoc(id: string, ops: PatchOps): void {
    const doc = this.docs.get(id)
    if (!doc) throw new Error(`The document "${id}" was not found`)
    const next: SanityDoc = { ...doc, ...(ops.set ?? {}) }
    for (const field of ops.unset ?? []) delete next[field]
    this.put(next)
  }

  /** All or nothing, like a Sanity transaction; references are checked once the last mutation ran. */
  private transact(run: () => void): void {
    const before = new Map([...this.docs].map(([id, doc]) => [id, structuredClone(doc)]))
    try {
      run()
      this.checkReferences()
    } catch (error) {
      this.docs.clear()
      for (const [id, doc] of before) this.docs.set(id, doc)
      throw error
    }
  }

  // --- the parts of SanityClient that review.ts uses ---

  /** The two queries review.ts runs: the settings list, and a property's documents. */
  async fetch(query: string, params?: { id: string }): Promise<unknown[]> {
    if (query.includes('_type == "propertyImport"')) {
      return [...this.docs.values()].filter((doc) => doc._type === 'propertyImport').map((doc) => ({ slug: doc.slug, updatedAt: '2026-12-31T00:00:00Z' }))
    }
    if (!params || !query.includes('parentDevelopment._ref == $id')) throw new Error(`FakeSanity cannot run: ${query}`)
    const { id } = params
    return [...this.docs.values()]
      .filter((doc) => doc._id === id || doc._id === `drafts.${id}` || (doc._type === 'listing' && (doc.parentDevelopment as { _ref?: string } | undefined)?._ref === id))
      .map((doc) => structuredClone(doc))
  }

  async getDocument(id: string): Promise<SanityDoc | undefined> {
    const doc = this.docs.get(id)
    return doc ? structuredClone(doc) : undefined
  }

  async mutate(mutations: Mutation[]): Promise<void> {
    this.transact(() => mutations.forEach((mutation) => this.apply(mutation)))
  }

  async delete(id: string): Promise<void> {
    this.transact(() => this.docs.delete(id))
  }

  patch(id: string) {
    const ops: PatchOps = {}
    const builder = {
      set: (values: Record<string, unknown>) => {
        ops.set = { ...ops.set, ...values }
        return builder
      },
      unset: (fields: string[]) => {
        ops.unset = [...(ops.unset ?? []), ...fields]
        return builder
      },
      commit: async () => this.transact(() => this.patchDoc(id, ops)),
    }
    return builder
  }

  transaction() {
    const mutations: Mutation[] = []
    const builder = {
      createIfNotExists: (doc: SanityDoc) => {
        mutations.push({ createIfNotExists: doc })
        return builder
      },
      commit: async () => this.mutate(mutations),
    }
    return builder
  }

  withConfig() {
    return { action: async (actions: Action[]) => this.transact(() => actions.forEach((action) => this.act(action))) }
  }

  private act(action: Action): void {
    if (action.actionType === 'sanity.action.document.publish') {
      const draft = this.docs.get(action.draftId)
      if (!draft) throw new Error(`Draft "${action.draftId}" not found`)
      if (action.ifDraftRevisionId && draft._rev !== action.ifDraftRevisionId) throw new Error(`Draft "${action.draftId}" changed since it was read`)
      const published: SanityDoc = { ...draft, _id: action.publishedId }
      const ref = published.parentDevelopment as { _ref: string; _strengthenOnPublish?: unknown } | undefined
      if (ref?._strengthenOnPublish) published.parentDevelopment = { _type: 'reference', _ref: ref._ref }
      this.docs.delete(action.draftId)
      this.put(published)
    } else if (action.actionType === 'sanity.action.document.discard') {
      if (!('draftId' in action)) throw new Error('FakeSanity discards drafts only')
      this.docs.delete(action.draftId)
    } else {
      throw new Error(`FakeSanity: unknown action ${action.actionType}`)
    }
  }
}

function asClient(fake: FakeSanity): SanityClient {
  return fake as unknown as SanityClient
}

/** A freshly imported property: drafts with weak references, nothing live. */
function importedProperty(): FakeSanity {
  return new FakeSanity([
    { _id: SETTINGS, _type: 'propertyImport', slug: SLUG, unitStatus: 'coming', isHalcyonProject: false, corrections: [], floorPlans: [] },
    development(`drafts.${DEV}`),
    unit(`drafts.${UNIT_1}`, '1N', { parentDevelopment: weakDevelopmentReference(DEV), price: '$1,000,000' }),
    unit(`drafts.${UNIT_2}`, '2N', { parentDevelopment: weakDevelopmentReference(DEV) }),
  ])
}

const ALL_IDS = [DEV, `drafts.${DEV}`, `drafts.${UNIT_1}`, `drafts.${UNIT_2}`, UNIT_1, UNIT_2, SETTINGS].sort()
const DRAFT_IDS = [`drafts.${DEV}`, `drafts.${UNIT_1}`, `drafts.${UNIT_2}`, SETTINGS].sort()

async function stateOf(fake: FakeSanity): Promise<string | undefined> {
  return (await loadPropertyReview(asClient(fake), SLUG))?.state
}

test.describe('round trips', () => {
  test('publish, take off the website, publish again', async () => {
    const fake = importedProperty()
    const client = asClient(fake)
    expect(await stateOf(fake)).toBe('draft only')

    expect((await publishProperty(client, SLUG)).published).toEqual([DEV, UNIT_1, UNIT_2])
    expect(fake.ids()).toEqual(ALL_IDS)
    expect(await stateOf(fake)).toBe('published')
    // Publishing made the unit references strong, in the live version and in the kept draft.
    expect(fake.docs.get(UNIT_1)?.parentDevelopment).toEqual(strongRef)
    expect(fake.docs.get(`drafts.${UNIT_1}`)?.parentDevelopment).toEqual(strongRef)

    expect(await unpublishProperty(client, SLUG)).toEqual({ units: 2 })
    expect(fake.ids()).toEqual(DRAFT_IDS)
    expect(fake.docs.get(`drafts.${UNIT_1}`)?.parentDevelopment).toEqual(weakDevelopmentReference(DEV))
    // The content is kept.
    expect(fake.docs.get(`drafts.${UNIT_1}`)?.price).toBe('$1,000,000')
    const review = await loadPropertyReview(client, SLUG)
    expect(review?.state).toBe('off the website')
    expect(review?.unpublishedAt).toBeTruthy()
    expect(review?.pending.map((change) => change.kind)).toEqual(['new', 'new', 'new'])
    expect((await listProperties(client))[0]).toMatchObject({ slug: SLUG, state: 'off the website', units: { total: 2, live: 0 } })

    // Discard would delete the only copy of the pages.
    await expect(discardChanges(client, SLUG)).rejects.toThrow('off the website')
    expect(fake.ids()).toEqual(DRAFT_IDS)

    expect((await publishProperty(client, SLUG)).published).toEqual([DEV, UNIT_1, UNIT_2])
    expect(fake.ids()).toEqual(ALL_IDS)
    expect(await stateOf(fake)).toBe('published')
    expect(fake.docs.get(SETTINGS)?.unpublishedAt).toBeUndefined()
  })

  test('draft changes that were not published yet survive taking the property off the website', async () => {
    const fake = importedProperty()
    const client = asClient(fake)
    await publishProperty(client, SLUG)
    await client.patch(`drafts.${UNIT_2}`).set({ price: '$2,000,000' }).commit()
    await unpublishProperty(client, SLUG)
    expect(fake.docs.get(`drafts.${UNIT_2}`)?.price).toBe('$2,000,000')
  })

  test('a unit taken off the website stays off through the next publish, until it is put back', async () => {
    const fake = importedProperty()
    const client = asClient(fake)
    await publishProperty(client, SLUG)

    expect(await holdUnit(client, SLUG, UNIT_2)).toEqual({ wasLive: true })
    expect(fake.docs.has(UNIT_2)).toBe(false)
    expect(fake.docs.has(`drafts.${UNIT_2}`)).toBe(true)
    let review = await loadPropertyReview(client, SLUG)
    expect(review?.state).toBe('published')
    expect(review?.pending).toEqual([])
    expect(review?.units.map((row) => [row.unitNumber, row.isPublished, row.isHeld])).toEqual([['1N', true, false], ['2N', false, true]])

    // Another change is published: the held unit is skipped.
    await client.patch(`drafts.${UNIT_1}`).set({ price: '$1,100,000' }).commit()
    expect(await publishProperty(client, SLUG)).toEqual({ published: [UNIT_1], skipped: 1 })
    expect(fake.docs.has(UNIT_2)).toBe(false)

    // Discard leaves the held unit's draft alone.
    await client.patch(`drafts.${UNIT_1}`).set({ price: '$1,200,000' }).commit()
    await discardChanges(client, SLUG)
    expect(fake.docs.get(`drafts.${UNIT_1}`)?.price).toBe('$1,100,000')
    expect(fake.docs.has(`drafts.${UNIT_2}`)).toBe(true)

    await releaseUnit(client, SLUG, UNIT_2)
    review = await loadPropertyReview(client, SLUG)
    expect(review?.state).toBe('unpublished changes')
    expect(review?.pending.map((change) => change.label)).toEqual(['Unit 2N'])
    expect(await publishProperty(client, SLUG)).toEqual({ published: [UNIT_2], skipped: 0 })
    expect(fake.ids()).toEqual(ALL_IDS)
  })

  test('a held unit survives taking the whole property off and putting it back', async () => {
    const fake = importedProperty()
    const client = asClient(fake)
    await publishProperty(client, SLUG)
    await holdUnit(client, SLUG, UNIT_2)
    await unpublishProperty(client, SLUG)
    expect(fake.ids()).toEqual(DRAFT_IDS)
    expect((await publishProperty(client, SLUG)).published).toEqual([DEV, UNIT_1])
    expect(fake.docs.has(UNIT_2)).toBe(false)
    expect(fake.docs.has(`drafts.${UNIT_2}`)).toBe(true)
  })

  test('a unit can be kept off before the first publish', async () => {
    const fake = importedProperty()
    const client = asClient(fake)
    expect(await holdUnit(client, SLUG, UNIT_2)).toEqual({ wasLive: false })
    expect((await publishProperty(client, SLUG)).published).toEqual([DEV, UNIT_1])
    expect(fake.docs.has(UNIT_2)).toBe(false)
  })

  test('discarding a never-published property deletes everything, then it can be removed from the tool', async () => {
    const fake = importedProperty()
    const client = asClient(fake)
    await holdUnit(client, SLUG, UNIT_2)
    await expect(removeProperty(client, SLUG)).rejects.toThrow('still has pages')
    await discardChanges(client, SLUG)
    expect(fake.ids()).toEqual([SETTINGS])
    expect(fake.docs.get(SETTINGS)?.unpublishedUnits).toBeUndefined()
    expect(await stateOf(fake)).toBe('not imported')
    await removeProperty(client, SLUG)
    expect(fake.ids()).toEqual([])
  })

  test('the fake refuses to delete a development that a unit still points at strongly', async () => {
    const fake = importedProperty()
    const client = asClient(fake)
    await publishProperty(client, SLUG)
    await expect(client.mutate([{ delete: { id: DEV } }])).rejects.toThrow('cannot be deleted')
    expect(fake.ids()).toEqual(ALL_IDS)
  })
})
