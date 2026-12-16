/**
 * Checks for lib/listing-sync with no HubSpot, Sanity or model calls: pure plans, and whole runs against the
 * in-memory harness (scripts/pipeline/sync-test-harness.ts).
 *   npx tsx scripts/pipeline/check-sync.ts
 */

import assert from 'node:assert/strict'
import { pickDevelopmentCompany } from '../../lib/hubspot/companies'
import type { DevelopmentRecord, ListingRecord } from '../../lib/hubspot/records'
import { bearerMatches } from '../../lib/listing-sync/auth'
import { resolveSyncTarget } from '../../lib/listing-sync/config'
import { buildBatchRequests, checkBatchResponse, createHubSpotWriter, parseRecordAllowlist, type HubSpotWriter } from '../../lib/listing-sync/hubspot-writer'
import { advanceSweep, generateBaseline, planSweep } from '../../lib/listing-sync/out-of-date'
import {
  generateFieldUpdates,
  isCopyProperty,
  MAX_OUT_OF_DATE_BLOCK_CHARS,
  NO_AI_REWRITE_LINE,
  parseSiteUrl,
  planOutOfDateWrite,
  publishFieldUpdates,
  renderOutOfDateBlock,
  renderSyncErrorNotes,
  splitOutOfDateBlock,
  SYNC_ERROR_HEADING,
  withOutOfDateBlock,
} from '../../lib/listing-sync/payloads'
import { SimulatedCrashError } from '../../lib/listing-sync/run'
import { fingerprintId, writeBaseline } from '../../lib/listing-sync/state'
import {
  diffListingFields,
  idempotencyKey,
  incrementalTouchesLivePages,
  isEmptyIncrementalPlan,
  listingTarget,
  planDevelopmentPublish,
  planDevelopmentUnpublish,
  planIncremental,
  planSteps,
  slugConflicts,
  TRANSITION_PRIORITY,
  TRANSITION_STEPS,
  transitionFor,
  type DocPair,
  type ListingTarget,
  type PipelineState,
  type SyncDoc,
} from '../../lib/listing-sync/transitions'
import {
  AI_NOTES,
  DEV_DOC,
  DEV_ID,
  developmentBundle,
  developmentRecord,
  harness,
  runOnce,
  sanityDoc,
  UNIT_A,
  UNIT_B,
  unitRecord,
  writesTo,
  emptyDevelopmentCopy,
  type Harness,
} from './sync-test-harness'
import { copyHash } from '../../lib/ai/copy-fields'
import type { CopyOutcome } from '../../lib/ai/property-builder'
import { emptyCopyLedger, planCopySync } from '../../lib/listing-sync/copy-sync'

let passed = 0
async function check(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn()
  passed++
  console.log(`ok  ${name}`)
}

const DEV = 'development-hs-910000001'
const doc = (id: string, overrides: Partial<SyncDoc> = {}): SyncDoc => ({
  _id: id,
  _type: id.includes('development') ? 'development' : 'listing',
  _rev: `rev-${id}`,
  hubspotId: id.replace(/^drafts\./, '').replace(/^(development|listing)-hs-/, ''),
  slug: id.includes('development') ? '1658-n-burling-test' : 'unit-1n',
  name: id.includes('development') ? '1658 N. Burling (TEST)' : null,
  address: id.includes('development') ? '1658 N. Burling (TEST)' : null,
  unitNumber: id.includes('development') ? null : '1N',
  statusType: id.includes('development') ? null : 'active',
  listingType: id.includes('development') ? null : 'developmentUnit',
  price: id.includes('development') ? null : '1895000',
  mlsNumber: null,
  unitsAvailable: id.includes('development') ? 3 : null,
  parentDevelopment: id.includes('development') ? null : { _type: 'reference', _ref: DEV },
  headline: null,
  architectureNarrative: null,
  finishPackages: null,
  seoTitle: null,
  seoDescription: null,
  description: null,
  ...overrides,
})
const publishable = (price: string | null = '1895000', statusType: 'active' | 'coming' | 'sold' | 'underContract' = 'active', mlsNumber: string | null = null): ListingTarget => ({
  kind: 'publishable',
  values: { price, statusType, mlsNumber },
})

function listing(overrides: { website_status?: ListingRecord['sync']['website_status']; listing_status?: ListingRecord['unit']['listing_status']; hs_price?: number | null; mls?: string | null }): ListingRecord {
  return {
    kind: 'listing',
    objectTypeId: '0-420',
    id: '910000011',
    appUrl: 'fixture://listing/910000011',
    createdAt: '2026-12-13T12:00:00.000Z',
    updatedAt: '2026-12-13T12:00:00.000Z',
    missingDefinitions: [],
    native: {
      hs_name: null, hs_address_1: null, hs_address_2: null, hs_city: null, hs_state_province: null, hs_zip: null, hs_neighborhood: null,
      hs_listing_type: null, hs_price: overrides.hs_price === undefined ? 1895000 : overrides.hs_price, hs_bedrooms: 3, hs_bathrooms: 3.1,
      hs_square_footage: 3050, hs_year_built: null, hs_lot_size: null, hs_lastmodifieddate: null,
    },
    sync: {
      website_status: overrides.website_status === undefined ? 'published' : overrides.website_status,
      sanity_id: null, website_preview_url: null, live_website_url: null, photo_gallery_url: null, revision_notes: null, ai_sync_notes: null,
      website_out_of_date: null, last_synced_at: null,
    },
    unit: {
      listing_type: null, unit_number: '1N', mls_number: overrides.mls ?? null, hoa_monthly: null, annual_taxes: null, parking: null,
      outdoor_space: null, listing_status: overrides.listing_status === undefined ? 'active' : overrides.listing_status, exposure: null, unit_floor: null,
      floor_plan: null, brochure: null, rooms_override: null,
    },
    copy: { web_description: null, web_seo_title: null, web_seo_description: null },
  }
}

