/**
 * Pure checks for lib/listing-sync (no HubSpot, Sanity or model calls; the Slack check uses a local HTTP server):
 *   npx tsx scripts/pipeline/check-sync.ts
 */

import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { pickDevelopmentCompany } from '../../lib/hubspot/companies'
import type { ListingRecord } from '../../lib/hubspot/records'
import { bearerMatches } from '../../lib/listing-sync/auth'
import { resolveSyncTarget } from '../../lib/listing-sync/config'
import { buildBatchRequests, checkBatchResponse, createHubSpotWriter, parseRecordAllowlist } from '../../lib/listing-sync/hubspot-writer'
import {
  generateFieldUpdates,
  parseSiteUrl,
  publishFieldUpdates,
  renderSyncErrorNotes,
  SYNC_ERROR_HEADING,
} from '../../lib/listing-sync/payloads'
import {
  diffListingFields,
  idempotencyKey,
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
import { sendSlackMessageStrict } from '../../lib/slack'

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
      sanity_id: null, website_preview_url: null, live_website_url: null, photo_gallery_url: null, revision_notes: null, ai_sync_notes: null, last_synced_at: null,
    },
    unit: {
      listing_type: 'development_unit', unit_number: '1N', mls_number: overrides.mls ?? null, hoa_monthly: null, annual_taxes: null, parking: null,
      outdoor_space: null, listing_status: overrides.listing_status === undefined ? 'active' : overrides.listing_status, exposure: null, unit_floor: null,
      floor_plan: null, brochure: null,
    },
  }
}