async function main(): Promise<void> {
  // -------------------------------------------------------------------------------------------
  await check('transitions: website_status → transition; priority; status flip is the last step', () => {
    assert.equal(transitionFor('generate_ai_draft'), 'generate')
    assert.equal(transitionFor('publish_to_website'), 'publish')
    assert.equal(transitionFor('unpublish'), 'unpublish')
    assert.equal(transitionFor('published'), 'incremental')
    assert.equal(transitionFor('draft_ready'), 'incremental', 'Draft Ready drivers get structured fields and the out-of-date check')
    for (const idle of ['internal_only', 'sync_error', null] as const) assert.equal(transitionFor(idle), null)
    assert.deepEqual([...TRANSITION_STEPS.generate], ['build', 'baseline', 'hubspot-fields', 'copy-backup', 'hubspot-status'], 'the baseline and copy backup are stored before the status flip')
    assert.ok(TRANSITION_PRIORITY.unpublish < TRANSITION_PRIORITY.publish && TRANSITION_PRIORITY.publish < TRANSITION_PRIORITY.incremental)
    assert.ok(TRANSITION_PRIORITY.incremental < TRANSITION_PRIORITY.generate, 'the one AI bundle runs after the quick work')
    for (const steps of Object.values(TRANSITION_STEPS)) assert.equal(steps[steps.length - 1], 'hubspot-status')
    assert.deepEqual([...TRANSITION_STEPS.publish.slice(0, 2)], ['publish', 'revalidate'])
  })

  await check('idempotency: key format; a new status flip is a new key; only the unfinished tail reruns', () => {
    const key = idempotencyKey(DEV, 'generate', '2026-12-13T20:00:00Z')
    assert.equal(key, 'development-hs-910000001:generate:2026-12-13T20:00:00.000Z')
    assert.notEqual(key, idempotencyKey(DEV, 'generate', '2026-12-13T20:05:00Z'))
    assert.notEqual(key, idempotencyKey(DEV, 'publish', '2026-12-13T20:00:00Z'))
    assert.throws(() => idempotencyKey('drafts.x', 'generate', '2026-12-13T20:00:00Z'), /published Sanity document id/)
    assert.throws(() => idempotencyKey(DEV, 'generate', 'yesterday'), /not a date/)

    const fresh = planSteps(null, key, 'generate')
    assert.deepEqual(fresh, { resumed: false, alreadyComplete: false, done: [], todo: ['build', 'baseline', 'hubspot-fields', 'copy-backup', 'hubspot-status'] })
    const state: PipelineState = {
      key, transition: 'generate', runId: 'run-1', startedAt: '2026-12-13T20:00:01Z', completedAt: null, failed: null,
      steps: {
        build: { doneAt: '2026-12-13T20:01:00Z', output: '{}' },
        baseline: { doneAt: '2026-12-13T20:01:00Z', output: '{}' },
        'hubspot-fields': { doneAt: '2026-12-13T20:01:01Z', output: '{}' },
        'copy-backup': { doneAt: '2026-12-13T20:01:02Z', output: '{}' },
      },
    }
    const resumed = planSteps(state, key, 'generate')
    assert.deepEqual(resumed.todo, ['hubspot-status'])
    assert.equal(resumed.resumed, true)
    assert.equal(planSteps(state, idempotencyKey(DEV, 'generate', '2026-12-13T21:00:00Z'), 'generate').todo.length, 5, 'an older key is ignored')
    const complete = planSteps({ ...state, completedAt: 'x', steps: { ...state.steps, 'hubspot-status': { doneAt: 'x', output: '{}' } } }, key, 'generate')
    assert.equal(complete.alreadyComplete, true)
  })

  await check('value-diff: only changed structured fields; none → null', () => {
    const live = doc('listing-hs-910000011')
    assert.equal(diffListingFields({ price: '1895000', statusType: 'active', mlsNumber: null }, live), null)
    assert.deepEqual(diffListingFields({ price: '1995000', statusType: 'active', mlsNumber: null }, live), { set: { price: '1995000' }, unset: [], changed: ['price'] })
    assert.deepEqual(diffListingFields({ price: null, statusType: 'underContract', mlsNumber: 'M1' }, live), {
      set: { statusType: 'underContract', mlsNumber: 'M1' },
      unset: ['price'],
      changed: ['price', 'statusType', 'mlsNumber'],
    })
  })

  await check('never-published / Internal Only: targets come off the site; empty status and bad price are problems', () => {
    assert.deepEqual(listingTarget(listing({}), 'Unit 1N', { isUnit: true }), publishable())
    const off = listingTarget(listing({ listing_status: 'off_market' }), 'Unit 1N', { isUnit: true })
    assert.equal(off.kind, 'remove')
    assert.equal(off.kind === 'remove' && off.internalOnly, false)
    assert.equal(listingTarget(listing({ listing_status: 'packaging_prep' }), 'Unit 1N', { isUnit: true }).kind, 'remove')
    const internal = listingTarget(listing({ website_status: 'internal_only' }), 'Unit 1N', { isUnit: true })
    assert.equal(internal.kind === 'remove' && internal.internalOnly, true)
    assert.equal(listingTarget(listing({ website_status: 'internal_only' }), 'Listing', { isUnit: false }).kind, 'publishable', 'a standalone driver is not excluded by its own status')
    assert.match(String(listingTarget(listing({ listing_status: null }), 'Unit 1N', { isUnit: true }).kind === 'problem' && 'empty'), /empty/)
    const bad = listingTarget(listing({ hs_price: 12.5 }), 'Unit 1N', { isUnit: true })
    assert.equal(bad.kind, 'problem')
    assert.equal(listingTarget(listing({ mls: '  ' }), 'Unit 1N', { isUnit: true }).kind === 'publishable', true)
  })

  await check('slug collisions: legacy top-level listing blocks; unit slugs only within their parent', () => {
    const candidates = [
      { _id: 'legacy-1658', _type: 'listing', parentRef: null, label: '1658 N. Burling' },
      { _id: DEV, _type: 'development', parentRef: null, label: 'own' },
      { _id: `drafts.${DEV}`, _type: 'development', parentRef: null, label: 'own draft' },
      { _id: 'versions.r1.other', _type: 'development', parentRef: null, label: 'release version' },
      { _id: 'listing-hs-1', _type: 'listing', parentRef: 'development-hs-other', label: 'unit of another building' },
    ]
    assert.deepEqual(slugConflicts(candidates, { kind: 'top' }, DEV).map((c) => c._id), ['legacy-1658'])
    const units = [
      { _id: 'listing-hs-2', _type: 'listing', parentRef: DEV, label: '1N' },
      { _id: 'listing-hs-3', _type: 'listing', parentRef: 'development-hs-other', label: '1N' },
      { _id: 'listing-hs-910000011', _type: 'listing', parentRef: DEV, label: 'own' },
    ]
    assert.deepEqual(slugConflicts(units, { kind: 'unit', parentId: DEV }, 'listing-hs-910000011').map((c) => c._id), ['listing-hs-2'])
  })

  await check('publish plan: development first, refs strengthened, structured fields updated, excluded units taken down', () => {
    const unitDraft = (id: string, overrides: Partial<SyncDoc> = {}) => doc(`drafts.${id}`, overrides)
    const plan = planDevelopmentPublish({
      hubspotId: '910000001',
      documentId: DEV,
      pair: { draft: doc(`drafts.${DEV}`), published: null },
      unitsAvailable: 3,
      units: [
        // Weak ref with _strengthenOnPublish: the publish action strengthens it, no edit needed.
        { hubspotId: '910000011', label: 'Unit 1N', documentId: 'listing-hs-910000011', pair: { draft: unitDraft('listing-hs-910000011', { parentDevelopment: { _ref: DEV, _weak: true, _strengthenOnPublish: { type: 'development' } } }), published: null }, target: publishable() },
        // Weak ref without it + a price change in HubSpot: one edit (strong ref + price) before its publish.
        { hubspotId: '910000012', label: 'Unit 1S', documentId: 'listing-hs-910000012', pair: { draft: unitDraft('listing-hs-910000012', { hubspotId: '910000012', slug: 'unit-1s', parentDevelopment: { _ref: DEV, _weak: true } }), published: null }, target: publishable('1995000') },
        // Off-Market and currently live: unpublished.
        { hubspotId: '910000013', label: 'Unit 2N', documentId: 'listing-hs-910000013', pair: { draft: null, published: doc('listing-hs-910000013', { hubspotId: '910000013', slug: 'unit-2n' }) }, target: { kind: 'remove', reason: 'never published', internalOnly: false } },
      ],
      orphans: [],
    })
    assert.deepEqual(plan.problems, [])
    const summary = plan.actions.map((action) => `${action.actionType.replace('sanity.action.document.', '')}:${'publishedId' in action ? action.publishedId : ''}`)
    assert.deepEqual(summary, [
      `publish:${DEV}`,
      'publish:listing-hs-910000011',
      'edit:listing-hs-910000012',
      'publish:listing-hs-910000012',
      'unpublish:listing-hs-910000013',
    ])
    const edit = plan.actions[2]
    if (edit.actionType !== 'sanity.action.document.edit') throw new Error('expected edit')
    assert.deepEqual(edit.patch.set, { price: '1995000', parentDevelopment: { _type: 'reference', _ref: DEV } })
    const devPublish = plan.actions[0]
    if (devPublish.actionType !== 'sanity.action.document.publish') throw new Error('expected publish')
    assert.equal(devPublish.ifDraftRevisionId, `rev-drafts.${DEV}`)
    const editedPublish = plan.actions[3]
    if (editedPublish.actionType !== 'sanity.action.document.publish') throw new Error('expected publish')
    assert.equal(editedPublish.ifDraftRevisionId, undefined, 'no draft guard after an edit in the same transaction')
    assert.deepEqual(plan.live.map((d) => d.path), ['/inventory/1658-n-burling-test', '/inventory/1658-n-burling-test/unit-1n', '/inventory/1658-n-burling-test/unit-1s'])
    assert.deepEqual(plan.removed.map((d) => d.documentId), ['listing-hs-910000013'])
    assert.deepEqual(plan.slugChecks.map((c) => c.scope.kind), ['top', 'unit', 'unit'])
  })

  await check('publish plan: refuses without drafts, with a unit of another building, or with nothing publishable', () => {
    const empty: DocPair = { draft: null, published: null }
    assert.match(planDevelopmentPublish({ hubspotId: '1', documentId: DEV, pair: empty, unitsAvailable: 0, units: [], orphans: [] }).problems[0], /Generate AI Draft first/)
    const wrongParent = planDevelopmentPublish({
      hubspotId: '910000001', documentId: DEV, pair: { draft: doc(`drafts.${DEV}`), published: null }, unitsAvailable: 1,
      units: [{ hubspotId: '910000011', label: 'Unit 1N', documentId: 'listing-hs-910000011', pair: { draft: doc('drafts.listing-hs-910000011', { parentDevelopment: { _ref: 'development-hs-x' } }), published: null }, target: publishable() }],
      orphans: [],
    })
    assert.ok(wrongParent.problems.some((p) => /belongs to development development-hs-x/.test(p)))
    const noDraftUnit = planDevelopmentPublish({
      hubspotId: '910000001', documentId: DEV, pair: { draft: doc(`drafts.${DEV}`), published: null }, unitsAvailable: 1,
      units: [{ hubspotId: '910000011', label: 'Unit 1N', documentId: 'listing-hs-910000011', pair: empty, target: publishable() }],
      orphans: [],
    })
    assert.ok(noDraftUnit.problems.some((p) => /no website draft for this unit/.test(p)))
    const allExcluded = planDevelopmentPublish({
      hubspotId: '910000001', documentId: DEV, pair: { draft: doc(`drafts.${DEV}`), published: null }, unitsAvailable: 0,
      units: [{ hubspotId: '910000011', label: 'Unit 1N', documentId: 'listing-hs-910000011', pair: empty, target: { kind: 'remove', reason: 'Internal Only', internalOnly: true } }],
      orphans: [],
    })
    assert.ok(allExcluded.problems.some((p) => /no unit can be published/.test(p)))
  })

  await check('unpublish plan: units first, strong refs weakened, then the development', () => {
    const plan = planDevelopmentUnpublish({
      documentId: DEV,
      hubspotId: '910000001',
      pair: { draft: null, published: doc(DEV) },
      units: [
        { documentId: 'listing-hs-910000011', hubspotId: '910000011', pair: { draft: null, published: doc('listing-hs-910000011') } },
        { documentId: 'listing-hs-910000012', hubspotId: '910000012', pair: { draft: doc('drafts.listing-hs-910000012', { parentDevelopment: { _ref: DEV, _weak: true, _strengthenOnPublish: { type: 'development' } } }), published: null } },
      ],
    })
    assert.deepEqual(
      plan.actions.map((action) => `${action.actionType.replace('sanity.action.document.', '')}:${'publishedId' in action ? action.publishedId : ''}`),
      ['unpublish:listing-hs-910000011', 'edit:listing-hs-910000011', `unpublish:${DEV}`]
    )
    const edit = plan.actions[1]
    if (edit.actionType !== 'sanity.action.document.edit') throw new Error('expected edit')
    assert.deepEqual(edit.patch.set, { parentDevelopment: { _type: 'reference', _ref: DEV, _weak: true, _strengthenOnPublish: { type: 'development' } } })
    assert.deepEqual(plan.removed.map((r) => r.role), ['unit', 'development'])
  })

  await check('incremental: no change → empty plan (ends the hs_lastmodifieddate loop); price → every existing doc; last_synced_at only for live changes', () => {
    const live = doc('listing-hs-910000011')
    const devLive = doc(DEV)
    const same = planIncremental({
      development: { hubspotId: '910000001', documentId: DEV, pair: { draft: null, published: devLive }, unitsAvailable: 3 },
      listings: [{ hubspotId: '910000011', label: 'Unit 1N', documentId: 'listing-hs-910000011', pair: { draft: null, published: live }, target: publishable() }],
    })
    assert.equal(isEmptyIncrementalPlan(same), true)
    assert.deepEqual(same.changedRecords, [])

    const priced = planIncremental({
      development: { hubspotId: '910000001', documentId: DEV, pair: { draft: null, published: devLive }, unitsAvailable: 3 },
      listings: [
        { hubspotId: '910000011', label: 'Unit 1N', documentId: 'listing-hs-910000011', pair: { draft: doc('drafts.listing-hs-910000011', { price: '1895000' }), published: live }, target: publishable('1995000') },
        { hubspotId: '910000012', label: 'Unit 1S (draft only)', documentId: 'listing-hs-910000012', pair: { draft: doc('drafts.listing-hs-910000012'), published: null }, target: publishable('1') },
      ],
    })
    assert.deepEqual(priced.patches.map((p) => [p.id, p.rev, p.operations.set]), [
      ['listing-hs-910000011', 'rev-listing-hs-910000011', { price: '1995000' }],
      ['drafts.listing-hs-910000011', 'rev-drafts.listing-hs-910000011', { price: '1995000' }],
      ['drafts.listing-hs-910000012', 'rev-drafts.listing-hs-910000012', { price: '1' }],
    ])
    assert.deepEqual(priced.changedRecords, ['910000001', '910000011'], 'a draft-only change writes nothing to HubSpot')
    assert.equal(priced.unpublish.length, 0)
    assert.equal(incrementalTouchesLivePages(priced), true)

    const offMarket = planIncremental({
      development: { hubspotId: '910000001', documentId: DEV, pair: { draft: null, published: devLive }, unitsAvailable: 2 },
      listings: [{ hubspotId: '910000013', label: 'Unit 2N', documentId: 'listing-hs-910000013', pair: { draft: null, published: doc('listing-hs-910000013') }, target: { kind: 'remove', reason: 'Off-Market', internalOnly: false } }],
    })
    assert.deepEqual(offMarket.unpublish.map((a) => a.actionType), ['sanity.action.document.unpublish'])
    assert.deepEqual(offMarket.patches.map((p) => [p.id, p.operations.set]), [[DEV, { unitsAvailable: 2 }]])
  })

  await check('incremental on drafts: Draft Ready drafts patched (no live change, no revalidate); draft-only problems and exclusions skipped', () => {
    const drafts = planIncremental({
      development: { hubspotId: '910000001', documentId: DEV, pair: { draft: doc(`drafts.${DEV}`), published: null }, unitsAvailable: 1 },
      listings: [
        { hubspotId: '910000011', label: 'Unit 1N', documentId: 'listing-hs-910000011', pair: { draft: doc('drafts.listing-hs-910000011'), published: null }, target: publishable('1995000', 'underContract', 'MLS1') },
        { hubspotId: '910000012', label: 'Unit 1S', documentId: 'listing-hs-910000012', pair: { draft: doc('drafts.listing-hs-910000012'), published: null }, target: { kind: 'problem', problem: 'Unit 1S: Website Listing Status is empty.' } },
        { hubspotId: '910000013', label: 'Unit 2N', documentId: 'listing-hs-910000013', pair: { draft: doc('drafts.listing-hs-910000013'), published: null }, target: { kind: 'remove', reason: 'Off-Market', internalOnly: false } },
        { hubspotId: '910000014', label: 'Unit 2S (no draft)', documentId: 'listing-hs-910000014', pair: { draft: null, published: null }, target: publishable('5') },
      ],
    })
    assert.deepEqual(drafts.problems, [], 'a draft-only problem does not fail the sync (Publish checks it again)')
    assert.deepEqual(drafts.skippedDrafts, ['Unit 1S: Website Listing Status is empty. (draft not updated)'])
    assert.deepEqual(drafts.patches.map((p) => [p.id, p.operations.set]), [
      ['drafts.listing-hs-910000011', { price: '1995000', statusType: 'underContract', mlsNumber: 'MLS1' }],
      [`drafts.${DEV}`, { unitsAvailable: 1 }],
    ])
    assert.deepEqual(drafts.unpublish, [], 'a draft-only unit is not on the site')
    assert.deepEqual(drafts.changedRecords, [])
    assert.equal(incrementalTouchesLivePages(drafts), false)

    const liveProblem = planIncremental({
      development: null,
      listings: [{ hubspotId: '910000011', label: 'Unit 1N', documentId: 'listing-hs-910000011', pair: { draft: doc('drafts.listing-hs-910000011'), published: doc('listing-hs-910000011') }, target: { kind: 'problem', problem: 'Unit 1N: bad price' } }],
    })
    assert.deepEqual(liveProblem.problems, ['Unit 1N: bad price'], 'a live doc that cannot be updated is still a Sync Error')
  })

  await check('cron secret: timing-safe Bearer compare', () => {
    const secret = 'a-very-long-cron-secret-123'
    assert.equal(bearerMatches(`Bearer ${secret}`, secret), true)
    assert.equal(bearerMatches(`Bearer ${secret}x`, secret), false)
    assert.equal(bearerMatches(`Bearer wrong`, secret), false)
    assert.equal(bearerMatches(secret, secret), false, 'scheme required')
    assert.equal(bearerMatches(null, secret), false)
    assert.equal(bearerMatches('Bearer ', secret), false)
    assert.throws(() => bearerMatches('Bearer x', 'short'), /at least 16/)
  })

  await check('HubSpot writer: batches per object, allowlisted properties, 207 → failed ids, allowlist enforced', async () => {
    const requests = buildBatchRequests([
      { objectTypeId: '0-970', id: '910000001', properties: { website_status: 'draft_ready' } },
      { objectTypeId: '0-420', id: '910000011', properties: { website_status: 'draft_ready', last_synced_at: '2026-12-13T20:00:00.000Z' } },
    ])
    assert.deepEqual(requests.map((r) => r.path), ['/crm/v3/objects/0-970/batch/update', '/crm/v3/objects/0-420/batch/update'])
    assert.throws(() => buildBatchRequests([{ objectTypeId: '0-420', id: '1', properties: {} }]), /no properties/)
    assert.throws(
      () => buildBatchRequests([{ objectTypeId: '0-420', id: '1', properties: { website_status: 'draft_ready' } }, { objectTypeId: '0-420', id: '1', properties: { sanity_id: 'x' } }]),
      /twice/
    )
    assert.throws(
      () => checkBatchResponse(207, { status: 'COMPLETE', results: [{ id: '1' }], errors: [{ status: 'error', message: 'Property values were not valid', context: { ids: ['2'] } }] }, ['1', '2'], '/p'),
      /207\) for record\(s\) 2: Property values were not valid/
    )
    assert.throws(() => checkBatchResponse(200, { results: [{ id: '1' }] }, ['1', '2'], '/p'), /did not confirm record\(s\) 2/)
    assert.throws(() => checkBatchResponse(403, { message: 'This app hasn\'t been granted all required scopes' }, ['1'], '/p'), /crm\.objects\.projects\.write/)
    assert.doesNotThrow(() => checkBatchResponse(200, { results: [{ id: '1' }, { id: '2' }] }, ['1', '2'], '/p'))

    assert.throws(() => createHubSpotWriter({ mode: 'write', allow: null, log: () => undefined }), /allowlist/)
    let fetched = 0
    const fakeFetch: typeof fetch = async () => {
      fetched++
      return new Response(JSON.stringify({ results: [{ id: '614298869294' }] }), { status: 200 })
    }
    const writer = createHubSpotWriter({ mode: 'write', allow: parseRecordAllowlist('614298869294,614299180840'), log: () => undefined, fetchImpl: fakeFetch })
    assert.equal(writer.allows('614298869294'), true)
    assert.equal(writer.allows('999'), false)
    await assert.rejects(writer.update([{ objectTypeId: '0-420', id: '999', properties: { website_status: 'sync_error' } }], 't'), /not in the approved allowlist/)
    assert.equal(fetched, 0, 'a refused write sends nothing')
    const previous = process.env.HUBSPOT_API_KEY
    process.env.HUBSPOT_API_KEY = 'test-token'
    await writer.update([{ objectTypeId: '0-970', id: '614298869294', properties: { website_status: 'draft_ready' } }], 't')
    process.env.HUBSPOT_API_KEY = previous
    assert.equal(fetched, 1)
    assert.throws(() => parseRecordAllowlist(''), /empty/)
    assert.throws(() => parseRecordAllowlist('12,abc'), /not a numeric/)
    const printer = createHubSpotWriter({ mode: 'print', allow: null, log: () => undefined })
    await printer.update([{ objectTypeId: '0-420', id: '1', properties: { live_website_url: '' } }], 'print')
    assert.equal(printer.requests.length, 1)
    assert.equal(printer.allows('anything'), true)
  })

  await check('payloads: preview/live links from PIPELINE_SITE_URL; Sync Error notes; publish replaces only an error note', () => {
    assert.throws(() => parseSiteUrl(undefined), /PIPELINE_SITE_URL is not set/)
    assert.throws(() => parseSiteUrl('www.portergoldberg.com'), /not a URL/)
    assert.throws(() => parseSiteUrl('https://www.portergoldberg.com/inventory'), /bare origin/)
    assert.equal(parseSiteUrl('http://localhost:3000/'), 'http://localhost:3000')
    const [update, unitUpdate] = generateFieldUpdates(
      'http://localhost:3000',
      [{ hubspotId: '910000001', objectTypeId: '0-970', documentId: DEV }, { hubspotId: '910000011', objectTypeId: '0-420', documentId: 'listing-hs-910000011' }],
      { '910000001': 'notes', '910000011': 'unit notes' },
      new Date('2026-12-13T20:00:00Z'),
      { objectTypeId: '0-970', hubspotId: '910000001' },
      {}
    )
    assert.deepEqual(update.properties, {
      sanity_id: DEV,
      website_preview_url: `http://localhost:3000/client/preview/${DEV}`,
      ai_sync_notes: 'notes',
      last_synced_at: '2026-12-13T20:00:00.000Z',
      website_out_of_date: 'false',
    })
    assert.equal(unitUpdate.properties.website_out_of_date, undefined, 'the flag lives on the driver only')
    assert.throws(
      () => generateFieldUpdates('http://localhost:3000', [], {}, new Date('2026-12-13T20:00:00Z'), { objectTypeId: '0-970', hubspotId: '910000001' }, {}),
      /do not include the driver/
    )
    const notes = renderSyncErrorNotes({ at: new Date('2026-12-13T20:00:00Z'), runId: 'run-x', transition: 'publish', step: 'publish', message: 'm', problems: Array.from({ length: 300 }, (_, i) => `problem ${i} `.repeat(4)) })
    assert.ok(notes.startsWith(SYNC_ERROR_HEADING))
    assert.ok(notes.length <= 4000)
    const live = (currentNotes: string | null) =>
      publishFieldUpdates({ siteUrl: 'https://www.portergoldberg.com', live: [{ objectTypeId: '0-970', hubspotId: '1', path: '/inventory/x' }], removed: [], now: new Date('2026-12-13T20:00:00Z'), runId: 'run-y', driver: { hubspotId: '1', currentNotes } })[0].properties
    assert.equal(live('AI draft notes').ai_sync_notes, undefined)
    assert.match(live(notes).ai_sync_notes ?? '', /^Published .*\nLive page: https:\/\/www\.portergoldberg\.com\/inventory\/x$/)
  })

  await check('config: writes refused outside Vercel production unless a local dataset is named; production needs the allowlist', () => {
    assert.throws(() => resolveSyncTarget({}), /refuses to write outside Vercel production/)
    assert.throws(() => resolveSyncTarget({ VERCEL_ENV: 'preview', LISTING_SYNC_DATASET: 'production' }), /refused outside Vercel production/)
    assert.throws(() => resolveSyncTarget({ LISTING_SYNC_DATASET: 'staging' }), /LISTING_SYNC_HUBSPOT/)
    assert.throws(() => resolveSyncTarget({ LISTING_SYNC_DATASET: 'staging', LISTING_SYNC_HUBSPOT: 'write' }), /approved record ids/)
    assert.deepEqual(resolveSyncTarget({ LISTING_SYNC_DATASET: 'staging', LISTING_SYNC_HUBSPOT: 'print' }), {
      environment: 'explicit-local',
      dataset: 'staging',
      hubspot: { mode: 'print', allow: null },
    })
    assert.throws(() => resolveSyncTarget({ VERCEL_ENV: 'production', NEXT_PUBLIC_SANITY_DATASET: 'production' }), /LISTING_SYNC_HUBSPOT_ALLOW_RECORDS/)
    const prod = resolveSyncTarget({ VERCEL_ENV: 'production', NEXT_PUBLIC_SANITY_DATASET: 'production', LISTING_SYNC_HUBSPOT_ALLOW_RECORDS: 'all' })
    assert.equal(prod.hubspot.mode, 'write')
  })

  await check('companies: Primary wins, else the only one; several without a Primary throws', () => {
    assert.equal(pickDevelopmentCompany('1', []), null)
    assert.deepEqual(pickDevelopmentCompany('1', [{ companyId: '57601024908', typeIds: [1236, 1299] }, { companyId: '2', typeIds: [1236] }]), { companyId: '57601024908', primary: true })
    assert.deepEqual(pickDevelopmentCompany('1', [{ companyId: '3', typeIds: [1236] }]), { companyId: '3', primary: false })
    assert.throws(() => pickDevelopmentCompany('1', [{ companyId: '2', typeIds: [1236] }, { companyId: '3', typeIds: [1236] }]), /none is marked Primary/)
  })

  await outOfDateChecks()
  await copyChecks()

  console.log(`\n${passed} checks passed`)
}

// ---------------------------------------------------------------------------------------------
// Website Out of Date (pure parts, then whole runs against the in-memory harness)
// ---------------------------------------------------------------------------------------------

const CHECKED_AT = new Date('2026-12-13T21:40:00Z')
const BEDROOMS_BLOCK =
  'Website out of date (checked 2026-12-13 21:40 UTC):\n- Bedrooms (#1N): 2 → 3\n' +
  'Copy that may mention the old facts (not rewritten automatically): Unit #1N Website Copy. Edit it here, or clear it and Generate AI Draft for new AI copy.'
const RECORD = { kind: 'record', objectType: '0-970', recordId: DEV_ID } as const
const SCAN = { kind: 'scan' } as const

/** A Draft Ready building whose drafts match HubSpot, with a Generate baseline of the current records. */
async function draftReadyBuilding(options: { baseline: boolean; flag?: boolean | null; notes?: string | null } = { baseline: true }): Promise<Harness> {
  const h = harness()
  const bundle = developmentBundle(developmentRecord({ notes: options.notes === undefined ? AI_NOTES : options.notes, flag: options.flag ?? false }), [
    unitRecord(UNIT_A, '1N'),
    unitRecord(UNIT_B, '1S'),
  ])
  h.hubspot.add(bundle)
  h.sanity.put(sanityDoc(`drafts.${DEV_DOC}`, {}))
  h.sanity.put(sanityDoc(`drafts.listing-hs-${UNIT_A}`, { unitNumber: '1N' }))
  h.sanity.put(sanityDoc(`drafts.listing-hs-${UNIT_B}`, { unitNumber: '1S' }))
  if (options.baseline) {
    await writeBaseline(
      h.sanity,
      DEV_DOC,
      generateBaseline({
        driver: `0-970/${DEV_ID}`,
        fingerprint: h.fingerprints.fingerprintBundle({ bundle, attachments: [] }),
        inputLoadedAt: '2026-12-13T20:00:00.000Z',
        key: `${DEV_DOC}:generate:2026-12-13T19:59:00.000Z`,
        runId: 'run-generate',
      })
    )
  }
  h.hubspot.work = [{ driver: { objectTypeId: '0-970', id: DEV_ID }, reason: 'changed', status: null, via: `unit Listing ${UNIT_A} changed` }]
  return h
}