async function main(): Promise<void> {
  // -------------------------------------------------------------------------------------------
  await check('transitions: website_status → transition; priority; status flip is the last step', () => {
    assert.equal(transitionFor('generate_ai_draft'), 'generate')
    assert.equal(transitionFor('publish_to_website'), 'publish')
    assert.equal(transitionFor('unpublish'), 'unpublish')
    assert.equal(transitionFor('published'), 'incremental')
    for (const idle of ['internal_only', 'draft_ready', 'sync_error', null] as const) assert.equal(transitionFor(idle), null)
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
    assert.deepEqual(fresh, { resumed: false, alreadyComplete: false, done: [], todo: ['build', 'hubspot-fields', 'slack', 'hubspot-status'] })
    const state: PipelineState = {
      key, transition: 'generate', runId: 'run-1', startedAt: '2026-12-13T20:00:01Z', completedAt: null, failed: null,
      steps: { build: { doneAt: '2026-12-13T20:01:00Z', output: '{}' }, 'hubspot-fields': { doneAt: '2026-12-13T20:01:01Z', output: '{}' } },
    }
    const resumed = planSteps(state, key, 'generate')
    assert.deepEqual(resumed.todo, ['slack', 'hubspot-status'])
    assert.equal(resumed.resumed, true)
    assert.equal(planSteps(state, idempotencyKey(DEV, 'generate', '2026-12-13T21:00:00Z'), 'generate').todo.length, 4, 'an older key is ignored')
    const complete = planSteps({ ...state, completedAt: 'x', steps: { ...state.steps, slack: { doneAt: 'x', output: '{}' }, 'hubspot-status': { doneAt: 'x', output: '{}' } } }, key, 'generate')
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

  await check('incremental: no change → empty plan (ends the hs_lastmodifieddate loop); price → published + draft patches only', () => {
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
    ])
    assert.deepEqual(priced.changedRecords, ['910000001', '910000011'])
    assert.equal(priced.unpublish.length, 0)

    const offMarket = planIncremental({
      development: { hubspotId: '910000001', documentId: DEV, pair: { draft: null, published: devLive }, unitsAvailable: 2 },
      listings: [{ hubspotId: '910000013', label: 'Unit 2N', documentId: 'listing-hs-910000013', pair: { draft: null, published: doc('listing-hs-910000013') }, target: { kind: 'remove', reason: 'Off-Market', internalOnly: false } }],
    })
    assert.deepEqual(offMarket.unpublish.map((a) => a.actionType), ['sanity.action.document.unpublish'])
    assert.deepEqual(offMarket.patches.map((p) => [p.id, p.operations.set]), [[DEV, { unitsAvailable: 2 }]])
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
    const [update] = generateFieldUpdates('http://localhost:3000', [{ hubspotId: '910000001', objectTypeId: '0-970', documentId: DEV }], { '910000001': 'notes' }, new Date('2026-12-13T20:00:00Z'))
    assert.deepEqual(update.properties, {
      sanity_id: DEV,
      website_preview_url: `http://localhost:3000/client/preview/${DEV}`,
      ai_sync_notes: 'notes',
      last_synced_at: '2026-12-13T20:00:00.000Z',
    })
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
    assert.throws(() => resolveSyncTarget({ LISTING_SYNC_DATASET: 'staging', LISTING_SYNC_HUBSPOT: 'write', LISTING_SYNC_SLACK: 'print' }), /approved record ids/)
    assert.deepEqual(resolveSyncTarget({ LISTING_SYNC_DATASET: 'staging', LISTING_SYNC_HUBSPOT: 'print', LISTING_SYNC_SLACK: 'print' }), {
      environment: 'explicit-local',
      dataset: 'staging',
      hubspot: { mode: 'print', allow: null },
      slack: 'print',
    })
    assert.throws(() => resolveSyncTarget({ VERCEL_ENV: 'production', NEXT_PUBLIC_SANITY_DATASET: 'production' }), /LISTING_SYNC_HUBSPOT_ALLOW_RECORDS/)
    const prod = resolveSyncTarget({ VERCEL_ENV: 'production', NEXT_PUBLIC_SANITY_DATASET: 'production', LISTING_SYNC_HUBSPOT_ALLOW_RECORDS: 'all' })
    assert.equal(prod.hubspot.mode, 'write')
    assert.equal(prod.slack, 'send')
  })

  await check('companies: Primary wins, else the only one; several without a Primary throws', () => {
    assert.equal(pickDevelopmentCompany('1', []), null)
    assert.deepEqual(pickDevelopmentCompany('1', [{ companyId: '57601024908', typeIds: [1236, 1299] }, { companyId: '2', typeIds: [1236] }]), { companyId: '57601024908', primary: true })
    assert.deepEqual(pickDevelopmentCompany('1', [{ companyId: '3', typeIds: [1236] }]), { companyId: '3', primary: false })
    assert.throws(() => pickDevelopmentCompany('1', [{ companyId: '2', typeIds: [1236] }, { companyId: '3', typeIds: [1236] }]), /none is marked Primary/)
  })

  await check('Slack strict send: throws without SLACK_WEBHOOK_URL or on a non-2xx answer', async () => {
    let status = 500
    const server = createServer((request, response) => {
      request.resume()
      response.writeHead(status, { 'Content-Type': 'text/plain' })
      response.end(status === 200 ? 'ok' : 'invalid_payload')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo
    const previous = process.env.SLACK_WEBHOOK_URL
    try {
      delete process.env.SLACK_WEBHOOK_URL
      await assert.rejects(sendSlackMessageStrict({ text: 'x' }), /SLACK_WEBHOOK_URL is not set/)
      process.env.SLACK_WEBHOOK_URL = `http://127.0.0.1:${port}/hook`
      await assert.rejects(sendSlackMessageStrict({ text: 'x' }), /answered 500: invalid_payload/)
      status = 200
      await sendSlackMessageStrict({ text: 'x' })
    } finally {
      if (previous === undefined) delete process.env.SLACK_WEBHOOK_URL
      else process.env.SLACK_WEBHOOK_URL = previous
      server.close()
    }
  })

  console.log(`\n${passed} checks passed`)
}

main().catch((error: unknown) => {
  console.error(error)
  process.exit(1)
})