function unitOf(h: Harness, id: string): ListingRecord {
  const unit = h.hubspot.records().find((record): record is ListingRecord => record.kind === 'listing' && record.id === id)
  if (!unit) throw new Error(`no unit ${id}`)
  return unit
}

function devOf(h: Harness, id: string = DEV_ID): DevelopmentRecord {
  const dev = h.hubspot.records().find((record): record is DevelopmentRecord => record.kind === 'development' && record.id === id)
  if (!dev) throw new Error(`no development ${id}`)
  return dev
}

function storedBaseline(h: Harness, docId: string = DEV_DOC): NonNullable<ReturnType<Harness['sanity']['get']>> {
  const doc = h.sanity.get(fingerprintId(docId))
  if (!doc) throw new Error(`no ${fingerprintId(docId)}`)
  return doc
}

function lastCheckOf(h: Harness): { result: string; changed: number; full: boolean } {
  const json = storedBaseline(h).lastCheckJson
  if (typeof json !== 'string') throw new Error('no lastCheckJson')
  return JSON.parse(json)
}

function allProperties(writer: HubSpotWriter): string[] {
  return writer.requests.flatMap(({ request }) => request.body.inputs.flatMap((input) => Object.keys(input.properties)))
}

async function outOfDateChecks(): Promise<void> {
  await check('out-of-date block: format, flattened values, caps, 4,000-character notes', () => {
    const block = renderOutOfDateBlock({ changed: [{ label: 'Bedrooms (#1N)', before: '2', after: '3' }], aiRedo: [], copyMayBeStale: ['Unit #1N Website Copy'] }, CHECKED_AT)
    assert.equal(block, BEDROOMS_BLOCK)
    const facts = renderOutOfDateBlock({ changed: [{ label: 'Monthly HOA (#1N)', before: null, after: '450' }], aiRedo: [], copyMayBeStale: [] }, CHECKED_AT).split('\n')
    assert.deepEqual(facts.slice(1), ['- Monthly HOA (#1N): (empty) → 450', NO_AI_REWRITE_LINE])
    const multiline = renderOutOfDateBlock({ changed: [{ label: 'Revision Notes', before: null, after: `Line one\n\nLine two ${'x'.repeat(200)}` }], aiRedo: [], copyMayBeStale: ['Building Website Copy'] }, CHECKED_AT)
    assert.equal(multiline.includes('\n\n'), false, 'a value never adds a blank line (the block ends at the first one)')
    assert.match(multiline, /- Revision Notes: \(empty\) → Line one Line two x+…\n/)
    const many = renderOutOfDateBlock(
      { changed: Array.from({ length: 200 }, (_, i) => ({ label: `Field ${i}`, before: 'a', after: 'b' })), aiRedo: Array.from({ length: 60 }, (_, i) => `Unit #${i} description`), copyMayBeStale: [] },
      CHECKED_AT
    )
    assert.ok(many.length <= MAX_OUT_OF_DATE_BLOCK_CHARS, `${many.length} characters`)
    assert.match(many, /\n- … and \d+ more changes\nGenerate AI Draft will redo: Unit #0 description, .* and \d+ more\.$/)
    assert.throws(() => renderOutOfDateBlock({ changed: [], aiRedo: [], copyMayBeStale: [] }, CHECKED_AT), /at least one change/)

    const notes = withOutOfDateBlock(block, AI_NOTES)
    assert.equal(notes, `${block}\n\n${AI_NOTES}`, 'block on top, the rest intact')
    assert.deepEqual(splitOutOfDateBlock(notes), { block, rest: AI_NOTES })
    assert.deepEqual(splitOutOfDateBlock(AI_NOTES), { block: null, rest: AI_NOTES })
    assert.deepEqual(splitOutOfDateBlock(null), { block: null, rest: '' })
    assert.deepEqual(splitOutOfDateBlock(block), { block, rest: '' })
    const full = withOutOfDateBlock(many, 'n'.repeat(4000))
    assert.ok(full.length <= 4000 && full.startsWith(`${many}\n\nnnn`) && full.endsWith('Generate AI Draft rewrites these notes)'))
  })

  await check('out-of-date write plan: only what differs; the same body is kept (no "checked" refresh); take-down notes as the base', () => {
    const later = renderOutOfDateBlock({ changed: [{ label: 'Bedrooms (#1N)', before: '2', after: '3' }], aiRedo: [], copyMayBeStale: ['Unit #1N Website Copy'] }, new Date('2026-12-13T23:00:00Z'))
    assert.deepEqual(planOutOfDateWrite({ flag: null, notes: AI_NOTES }, { kind: 'flag', block: BEDROOMS_BLOCK }, null), {
      website_out_of_date: 'true',
      ai_sync_notes: `${BEDROOMS_BLOCK}\n\n${AI_NOTES}`,
    })
    assert.equal(planOutOfDateWrite({ flag: true, notes: `${BEDROOMS_BLOCK}\n\n${AI_NOTES}` }, { kind: 'flag', block: later }, null), null)
    assert.deepEqual(planOutOfDateWrite({ flag: true, notes: AI_NOTES }, { kind: 'flag', block: BEDROOMS_BLOCK }, null), { ai_sync_notes: `${BEDROOMS_BLOCK}\n\n${AI_NOTES}` })
    assert.deepEqual(planOutOfDateWrite({ flag: false, notes: `${BEDROOMS_BLOCK}\n\n${AI_NOTES}` }, { kind: 'flag', block: later }, null), { website_out_of_date: 'true' })
    assert.deepEqual(planOutOfDateWrite({ flag: true, notes: `${BEDROOMS_BLOCK}\n\n${AI_NOTES}` }, { kind: 'clear' }, null), { website_out_of_date: 'false', ai_sync_notes: AI_NOTES })
    assert.deepEqual(planOutOfDateWrite({ flag: true, notes: BEDROOMS_BLOCK }, { kind: 'clear' }, null), { website_out_of_date: 'false', ai_sync_notes: '' })
    assert.equal(planOutOfDateWrite({ flag: null, notes: AI_NOTES }, { kind: 'clear' }, null), null)
    assert.equal(planOutOfDateWrite({ flag: false, notes: null }, { kind: 'clear' }, null), null)
    assert.equal(planOutOfDateWrite({ flag: true, notes: `${BEDROOMS_BLOCK}\n\n${AI_NOTES}` }, { kind: 'keep' }, null), null)
    const takeDown = 'Taken off the website 2026-12-13 21:40 UTC · run r: Website Listing Status is "Off-Market" (never published).'
    assert.deepEqual(planOutOfDateWrite({ flag: true, notes: `${BEDROOMS_BLOCK}\n\n${AI_NOTES}` }, { kind: 'flag', block: later }, null, takeDown), {
      ai_sync_notes: `${BEDROOMS_BLOCK}\n\n${takeDown}`,
    })
    assert.equal(planOutOfDateWrite({ flag: false, notes: AI_NOTES }, { kind: 'clear' }, null, takeDown), null)
  })

  await check('publish keeps an out-of-date block above the note that replaces a Sync Error', () => {
    const error = renderSyncErrorNotes({ at: CHECKED_AT, runId: 'run-x', transition: 'publish', step: 'publish', message: 'm', problems: [] })
    const [update] = publishFieldUpdates({
      siteUrl: 'https://www.portergoldberg.com',
      live: [{ objectTypeId: '0-970', hubspotId: DEV_ID, path: '/inventory/x' }],
      removed: [],
      now: CHECKED_AT,
      runId: 'run-y',
      driver: { hubspotId: DEV_ID, currentNotes: `${BEDROOMS_BLOCK}\n\n${error}` },
    })
    assert.match(update.properties.ai_sync_notes ?? '', new RegExp(`^${BEDROOMS_BLOCK.replace(/[()#.]/g, '\\$&')}\\n\\nPublished `))
  })

  await check('sweep cadence (pure): first sweep, not due within the hour, continues until done, then hourly; force / off', () => {
    const t0 = new Date('2026-12-13T20:00:00Z')
    assert.equal(planSweep(null, t0, 'auto').kind, 'start')
    assert.equal(planSweep(null, t0, 'off').kind, 'off')
    const running = { startedAt: t0.toISOString(), completedAt: null, pending: ['0-970/1', '0-970/2'] }
    assert.equal(planSweep(running, new Date('2026-12-13T22:00:00Z'), 'auto').kind, 'continue', 'an unfinished sweep continues')
    const half = advanceSweep(running, new Set(['0-970/1']), new Date('2026-12-13T20:02:00Z'))
    assert.deepEqual(half, { startedAt: t0.toISOString(), completedAt: null, pending: ['0-970/2'] })
    const done = advanceSweep(half, new Set(['0-970/2']), new Date('2026-12-13T20:04:00Z'))
    assert.equal(done.completedAt, '2026-12-13T20:04:00.000Z')
    assert.deepEqual(planSweep(done, new Date('2026-12-13T20:30:00Z'), 'auto'), { kind: 'not-due', nextAt: '2026-12-13T21:00:00.000Z' })
    assert.equal(planSweep(done, new Date('2026-12-13T21:00:00Z'), 'auto').kind, 'start')
    assert.equal(planSweep(done, new Date('2026-12-13T20:30:00Z'), 'force').kind, 'start')
  })

  await check('run: Generate stores the baseline of its exact input before any HubSpot write, then clears the flag and the block', async () => {
    const h = harness()
    h.hubspot.add(developmentBundle(developmentRecord({ website_status: 'generate_ai_draft', flag: true, notes: `${BEDROOMS_BLOCK}\n\nold notes` }), [unitRecord(UNIT_A, '1N'), unitRecord(UNIT_B, '1S')]))
    await assert.rejects(runOnce(h, RECORD, '2026-12-13T20:01:00Z', { simulateCrashAfter: 'baseline' }), SimulatedCrashError)
    const early = storedBaseline(h)
    assert.equal(early.source, 'generate')
    assert.equal(early.key, `${DEV_DOC}:generate:2026-12-13T20:00:00.000Z`)
    assert.equal(early.baselineAt, '2026-12-13T20:01:00.000Z')
    assert.equal(early.fingerprintJson, JSON.stringify(h.fingerprints.fingerprintBundle(h.build.inputs[0])), 'the fingerprint of the input the build got')
    assert.equal(devOf(h).sync.website_status, 'generate_ai_draft', 'the baseline lands before the status flip')
    assert.equal(devOf(h).sync.website_out_of_date, true)

    const { report, writer } = await runOnce(h, RECORD, '2026-12-13T20:30:00Z')
    assert.equal(report.ok, true, report.errors.join('; '))
    assert.deepEqual(report.bundles[0].stepsSkipped, ['build', 'baseline'])
    assert.deepEqual(report.bundles[0].stepsRun, ['hubspot-fields', 'copy-backup', 'hubspot-status'])
    const [fields, status] = writesTo(writer, DEV_ID)
    assert.equal(fields.website_out_of_date, 'false')
    assert.equal(fields.ai_sync_notes, AI_NOTES, 'the new notes drop the block')
    assert.deepEqual(status, { website_status: 'draft_ready' })
    assert.equal(writesTo(writer, UNIT_A)[0].website_out_of_date, undefined, 'the flag lives on the driver only')
  })

  await check('run: a resumed Generate stores the fingerprint of the first input (no second build); the next scan flags a later edit', async () => {
    const h = harness()
    h.hubspot.add(developmentBundle(developmentRecord({ website_status: 'generate_ai_draft', notes: null }), [unitRecord(UNIT_A, '1N'), unitRecord(UNIT_B, '1S')]))
    await assert.rejects(runOnce(h, RECORD, '2026-12-13T20:01:00Z', { simulateCrashAfter: 'build' }), SimulatedCrashError)
    assert.equal(h.sanity.get(fingerprintId(DEV_DOC)), null, 'not yet: the build crashed before the baseline step')
    h.hubspot.edit(unitOf(h, UNIT_A), (unit) => (unit.native.hs_bedrooms = 3))
    const resumed = await runOnce(h, RECORD, '2026-12-13T20:30:00Z')
    assert.equal(resumed.report.ok, true, resumed.report.errors.join('; '))
    assert.deepEqual(resumed.report.bundles[0].stepsRun, ['baseline', 'hubspot-fields', 'copy-backup', 'hubspot-status'])
    assert.equal(h.build.inputs.length, 1)
    const stored: { pieces: Record<string, { inputs: Record<string, string | null> }> } = JSON.parse(String(storedBaseline(h).fingerprintJson))
    assert.equal(stored.pieces[`unit-copy:${UNIT_A}`].inputs['Bedrooms (#1N)'], '2')

    h.hubspot.work = [{ driver: { objectTypeId: '0-970', id: DEV_ID }, reason: 'changed', status: null, via: 'test' }]
    const scan = await runOnce(h, SCAN, '2026-12-13T21:40:00Z', { sweep: 'off' })
    assert.equal(writesTo(scan.writer, DEV_ID)[0].website_out_of_date, 'true')
  })

  await check('run: a Draft Ready edit sets the flag and puts the block on top of the notes (no AI, no status change)', async () => {
    const h = await draftReadyBuilding()
    h.hubspot.edit(unitOf(h, UNIT_A), (unit) => (unit.native.hs_bedrooms = 3))
    const { report, writer } = await runOnce(h, SCAN, '2026-12-13T21:40:00Z', { sweep: 'off' })
    assert.equal(report.ok, true, report.errors.join('; '))
    assert.deepEqual(writesTo(writer, DEV_ID), [{ website_out_of_date: 'true', ai_sync_notes: `${BEDROOMS_BLOCK}\n\n${AI_NOTES}` }])
    assert.equal(writer.requests.length, 1, 'one batch update, on the driver only')
    assert.equal(allProperties(writer).includes('website_status'), false)
    assert.equal(h.build.inputs.length, 0, 'no AI')
    assert.equal(report.bundles[0].outcome, 'completed')
    assert.deepEqual(lastCheckOf(h), { ...lastCheckOf(h), result: 'out-of-date', changed: 1, full: false })
  })

  await check('run: a repeat scan writes nothing (one recompute after our own write, then none)', async () => {
    const h = await draftReadyBuilding()
    h.hubspot.edit(unitOf(h, UNIT_A), (unit) => (unit.native.hs_bedrooms = 3))
    await runOnce(h, SCAN, '2026-12-13T21:40:00Z', { sweep: 'off' })
    const reads = h.hubspot.loadInputCalls
    const second = await runOnce(h, SCAN, '2026-12-13T21:42:00Z', { sweep: 'off' })
    assert.equal(second.writer.requests.length, 0)
    assert.equal(h.hubspot.loadInputCalls, reads + 1, 'our write bumped hs_lastmodifieddate: one recompute finds nothing new')
    assert.equal(second.report.bundles[0].outcome, 'no-change')
    const third = await runOnce(h, SCAN, '2026-12-13T21:44:00Z', { sweep: 'off' })
    assert.equal(third.writer.requests.length, 0)
    assert.equal(h.hubspot.loadInputCalls, reads + 1, 'nothing changed since the last check: no recompute, no reads')
    assert.match(third.report.bundles[0].outOfDate ?? '', /no record changed since the last check/)
    const forced = await runOnce(h, RECORD, '2026-12-13T21:46:00Z')
    assert.equal(forced.writer.requests.length, 0, 'a full check (one record) recomputes and still writes nothing')
    assert.equal(h.hubspot.loadInputCalls, reads + 2)
  })

  await check('run: reverting the change clears the flag and removes the block, then stays quiet', async () => {
    const h = await draftReadyBuilding()
    h.hubspot.edit(unitOf(h, UNIT_A), (unit) => (unit.native.hs_bedrooms = 3))
    await runOnce(h, SCAN, '2026-12-13T21:40:00Z', { sweep: 'off' })
    h.hubspot.edit(unitOf(h, UNIT_A), (unit) => (unit.native.hs_bedrooms = 2))
    const reverted = await runOnce(h, SCAN, '2026-12-13T21:50:00Z', { sweep: 'off' })
    assert.deepEqual(writesTo(reverted.writer, DEV_ID), [{ website_out_of_date: 'false', ai_sync_notes: AI_NOTES }])
    assert.equal(devOf(h).sync.ai_sync_notes, AI_NOTES)
    assert.equal(lastCheckOf(h).result, 'up-to-date')
    const again = await runOnce(h, SCAN, '2026-12-13T21:52:00Z', { sweep: 'off' })
    assert.equal(again.writer.requests.length, 0)
  })

  await check('run: no stored fingerprint → the current one is adopted without flagging; later edits compare with it', async () => {
    const h = await draftReadyBuilding({ baseline: false })
    h.hubspot.edit(unitOf(h, UNIT_A), (unit) => (unit.native.hs_bedrooms = 3))
    const adopt = await runOnce(h, SCAN, '2026-12-13T21:40:00Z', { sweep: 'off' })
    assert.equal(adopt.report.ok, true, adopt.report.errors.join('; '))
    assert.equal(adopt.writer.requests.length, 0)
    const stored = storedBaseline(h)
    assert.equal(stored.source, 'adopted')
    assert.match(String(stored.adoptedBecause), /no stored fingerprint/)
    assert.equal(stored.flagCarried, false)
    assert.ok(h.logs.some((line) => /baseline adopted, not flagged/.test(line)))
    h.hubspot.edit(unitOf(h, UNIT_A), (unit) => (unit.unit.hoa_monthly = 500))
    const later = await runOnce(h, SCAN, '2026-12-13T21:50:00Z', { sweep: 'off' })
    const [write] = writesTo(later.writer, DEV_ID)
    assert.equal(write.website_out_of_date, 'true')
    assert.match(write.ai_sync_notes ?? '', /\n- Monthly HOA \(#1N\): 450 → 500\nNo AI rewrite is needed: Generate AI Draft only updates the page facts\.\n\n/)
  })

  await check('run: incomparable → adopted without flagging (version change or compare refuses); a carried flag stays until Generate', async () => {
    const versioned = await draftReadyBuilding()
    versioned.sanity.put({ ...storedBaseline(versioned), version: 0 })
    versioned.hubspot.edit(unitOf(versioned, UNIT_A), (unit) => (unit.native.hs_bedrooms = 3))
    const v = await runOnce(versioned, SCAN, '2026-12-13T21:40:00Z', { sweep: 'off' })
    assert.equal(v.writer.requests.length, 0)
    assert.match(String(storedBaseline(versioned).adoptedBecause), /version 0, the current one 2/)

    const h = await draftReadyBuilding({ baseline: true, flag: true, notes: `${BEDROOMS_BLOCK}\n\n${AI_NOTES}` })
    h.fingerprints.setIncomparable(true)
    const refused = await runOnce(h, RECORD, '2026-12-13T21:40:00Z')
    assert.equal(refused.writer.requests.length, 0)
    assert.equal(storedBaseline(h).flagCarried, true)
    assert.match(String(storedBaseline(h).adoptedBecause), /compareFingerprints/)
    h.fingerprints.setIncomparable(false)
    const quiet = await runOnce(h, RECORD, '2026-12-13T21:42:00Z')
    assert.equal(quiet.writer.requests.length, 0, 'no change since the adopted baseline: the carried flag and block stay')
    h.hubspot.edit(unitOf(h, UNIT_B), (unit) => (unit.native.hs_bedrooms = 4))
    const changed = await runOnce(h, RECORD, '2026-12-13T21:44:00Z')
    assert.deepEqual(Object.keys(writesTo(changed.writer, DEV_ID)[0]), ['ai_sync_notes'], 'already flagged: only the block changes')
    assert.match(devOf(h).sync.ai_sync_notes ?? '', /^Website out of date \(checked 2026-12-13 21:44 UTC\):\n- Bedrooms \(#1S\): 2 → 4\n/)
  })

  await check('run: structured fields on a Draft Ready building reach its drafts (no HubSpot write, no revalidate, no flag)', async () => {
    const h = await draftReadyBuilding()
    h.hubspot.edit(unitOf(h, UNIT_A), (unit) => (unit.native.hs_price = 1995000))
    const { report, writer } = await runOnce(h, SCAN, '2026-12-13T21:40:00Z', { sweep: 'off' })
    assert.equal(report.ok, true, report.errors.join('; '))
    assert.deepEqual(h.sanity.patchTransactions.at(-1)?.map((patch) => [patch.id, patch.operations.set]), [[`drafts.listing-hs-${UNIT_A}`, { price: '1995000' }]])
    assert.equal(h.sanity.get(`drafts.listing-hs-${UNIT_A}`)?.price, '1995000')
    assert.equal(writer.requests.length, 0, 'drafts only: nothing for HubSpot, and price never sets the flag')
    assert.equal(h.revalidations, 0)
  })

  await check('run: re-drafting a live building keeps live docs and drafts current, and takes an Off-Market unit off the site', async () => {
    const h = await draftReadyBuilding()
    for (const id of [DEV_DOC, `listing-hs-${UNIT_A}`, `listing-hs-${UNIT_B}`]) {
      h.sanity.put(sanityDoc(id, { unitNumber: id.endsWith(UNIT_B) ? '1S' : id.endsWith(UNIT_A) ? '1N' : null }))
    }
    h.hubspot.edit(unitOf(h, UNIT_A), (unit) => (unit.native.hs_price = 1995000))
    h.hubspot.edit(unitOf(h, UNIT_B), (unit) => (unit.unit.listing_status = 'off_market'))
    const { report, writer } = await runOnce(h, SCAN, '2026-12-13T21:40:00Z', { sweep: 'off' })
    assert.equal(report.ok, true, report.errors.join('; '))
    assert.deepEqual(
      h.sanity.patchTransactions.at(-1)?.map((patch) => [patch.id, patch.operations.set]),
      [
        [`listing-hs-${UNIT_A}`, { price: '1995000' }],
        [`drafts.listing-hs-${UNIT_A}`, { price: '1995000' }],
        [DEV_DOC, { unitsAvailable: 1 }],
        [`drafts.${DEV_DOC}`, { unitsAvailable: 1 }],
      ]
    )
    assert.deepEqual(h.sanity.actionTransactions.at(-1)?.map((action) => action.actionType), ['sanity.action.document.unpublish'])
    assert.equal(h.revalidations, 1)
    assert.deepEqual(Object.keys(writesTo(writer, DEV_ID)[0]), ['last_synced_at'])
    assert.deepEqual(Object.keys(writesTo(writer, UNIT_A)[0]), ['last_synced_at'])
    const [removed] = writesTo(writer, UNIT_B)
    assert.equal(removed.website_status, 'draft_ready')
    assert.equal(removed.live_website_url, '')
    assert.match(removed.ai_sync_notes ?? '', /^Taken off the website /)
    assert.equal(devOf(h).sync.website_status, 'draft_ready', 'the driver keeps Draft Ready')
    assert.equal(devOf(h).sync.website_out_of_date, false, 'structured changes never set the flag')
  })

  await check('run: hourly sweep checks every Draft Ready / Published driver in batches, then waits an hour', async () => {
    const h = await draftReadyBuilding()
    h.hubspot.work = []
    const second = developmentBundle(developmentRecord({ id: '910000002', notes: null }), [unitRecord('910000021', '2A')])
    h.hubspot.add(second)
    h.hubspot.checkDrivers = [
      { objectTypeId: '0-970', id: DEV_ID },
      { objectTypeId: '0-970', id: '910000002' },
    ]
    const first = await runOnce(h, SCAN, '2026-12-13T20:00:00Z', { sweepBatch: 1 })
    assert.equal(first.report.ok, true, first.report.errors.join('; '))
    assert.deepEqual(first.report.sweep, { plan: 'start', startedAt: '2026-12-13T20:00:00.000Z', pendingBefore: 2, checked: 1, pendingAfter: 1, nextAt: null })
    assert.deepEqual(first.report.bundles.map((bundle) => bundle.driver), [`0-970/${DEV_ID}`])
    assert.equal(lastCheckOf(h).full, true, 'a sweep check is a full check')
    const next = await runOnce(h, SCAN, '2026-12-13T20:02:00Z', { sweepBatch: 1 })
    assert.equal(next.report.sweep?.plan, 'continue')
    assert.deepEqual(next.report.bundles.map((bundle) => bundle.driver), ['0-970/910000002'])
    assert.equal(storedBaseline(h, 'development-hs-910000002').source, 'adopted')
    assert.equal(next.report.sweep?.pendingAfter, 0)
    const quiet = await runOnce(h, SCAN, '2026-12-13T20:30:00Z', { sweepBatch: 1 })
    assert.deepEqual(quiet.report.sweep, { plan: 'not-due', startedAt: null, pendingBefore: 0, checked: 0, pendingAfter: 0, nextAt: '2026-12-13T21:00:00.000Z' })
    assert.deepEqual(quiet.report.bundles, [])
    assert.equal(h.hubspot.listCheckDriversCalls, 1)
    const hourly = await runOnce(h, SCAN, '2026-12-13T21:00:00Z')
    assert.equal(hourly.report.sweep?.plan, 'start')
    assert.equal(hourly.report.sweep?.checked, 2, 'default batch (5) takes both')
    assert.equal(h.hubspot.listCheckDriversCalls, 2)
    assert.equal(hourly.writer.requests.length, 0, 'nothing changed: the sweep writes nothing')
  })

  await check('run: a failed check fails the run but writes no Sync Error and keeps Website Status', async () => {
    const h = await draftReadyBuilding()
    h.hubspot.edit(unitOf(h, UNIT_A), (unit) => (unit.native.hs_bedrooms = 3))
    const broken = harnessWith(h, () => {
      throw new Error('fingerprint exploded')
    })
    const { report, writer } = await runOnce(broken, SCAN, '2026-12-13T21:40:00Z', { sweep: 'off' })
    assert.equal(report.ok, false)
    assert.equal(report.bundles[0].outcome, 'failed')
    assert.match(report.errors.join('\n'), /out-of-date check .*fingerprint exploded/)
    assert.equal(writer.requests.length, 0)
    assert.equal(devOf(h).sync.website_status, 'draft_ready')
    assert.equal(lastCheckOf(h).result, 'failed')
  })
}

// ---------------------------------------------------------------------------------------------
// Website Copy: the HubSpot → Sanity mirror, adoption, and Generate's fill-only writes
// ---------------------------------------------------------------------------------------------

const HEADLINE = 'Three quiet homes on a leafy Lincoln Park street'
const DEV_PAGE = '/inventory/1658-n-burling-test'
const UNIT_PAGES = [`${DEV_PAGE}/unit-11`, `${DEV_PAGE}/unit-12`]

/** A building at `status` with drafts (and live docs when `live`), a baseline, and the driver queued for a scan. */
async function copyBuilding(status: 'published' | 'draft_ready', options: { live: boolean; liveFields?: Record<string, unknown> }): Promise<Harness> {
  const h = await draftReadyBuilding()
  h.hubspot.edit(devOf(h), (dev) => (dev.sync.website_status = status))
  if (options.live) {
    h.sanity.put(sanityDoc(DEV_DOC, options.liveFields ?? {}))
    h.sanity.put(sanityDoc(`listing-hs-${UNIT_A}`, { unitNumber: '1N' }))
    h.sanity.put(sanityDoc(`listing-hs-${UNIT_B}`, { unitNumber: '1S' }))
  }
  return h
}

function ledgerOf(h: Harness): { entries: Record<string, { hash: string; source: string }>; history: Record<string, { value: string; source: string }[]> } {
  const doc = h.sanity.get(`pipelineCopy.${DEV_DOC}`)
  if (!doc) return { entries: {}, history: {} }
  return { entries: JSON.parse(String(doc.entriesJson)), history: JSON.parse(String(doc.historyJson)) }
}

function copyPatches(h: Harness): [string, unknown][] {
  return h.sanity.patchTransactions.flat().map((patch) => [patch.id, patch.operations.set])
}

function headlineOutcome(text: string, source: CopyOutcome['source']): CopyOutcome {
  return { key: 'headline', property: 'web_headline', label: 'Website Headline', source, text, hash: copyHash(text) }
}

async function copyChecks(): Promise<void> {
  await check('copy (pure): the incremental mirror writes HubSpot copy only into EMPTY, untracked fields (adoption)', () => {
    const pair = (fields: Partial<SyncDoc>): DocPair => ({ published: doc(DEV, fields), draft: doc(`drafts.${DEV}`, fields) })
    const base = { driverStatus: 'published' as const, now: '2026-12-16T10:00:00.000Z', runId: 'run-1', adoptionWritesSent: true }
    const copyDoc = (bag: DevelopmentRecord['copy'], fields: Partial<SyncDoc>) => ({
      hubspotId: DEV_ID, objectTypeId: '0-970' as const, record: 'development' as const, label: '1658 N. Burling (TEST)', documentId: DEV, pair: pair(fields), bag,
    })
    const filled = { ...emptyDevelopmentCopy(), web_headline: HEADLINE, web_seo_title: 'Burling homes' }
    const differs = planCopySync({ ...base, ledger: emptyCopyLedger(), docs: [copyDoc(filled, { headline: 'Old words', seoTitle: 'Old title' })] })
    assert.deepEqual(differs.adoptions, [], 'filled HubSpot fields are never written by the mirror')
    assert.deepEqual(differs.patches.map((patch) => patch.id), [DEV, `drafts.${DEV}`])
    const adopt = planCopySync({ ...base, ledger: emptyCopyLedger(), docs: [copyDoc(emptyDevelopmentCopy(), { headline: 'Website words already live', seoTitle: 'Live title' })] })
    assert.deepEqual(adopt.adoptions, [{ objectTypeId: '0-970', id: DEV_ID, properties: { web_headline: 'Website words already live', web_seo_title: 'Live title' } }])
    assert.deepEqual(adopt.patches, [], 'adoption never patches Sanity')
    assert.equal(adopt.ledger.entries[`${DEV}:headline`].source, 'adopted')
    const tracked = planCopySync({ ...base, ledger: adopt.ledger, docs: [copyDoc(emptyDevelopmentCopy(), { headline: 'Website words already live', seoTitle: 'Live title' })] })
    assert.deepEqual(tracked.adoptions, [], 'a tracked field cleared in HubSpot is not adopted again (and never clears the website)')
    assert.deepEqual(tracked.patches, [])
    const printOnly = planCopySync({ ...base, adoptionWritesSent: false, ledger: emptyCopyLedger(), docs: [copyDoc(emptyDevelopmentCopy(), { headline: 'Website words already live' })] })
    assert.equal(printOnly.adoptions.length, 1)
    assert.equal(printOnly.ledgerChanged, false, 'print mode: the adoption is not recorded as tracked')
    for (const plan of [differs, adopt, tracked, printOnly]) {
      for (const update of plan.adoptions) {
        for (const property of Object.keys(update.properties)) {
          assert.ok(isCopyProperty(property), `${property} is a Website Copy property`)
          assert.equal(emptyDevelopmentCopy()[property as keyof DevelopmentRecord['copy']], null)
        }
      }
    }
  })

  await check('copy run: a Published copy edit goes live (live doc + draft) and revalidates only the building and unit pages', async () => {
    const h = await copyBuilding('published', { live: true })
    h.hubspot.edit(devOf(h), (dev) => (dev.copy.web_headline = `  ${HEADLINE}  `))
    const before = h.sanity.patchTransactions.length
    const { report, writer } = await runOnce(h, SCAN, '2026-12-16T10:00:00Z', { sweep: 'off' })
    assert.equal(report.ok, true, report.errors.join('; '))
    assert.deepEqual(h.sanity.patchTransactions.slice(before).flat().map((patch) => [patch.id, patch.operations.set]), [
      [DEV_DOC, { headline: HEADLINE }],
      [`drafts.${DEV_DOC}`, { headline: HEADLINE }],
    ])
    assert.equal(h.sanity.get(DEV_DOC)?.headline, HEADLINE)
    assert.deepEqual(h.revalidatedPaths.sort(), [DEV_PAGE, ...UNIT_PAGES].sort())
    assert.equal(h.revalidations, 0, 'a copy change never revalidates the whole site')
    assert.deepEqual(Object.keys(writesTo(writer, DEV_ID)[0]), ['last_synced_at'], 'no HubSpot copy write')
    assert.equal(ledgerOf(h).entries[`${DEV_DOC}:headline`].source, 'hubspot')

    const again = await runOnce(h, SCAN, '2026-12-16T10:02:00Z', { sweep: 'off' })
    assert.equal(again.writer.requests.length, 0, 'no change: nothing written')
    assert.equal(h.sanity.patchTransactions.length, before + 1, 'no change: no patch')
    assert.equal(again.report.bundles[0].outcome, 'no-change')
  })

  await check('copy run: on Draft Ready, copy edits reach the drafts only', async () => {
    const h = await copyBuilding('draft_ready', { live: true, liveFields: { headline: 'Live words' } })
    h.hubspot.edit(unitOf(h, UNIT_A), (unit) => (unit.copy.web_description = 'Corner unit with two exposures.\n\nNew oak floors.'))
    h.hubspot.edit(devOf(h), (dev) => (dev.copy.web_headline = HEADLINE))
    const { report } = await runOnce(h, SCAN, '2026-12-16T10:00:00Z', { sweep: 'off' })
    assert.equal(report.ok, true, report.errors.join('; '))
    const ids = copyPatches(h).map(([id]) => id)
    assert.ok(ids.includes(`drafts.${DEV_DOC}`) && ids.includes(`drafts.listing-hs-${UNIT_A}`))
    assert.equal(ids.some((id) => !id.startsWith('drafts.')), false, 'no live doc is patched')
    assert.equal(h.sanity.get(DEV_DOC)?.headline, 'Live words')
    assert.equal(h.sanity.get(`drafts.listing-hs-${UNIT_A}`)?.description, 'Corner unit with two exposures.\n\nNew oak floors.')
    assert.deepEqual(h.revalidatedPaths, [])
  })

  await check('copy run: clearing a tracked HubSpot field never clears live text, and is not adopted again', async () => {
    const h = await copyBuilding('published', { live: true })
    h.hubspot.edit(devOf(h), (dev) => (dev.copy.web_headline = HEADLINE))
    await runOnce(h, SCAN, '2026-12-16T10:00:00Z', { sweep: 'off' })
    h.hubspot.edit(devOf(h), (dev) => (dev.copy.web_headline = null))
    const patches = h.sanity.patchTransactions.length
    const { writer } = await runOnce(h, SCAN, '2026-12-16T10:05:00Z', { sweep: 'off' })
    assert.equal(h.sanity.patchTransactions.length, patches)
    assert.equal(h.sanity.get(DEV_DOC)?.headline, HEADLINE)
    assert.equal(allProperties(writer).includes('web_headline'), false)
  })

  await check('copy run: invalid copy leaves the live text, adds the "Copy not applied" block and the flag; fixing it clears both', async () => {
    const h = await copyBuilding('published', { live: true, liveFields: { seo: { _type: 'seo', title: 'Live title' } } })
    h.hubspot.edit(devOf(h), (dev) => (dev.copy.web_seo_title = 'x'.repeat(71)))
    const bad = await runOnce(h, SCAN, '2026-12-16T10:00:00Z', { sweep: 'off' })
    assert.equal(bad.report.ok, true, bad.report.errors.join('; '))
    assert.equal(devOf(h).sync.website_status, 'published', 'status stays Published')
    assert.equal(devOf(h).sync.website_out_of_date, true)
    assert.match(devOf(h).sync.ai_sync_notes ?? '', /^Copy not applied \(checked 2026-12-16 10:00 UTC\).*\n- 1658 N\. Burling \(TEST\): Website SEO Title/)
    assert.match(devOf(h).sync.ai_sync_notes ?? '', /AI draft 2026-12-13/, 'the earlier notes stay below the block')
    assert.deepEqual((h.sanity.get(DEV_DOC)?.seo as { title: string }).title, 'Live title')
    assert.equal(copyPatches(h).some(([id]) => id === DEV_DOC), false)

    h.hubspot.edit(devOf(h), (dev) => (dev.copy.web_seo_title = 'Burling homes'))
    const fixed = await runOnce(h, SCAN, '2026-12-16T10:10:00Z', { sweep: 'off' })
    assert.equal(fixed.report.ok, true, fixed.report.errors.join('; '))
    assert.deepEqual((h.sanity.get(DEV_DOC)?.seo as { title: string }).title, 'Burling homes')
    assert.equal(devOf(h).sync.website_out_of_date, false)
    assert.equal(devOf(h).sync.ai_sync_notes, AI_NOTES)
  })

  await check('copy run: adoption writes website text into empty HubSpot fields once (write mode records it; print mode does not)', async () => {
    const printed = await copyBuilding('published', { live: true, liveFields: { headline: 'Website words already live' } })
    const print = await runOnce(printed, SCAN, '2026-12-16T10:00:00Z', { sweep: 'off' })
    assert.equal(writesTo(print.writer, DEV_ID)[0].web_headline, 'Website words already live')
    assert.equal(ledgerOf(printed).entries[`${DEV_DOC}:headline`], undefined, 'print mode: not tracked')

    const h = await copyBuilding('published', { live: true, liveFields: { headline: 'Website words already live' } })
    const first = await runOnce(h, SCAN, '2026-12-16T10:00:00Z', { sweep: 'off', writerMode: 'write' })
    assert.equal(first.report.ok, true, first.report.errors.join('; '))
    assert.deepEqual(writesTo(first.writer, DEV_ID), [{ web_headline: 'Website words already live' }])
    assert.equal(ledgerOf(h).entries[`${DEV_DOC}:headline`].source, 'adopted')
    assert.equal(devOf(h).copy.web_headline, 'Website words already live')
    const second = await runOnce(h, SCAN, '2026-12-16T10:02:00Z', { sweep: 'off', writerMode: 'write' })
    assert.equal(allProperties(second.writer).includes('web_headline'), false, 'adopted once')

    const filled = await copyBuilding('published', { live: true, liveFields: { headline: 'Website words already live' } })
    filled.hubspot.edit(devOf(filled), (dev) => (dev.copy.web_headline = HEADLINE))
    const mirror = await runOnce(filled, SCAN, '2026-12-16T10:00:00Z', { sweep: 'off', writerMode: 'write' })
    assert.equal(allProperties(mirror.writer).includes('web_headline'), false, 'HubSpot has text: no adoption, HubSpot wins')
    assert.equal(filled.sanity.get(DEV_DOC)?.headline, HEADLINE)
  })

  await check('copy Generate: AI text is written only into a field still empty; a field typed mid-run is kept with a note', async () => {
    const h = harness()
    h.hubspot.add(developmentBundle(developmentRecord({ website_status: 'generate_ai_draft', notes: null }), [unitRecord(UNIT_A, '1N'), unitRecord(UNIT_B, '1S')]))
    h.build.copy.set(DEV_ID, [headlineOutcome(HEADLINE, 'ai')])
    const { report, writer } = await runOnce(h, RECORD, '2026-12-16T10:00:00Z', { writerMode: 'write' })
    assert.equal(report.ok, true, report.errors.join('; '))
    assert.equal(h.hubspot.readCopyCalls, 1, 'Generate re-reads the copy before writing fills')
    assert.equal(writesTo(writer, DEV_ID)[0].web_headline, HEADLINE)
    assert.equal(ledgerOf(h).entries[`${DEV_DOC}:headline`].source, 'ai')

    const typed = harness()
    typed.hubspot.add(developmentBundle(developmentRecord({ website_status: 'generate_ai_draft', notes: null }), [unitRecord(UNIT_A, '1N'), unitRecord(UNIT_B, '1S')]))
    typed.build.copy.set(DEV_ID, [headlineOutcome(HEADLINE, 'ai')])
    typed.hubspot.beforeReadCopy = () => typed.hubspot.edit(devOf(typed), (dev) => (dev.copy.web_headline = 'The agent typed this'))
    const run = await runOnce(typed, RECORD, '2026-12-16T10:00:00Z', { writerMode: 'write' })
    assert.equal(run.report.ok, true, run.report.errors.join('; '))
    assert.equal(allProperties(run.writer).includes('web_headline'), false, 'the agent text is never overwritten')
    assert.equal(devOf(typed).copy.web_headline, 'The agent typed this')
    assert.match(writesTo(run.writer, DEV_ID)[0].ai_sync_notes ?? '', /Kept your edit of Website Headline/)
    assert.equal(ledgerOf(typed).entries[`${DEV_DOC}:headline`], undefined, 'the unwritten AI text is not tracked')
  })

  await check('copy Generate: HubSpot text already present is recorded as hubspot; print mode tracks no AI text', async () => {
    const h = harness()
    h.hubspot.add(developmentBundle(developmentRecord({ website_status: 'generate_ai_draft', notes: null, copy: { web_headline: HEADLINE } }), [unitRecord(UNIT_A, '1N'), unitRecord(UNIT_B, '1S')]))
    h.build.copy.set(DEV_ID, [headlineOutcome(HEADLINE, 'hubspot'), { key: 'seoTitle', property: 'web_seo_title', label: 'Website SEO Title', source: 'ai', text: 'Burling homes', hash: copyHash('Burling homes') }])
    const { writer } = await runOnce(h, RECORD, '2026-12-16T10:00:00Z')
    assert.equal(writesTo(writer, DEV_ID)[0].web_headline, undefined, 'filled HubSpot copy is never rewritten')
    assert.equal(writesTo(writer, DEV_ID)[0].web_seo_title, 'Burling homes', 'printed')
    assert.equal(ledgerOf(h).entries[`${DEV_DOC}:headline`].source, 'hubspot')
    assert.equal(ledgerOf(h).entries[`${DEV_DOC}:seoTitle`], undefined, 'print mode: AI text is not tracked')
  })
}

/** The same harness with a fingerprint function that throws. */
function harnessWith(h: Harness, fingerprintBundle: () => never): Harness {
  return { ...h, fingerprints: { ...h.fingerprints, fingerprintBundle } }
}

main().catch((error: unknown) => {
  console.error(error)
  process.exit(1)
})
