/**
 * The listing sync run: finds work (or takes one record), locks each driver record, runs its transition's
 * unfinished steps, records progress in `pipelineState.<id>`, and turns any failure into a Sync Error on the
 * driver (HubSpot notes + status, Slack alert) before carrying on. The run's `ok` is false when any record
 * failed; routes answer non-2xx then.
 */

import type { SanityClient } from '@sanity/client'
import { resolveDocumentId } from '../ai/draft-writer'
import { PipelineInputError } from '../ai/inputs'
import { buildDrafts, type BuildInput, type BuildOptions, type BuildResult } from '../ai/property-builder'
import { createPipelineClient } from '../ai/sanity-client'
import { computeDevelopmentUnitCounts, type DevelopmentBundle, type ListingBundle } from '../hubspot/bundle'
import { DEVELOPMENT_OBJECT, LISTING_OBJECT } from '../hubspot/object-types'
import type { DevelopmentRecord, ListingRecord, WebsiteStatusChange } from '../hubspot/records'
import type { HubSpotWriter } from './hubspot-writer'
import {
  draftReadyMessage,
  publishedMessage,
  runFailedMessage,
  syncErrorMessage,
  unitsRemovedMessage,
  unpublishedMessage,
  type SlackSink,
} from './notify'
import {
  generateFieldUpdates,
  hubspotRecordUrl,
  liveUrl,
  objectTypeIdForRole,
  previewUrl,
  publishFieldUpdates,
  removedStatusUpdates,
  renderRemovedNote,
  renderSyncErrorNotes,
  statusUpdates,
  syncErrorUpdate,
  unpublishFieldUpdates,
  type RecordUpdate,
  type RemovedRecord,
  type SyncObjectTypeId,
} from './payloads'
import type { Revalidator } from './revalidate'
import {
  assertPairsUnchanged,
  assertStrongParentRefs,
  commitActions,
  commitPatches,
  fetchPairs,
  fetchSlugCandidates,
  fetchUnitIdsOfDevelopment,
  pairOf,
} from './sanity'
import { driverDocId, driverKey, type DriverRef, type HubSpotSource } from './source'
import { acquireLock, readScanWatermark, readState, releaseLock, writeScanWatermark, writeState } from './state'
import {
  idempotencyKey,
  isEmptyIncrementalPlan,
  listingTarget,
  planDevelopmentPublish,
  planDevelopmentUnpublish,
  planIncremental,
  planStandalonePublish,
  planStandaloneUnpublish,
  planSteps,
  slugConflictProblem,
  slugConflicts,
  TRANSITION_PRIORITY,
  TRANSITION_STEPS,
  transitionFor,
  type KeyedTransition,
  type PipelineState,
  type PublishPlan,
  type StepName,
  type Transition,
} from './transitions'

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

/** Publish/incremental preconditions that the agent must fix in HubSpot (listed in ai_sync_notes). */
export class SyncCheckError extends Error {
  readonly problems: string[]
  constructor(summary: string, problems: string[]) {
    super(`${summary}:\n- ${problems.join('\n- ')}`)
    this.name = 'SyncCheckError'
    this.problems = problems
  }
}

/** The agent changed website_status while the run worked: leave the record alone (the new status wins). */
export class SupersededError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SupersededError'
  }
}

/** Test hook: behaves like the process dying after a step (no Sync Error, lock left in place). */
export class SimulatedCrashError extends Error {
  constructor(readonly step: StepName) {
    super(`Simulated crash after step "${step}"`)
    this.name = 'SimulatedCrashError'
  }
}

// ---------------------------------------------------------------------------------------------
// Options, dependencies, report
// ---------------------------------------------------------------------------------------------

export type RunTarget = { kind: 'scan' } | { kind: 'record'; objectType: string; recordId: string }

export type RunOptions = {
  target: RunTarget
  dataset: string
  dryRun: boolean
  /** Base URL for preview/live links (`parseSiteUrl(process.env.PIPELINE_SITE_URL)`). */
  siteUrl: string
  /** The function's maxDuration; no new bundle starts after `budgetFraction` of it. */
  maxDurationMs: number
  budgetFraction?: number
  /** AI draft bundles per run (free Gateway tier: 5 model requests/min). Default 1. */
  aiBundlesPerRun?: number
  /** A lock older than this is stale. Default maxDurationMs + 60 s. */
  lockStaleAfterMs?: number
  runId?: string
  now?: () => Date
  simulateCrashAfter?: StepName
}

export type BuildFn = (input: BuildInput, options: BuildOptions) => Promise<BuildResult>

export type RunDeps = {
  source: HubSpotSource
  writer: HubSpotWriter
  slack: SlackSink
  revalidator: Revalidator | null
  log: (line: string) => void
  client?: SanityClient
  build?: BuildFn
}

export type BundleOutcome = 'completed' | 'already-complete' | 'no-change' | 'skipped' | 'locked' | 'deferred' | 'failed' | 'superseded'

export type BundleReport = {
  driver: string
  name: string | null
  transition: Transition | null
  outcome: BundleOutcome
  detail: string
  stepsRun: string[]
  stepsSkipped: string[]
}

export type RunReport = {
  runId: string
  dataset: string
  dryRun: boolean
  startedAt: string
  finishedAt: string
  ok: boolean
  bundles: BundleReport[]
  ignored: string[]
  stoppedEarly: boolean
  watermark: { previous: string | null; next: string | null }
  errors: string[]
  hubspotRequests: number
  slackMessages: number
}

export function newRunId(now: Date): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
  return `run-${stamp}-${Math.random().toString(16).slice(2, 8)}`
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// ---------------------------------------------------------------------------------------------
// Step outputs (stored as JSON in pipelineState; parsed back on a resumed run)
// ---------------------------------------------------------------------------------------------

type Role = 'development' | 'unit' | 'standalone'

type BuildSummary = {
  transactionId: string
  drafted: { hubspotId: string; objectTypeId: SyncObjectTypeId; documentId: string; role: Role; label: string }[]
  notesByRecord: Record<string, string>
  skipped: string[]
  warnings: number
  aiCalls: number
}

type PublishSummary = {
  transactionId: string | null
  live: { hubspotId: string; objectTypeId: SyncObjectTypeId; documentId: string; role: Role; path: string }[]
  removed: { hubspotId: string | null; objectTypeId: SyncObjectTypeId; documentId: string; reason: string; internalOnly: boolean; label: string }[]
}

type UnpublishSummary = {
  transactionId: string | null
  removed: { hubspotId: string | null; objectTypeId: SyncObjectTypeId; documentId: string; role: Role }[]
}

type JsonObject = Record<string, unknown>

function obj(value: unknown, context: string): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${context} is not an object`)
  return value as JsonObject
}
function arr(value: unknown, context: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${context} is not an array`)
  return value
}
function str(o: JsonObject, key: string, context: string): string {
  const value = o[key]
  if (typeof value !== 'string') throw new Error(`${context}.${key} is not a string`)
  return value
}
function strOrNull(o: JsonObject, key: string, context: string): string | null {
  const value = o[key]
  if (value === null) return null
  if (typeof value !== 'string') throw new Error(`${context}.${key} is not a string or null`)
  return value
}
function num(o: JsonObject, key: string, context: string): number {
  const value = o[key]
  if (typeof value !== 'number') throw new Error(`${context}.${key} is not a number`)
  return value
}
function bool(o: JsonObject, key: string, context: string): boolean {
  const value = o[key]
  if (typeof value !== 'boolean') throw new Error(`${context}.${key} is not a boolean`)
  return value
}
function objectTypeId(o: JsonObject, key: string, context: string): SyncObjectTypeId {
  const value = str(o, key, context)
  if (value !== DEVELOPMENT_OBJECT.objectTypeId && value !== LISTING_OBJECT.objectTypeId) throw new Error(`${context}.${key} "${value}" is not 0-970 or 0-420`)
  return value
}
function role(o: JsonObject, key: string, context: string): Role {
  const value = str(o, key, context)
  if (value !== 'development' && value !== 'unit' && value !== 'standalone') throw new Error(`${context}.${key} "${value}" is not a role`)
  return value
}

function parseBuildSummary(json: string): BuildSummary {
  const o = obj(JSON.parse(json), 'build output')
  const notes = obj(o.notesByRecord, 'build output.notesByRecord')
  const notesByRecord: Record<string, string> = {}
  for (const [id, value] of Object.entries(notes)) {
    if (typeof value !== 'string') throw new Error(`build output.notesByRecord.${id} is not a string`)
    notesByRecord[id] = value
  }
  return {
    transactionId: str(o, 'transactionId', 'build output'),
    drafted: arr(o.drafted, 'build output.drafted').map((raw, index) => {
      const c = `build output.drafted[${index}]`
      const d = obj(raw, c)
      return { hubspotId: str(d, 'hubspotId', c), objectTypeId: objectTypeId(d, 'objectTypeId', c), documentId: str(d, 'documentId', c), role: role(d, 'role', c), label: str(d, 'label', c) }
    }),
    notesByRecord,
    skipped: arr(o.skipped, 'build output.skipped').map((value, index) => {
      if (typeof value !== 'string') throw new Error(`build output.skipped[${index}] is not a string`)
      return value
    }),
    warnings: num(o, 'warnings', 'build output'),
    aiCalls: num(o, 'aiCalls', 'build output'),
  }
}

function parsePublishSummary(json: string): PublishSummary {
  const o = obj(JSON.parse(json), 'publish output')
  return {
    transactionId: strOrNull(o, 'transactionId', 'publish output'),
    live: arr(o.live, 'publish output.live').map((raw, index) => {
      const c = `publish output.live[${index}]`
      const d = obj(raw, c)
      return { hubspotId: str(d, 'hubspotId', c), objectTypeId: objectTypeId(d, 'objectTypeId', c), documentId: str(d, 'documentId', c), role: role(d, 'role', c), path: str(d, 'path', c) }
    }),
    removed: arr(o.removed, 'publish output.removed').map((raw, index) => {
      const c = `publish output.removed[${index}]`
      const d = obj(raw, c)
      return {
        hubspotId: strOrNull(d, 'hubspotId', c),
        objectTypeId: objectTypeId(d, 'objectTypeId', c),
        documentId: str(d, 'documentId', c),
        reason: str(d, 'reason', c),
        internalOnly: bool(d, 'internalOnly', c),
        label: str(d, 'label', c),
      }
    }),
  }
}

function parseUnpublishSummary(json: string): UnpublishSummary {
  const o = obj(JSON.parse(json), 'unpublish output')
  return {
    transactionId: strOrNull(o, 'transactionId', 'unpublish output'),
    removed: arr(o.removed, 'unpublish output.removed').map((raw, index) => {
      const c = `unpublish output.removed[${index}]`
      const d = obj(raw, c)
      return { hubspotId: strOrNull(d, 'hubspotId', c), objectTypeId: objectTypeId(d, 'objectTypeId', c), documentId: str(d, 'documentId', c), role: role(d, 'role', c) }
    }),
  }
}

// ---------------------------------------------------------------------------------------------
// Run context
// ---------------------------------------------------------------------------------------------

type Ctx = {
  options: RunOptions
  deps: RunDeps
  client: SanityClient
  build: BuildFn
  runId: string
  now: () => Date
  log: (line: string) => void
  errors: string[]
}

type Driver = {
  ref: DriverRef
  bundle: ListingBundle
  record: DevelopmentRecord | ListingRecord
  name: string
  documentId: string
  hubspotUrl: string
}

function driverRecordOf(bundle: ListingBundle): DevelopmentRecord | ListingRecord {
  return bundle.kind === 'development' ? bundle.development : bundle.listing
}

function displayName(record: DevelopmentRecord | ListingRecord): string {
  if (record.kind === 'development') return record.native.hs_name ?? `Development ${record.id}`
  const address = record.native.hs_address_1
  const unit = record.unit.unit_number
  return address ? `${address}${unit ? ` #${unit}` : ''}` : (record.native.hs_name ?? `Listing ${record.id}`)
}

function unitLabel(unit: ListingRecord): string {
  return `Unit ${unit.unit.unit_number ?? unit.id} (Listing ${unit.id})`
}

function bundleRecordIds(bundle: ListingBundle): string[] {
  return bundle.kind === 'development' ? [bundle.development.id, ...bundle.units.map((unit) => unit.id)] : [bundle.listing.id]
}

function unitsById(bundle: ListingBundle): Map<string, ListingRecord> {
  return new Map(bundle.kind === 'development' ? bundle.units.map((unit) => [unit.id, unit]) : [])
}

async function slugProblems(ctx: Ctx, plan: PublishPlan): Promise<string[]> {
  const problems: string[] = []
  for (const check of plan.slugChecks) {
    const conflicts = slugConflicts(await fetchSlugCandidates(ctx.client, check.slug), check.scope, check.documentId)
    if (conflicts.length > 0) problems.push(slugConflictProblem(check.slug, check.path, conflicts))
  }
  return problems
}

async function revalidate(ctx: Ctx): Promise<string> {
  const revalidator = ctx.deps.revalidator
  if (revalidator === null) return 'skipped: not running inside Next.js'
  if (ctx.options.dryRun) return 'skipped: dry run'
  await revalidator.revalidateSite()
  return `revalidated (${revalidator.label})`
}

// ---------------------------------------------------------------------------------------------
// Keyed transitions
// ---------------------------------------------------------------------------------------------

type StepRunner = (step: StepName, outputs: Map<StepName, string>) => Promise<string>

function generateSteps(ctx: Ctx, driver: Driver): StepRunner {
  return async (step, outputs) => {
    const summary = () => {
      const json = outputs.get('build')
      if (json === undefined) throw new Error('The build step output is missing')
      return parseBuildSummary(json)
    }
    switch (step) {
      case 'build': {
        const input = await ctx.deps.source.loadInput(driver.bundle)
        const result = await ctx.build(input, { dataset: ctx.options.dataset, dryRun: ctx.options.dryRun, log: (line) => ctx.log(`    · ${line}`) })
        const built: BuildSummary = {
          transactionId: result.transactionId,
          drafted: result.documents.map((doc) => {
            const typeId = doc.hubspotObjectTypeId
            if (typeId !== DEVELOPMENT_OBJECT.objectTypeId && typeId !== LISTING_OBJECT.objectTypeId) throw new Error(`Unexpected object type ${typeId}`)
            return {
              hubspotId: doc.hubspotId,
              objectTypeId: typeId,
              documentId: doc.documentId,
              role: doc.role,
              label: doc.unitNumber ? `Unit ${doc.unitNumber}` : driver.name,
            }
          }),
          notesByRecord: result.notesByRecord,
          skipped: result.skippedUnits.map((unit) => `Unit ${unit.unitNumber ?? unit.hubspotId}: ${unit.reason}`),
          warnings: result.warnings.length,
          aiCalls: result.usage.totals.modelCalls,
        }
        return JSON.stringify(built)
      }
      case 'hubspot-fields': {
        const built = summary()
        await ctx.deps.writer.update(generateFieldUpdates(ctx.options.siteUrl, built.drafted, built.notesByRecord, ctx.now()), 'Generate AI Draft: draft fields')
        return JSON.stringify({ records: built.drafted.length })
      }
      case 'slack': {
        const built = summary()
        const main = built.drafted.find((doc) => doc.role !== 'unit')
        if (!main) throw new Error('No development or standalone draft in the build output')
        await ctx.deps.slack.send(
          draftReadyMessage({
            name: driver.name,
            hubspotUrl: driver.hubspotUrl,
            runId: ctx.runId,
            dataset: ctx.options.dataset,
            previewUrl: previewUrl(ctx.options.siteUrl, main.documentId),
            unitsDrafted: built.drafted.filter((doc) => doc.role === 'unit').length,
            unitsSkipped: built.skipped,
            warnings: built.warnings,
            aiCalls: built.aiCalls,
          })
        )
        return JSON.stringify({ mode: ctx.deps.slack.mode })
      }
      case 'hubspot-status': {
        const built = summary()
        await ctx.deps.writer.update(statusUpdates(built.drafted, 'draft_ready'), 'Generate AI Draft: status')
        return JSON.stringify({ records: built.drafted.length })
      }
      default:
        throw new Error(`Generate has no step "${step}"`)
    }
  }
}

async function publishStep(ctx: Ctx, driver: Driver): Promise<PublishSummary> {
  const bundle = driver.bundle
  let plan: PublishPlan
  let pairs: Awaited<ReturnType<typeof fetchPairs>>
  const labels = new Map<string, string>()
  if (bundle.kind === 'development') {
    const units = bundle.units.map((unit) => ({ record: unit, documentId: resolveDocumentId('listing', unit.id, unit.sync.sanity_id), label: unitLabel(unit) }))
    for (const unit of units) labels.set(unit.documentId, `Unit ${unit.record.unit.unit_number ?? unit.record.id}`)
    const hubspotUnitIds = new Set(units.map((unit) => unit.documentId))
    const orphanIds = (await fetchUnitIdsOfDevelopment(ctx.client, driver.documentId)).filter((id) => !hubspotUnitIds.has(id))
    pairs = await fetchPairs(ctx.client, [driver.documentId, ...units.map((unit) => unit.documentId), ...orphanIds])
    plan = planDevelopmentPublish({
      hubspotId: bundle.development.id,
      documentId: driver.documentId,
      pair: pairOf(pairs, driver.documentId),
      unitsAvailable: computeDevelopmentUnitCounts(bundle).unitsAvailable,
      units: units.map((unit) => ({
        hubspotId: unit.record.id,
        label: unit.label,
        documentId: unit.documentId,
        pair: pairOf(pairs, unit.documentId),
        target: listingTarget(unit.record, unit.label, { isUnit: true }),
      })),
      orphans: orphanIds.map((id) => ({ documentId: id, pair: pairOf(pairs, id) })),
    })
  } else {
    const label = `Listing ${bundle.listing.id}`
    pairs = await fetchPairs(ctx.client, [driver.documentId])
    plan = planStandalonePublish({
      hubspotId: bundle.listing.id,
      label,
      documentId: driver.documentId,
      pair: pairOf(pairs, driver.documentId),
      target: listingTarget(bundle.listing, label, { isUnit: false }),
    })
  }
  const problems = [...plan.problems, ...(await slugProblems(ctx, plan))]
  if (problems.length > 0) throw new SyncCheckError('Not ready to publish', problems)

  let transactionId: string | null = null
  if (plan.actions.length > 0) {
    await assertPairsUnchanged(ctx.client, pairs)
    transactionId = await commitActions(ctx.client, plan.actions, ctx.options.dryRun)
    ctx.log(`  ${ctx.options.dryRun ? 'dry-run ' : ''}publish transaction ${transactionId}: ${plan.actions.map((action) => action.actionType.replace('sanity.action.document.', '')).join(', ')}`)
  } else {
    ctx.log('  publish: everything is already live and current')
  }
  if (!ctx.options.dryRun && bundle.kind === 'development') {
    await assertStrongParentRefs(ctx.client, plan.live.filter((doc) => doc.role === 'unit').map((doc) => doc.documentId), driver.documentId)
  }
  return {
    transactionId,
    live: plan.live.map((doc) => ({ ...doc, objectTypeId: objectTypeIdForRole(doc.role) })),
    removed: plan.removed.map((doc) => ({ ...doc, objectTypeId: LISTING_OBJECT.objectTypeId, label: labels.get(doc.documentId) ?? doc.documentId })),
  }
}

function removedRecords(summary: PublishSummary, bundle: ListingBundle): RemovedRecord[] {
  const units = unitsById(bundle)
  return summary.removed.flatMap((doc) =>
    doc.hubspotId !== null && units.has(doc.hubspotId)
      ? [{ objectTypeId: doc.objectTypeId, hubspotId: doc.hubspotId, reason: doc.reason, internalOnly: doc.internalOnly }]
      : []
  )
}

function publishSteps(ctx: Ctx, driver: Driver): StepRunner {
  return async (step, outputs) => {
    const summary = () => {
      const json = outputs.get('publish')
      if (json === undefined) throw new Error('The publish step output is missing')
      return parsePublishSummary(json)
    }
    switch (step) {
      case 'publish':
        return JSON.stringify(await publishStep(ctx, driver))
      case 'revalidate':
        return JSON.stringify({ result: await revalidate(ctx) })
      case 'hubspot-fields': {
        const published = summary()
        await ctx.deps.writer.update(
          publishFieldUpdates({
            siteUrl: ctx.options.siteUrl,
            live: published.live.map((doc) => ({ objectTypeId: doc.objectTypeId, hubspotId: doc.hubspotId, path: doc.path })),
            removed: removedRecords(published, driver.bundle),
            now: ctx.now(),
            runId: ctx.runId,
            driver: { hubspotId: driver.ref.id, currentNotes: driver.record.sync.ai_sync_notes },
          }),
          'Publish to Website: live links'
        )
        return JSON.stringify({ records: published.live.length })
      }
      case 'slack': {
        const published = summary()
        const main = published.live.find((doc) => doc.role !== 'unit')
        if (!main) throw new Error('Nothing live after publish')
        await ctx.deps.slack.send(
          publishedMessage({
            name: driver.name,
            hubspotUrl: driver.hubspotUrl,
            runId: ctx.runId,
            dataset: ctx.options.dataset,
            liveUrl: liveUrl(ctx.options.siteUrl, main.path),
            unitsLive: published.live.filter((doc) => doc.role === 'unit').length,
            removed: published.removed.map((doc) => `${doc.label}: ${doc.reason}`),
          })
        )
        return JSON.stringify({ mode: ctx.deps.slack.mode })
      }
      case 'hubspot-status': {
        const published = summary()
        await ctx.deps.writer.update(
          [...statusUpdates(published.live, 'published'), ...removedStatusUpdates(removedRecords(published, driver.bundle))],
          'Publish to Website: status'
        )
        return JSON.stringify({ records: published.live.length })
      }
      default:
        throw new Error(`Publish has no step "${step}"`)
    }
  }
}

async function unpublishStep(ctx: Ctx, driver: Driver): Promise<UnpublishSummary> {
  const bundle = driver.bundle
  if (bundle.kind === 'standalone') {
    const pairs = await fetchPairs(ctx.client, [driver.documentId])
    const plan = planStandaloneUnpublish({ documentId: driver.documentId, hubspotId: bundle.listing.id, pair: pairOf(pairs, driver.documentId) })
    let transactionId: string | null = null
    if (plan.actions.length > 0) {
      await assertPairsUnchanged(ctx.client, pairs)
      transactionId = await commitActions(ctx.client, plan.actions, ctx.options.dryRun)
    }
    return { transactionId, removed: plan.removed.map((doc) => ({ ...doc, objectTypeId: LISTING_OBJECT.objectTypeId })) }
  }
  const hubspotByDoc = new Map(bundle.units.map((unit) => [resolveDocumentId('listing', unit.id, unit.sync.sanity_id), unit.id]))
  const unitIds = [...new Set([...hubspotByDoc.keys(), ...(await fetchUnitIdsOfDevelopment(ctx.client, driver.documentId))])]
  const pairs = await fetchPairs(ctx.client, [driver.documentId, ...unitIds])
  const plan = planDevelopmentUnpublish({
    documentId: driver.documentId,
    hubspotId: bundle.development.id,
    pair: pairOf(pairs, driver.documentId),
    units: unitIds.map((id) => ({ documentId: id, hubspotId: hubspotByDoc.get(id) ?? null, pair: pairOf(pairs, id) })),
  })
  let transactionId: string | null = null
  if (plan.actions.length > 0) {
    await assertPairsUnchanged(ctx.client, pairs)
    transactionId = await commitActions(ctx.client, plan.actions, ctx.options.dryRun)
    ctx.log(`  ${ctx.options.dryRun ? 'dry-run ' : ''}unpublish transaction ${transactionId}: ${plan.actions.map((action) => action.actionType.replace('sanity.action.document.', '')).join(', ')}`)
  } else {
    ctx.log('  unpublish: nothing is live')
  }
  return { transactionId, removed: plan.removed.map((doc) => ({ ...doc, objectTypeId: objectTypeIdForRole(doc.role) })) }
}

function unpublishSteps(ctx: Ctx, driver: Driver): StepRunner {
  return async (step, outputs) => {
    const summary = () => {
      const json = outputs.get('unpublish')
      if (json === undefined) throw new Error('The unpublish step output is missing')
      return parseUnpublishSummary(json)
    }
    const units = unitsById(driver.bundle)
    const removedUnits = (removed: UnpublishSummary['removed']) =>
      removed.flatMap((doc) => (doc.role === 'unit' && doc.hubspotId !== null && units.has(doc.hubspotId) ? [{ objectTypeId: doc.objectTypeId, hubspotId: doc.hubspotId }] : []))
    const driverEntry = { objectTypeId: driver.ref.objectTypeId, hubspotId: driver.ref.id }
    switch (step) {
      case 'unpublish':
        return JSON.stringify(await unpublishStep(ctx, driver))
      case 'revalidate':
        return JSON.stringify({ result: await revalidate(ctx) })
      case 'hubspot-fields': {
        const removed = summary().removed
        await ctx.deps.writer.update(unpublishFieldUpdates([driverEntry, ...removedUnits(removed)], ctx.now()), 'Unpublish: clear live links')
        return JSON.stringify({ records: 1 + removedUnits(removed).length })
      }
      case 'slack':
        await ctx.deps.slack.send(
          unpublishedMessage({ name: driver.name, hubspotUrl: driver.hubspotUrl, runId: ctx.runId, dataset: ctx.options.dataset, pagesRemoved: summary().removed.length })
        )
        return JSON.stringify({ mode: ctx.deps.slack.mode })
      case 'hubspot-status': {
        const removed = removedUnits(summary().removed).filter((unit) => units.get(unit.hubspotId)?.sync.website_status !== 'internal_only')
        await ctx.deps.writer.update([...statusUpdates([driverEntry], 'internal_only'), ...statusUpdates(removed, 'draft_ready')], 'Unpublish: status')
        return JSON.stringify({ records: 1 + removed.length })
      }
      default:
        throw new Error(`Unpublish has no step "${step}"`)
    }
  }
}

function stepRunner(ctx: Ctx, driver: Driver, transition: KeyedTransition): StepRunner {
  switch (transition) {
    case 'generate':
      return generateSteps(ctx, driver)
    case 'publish':
      return publishSteps(ctx, driver)
    case 'unpublish':
      return unpublishSteps(ctx, driver)
  }
}

// ---------------------------------------------------------------------------------------------
// Incremental (Published)
// ---------------------------------------------------------------------------------------------

async function runIncremental(ctx: Ctx, driver: Driver): Promise<{ outcome: BundleOutcome; detail: string }> {
  const bundle = driver.bundle
  const listings: ListingRecord[] = bundle.kind === 'development' ? bundle.units : [bundle.listing]
  const docIdOf = new Map(listings.map((listing) => [listing.id, resolveDocumentId('listing', listing.id, listing.sync.sanity_id)]))
  const listingDocIds = [...docIdOf.values()]
  const pairs = await fetchPairs(ctx.client, bundle.kind === 'development' ? [driver.documentId, ...listingDocIds] : listingDocIds)
  const isUnit = bundle.kind === 'development'
  const plan = planIncremental({
    development:
      bundle.kind === 'development'
        ? { hubspotId: bundle.development.id, documentId: driver.documentId, pair: pairOf(pairs, driver.documentId), unitsAvailable: computeDevelopmentUnitCounts(bundle).unitsAvailable }
        : null,
    listings: listings.map((listing) => {
      const documentId = docIdOf.get(listing.id)
      if (!documentId) throw new Error(`No document id for Listing ${listing.id}`)
      const label = isUnit ? unitLabel(listing) : `Listing ${listing.id}`
      return { hubspotId: listing.id, label, documentId, pair: pairOf(pairs, documentId), target: listingTarget(listing, label, { isUnit }) }
    }),
  })
  if (plan.problems.length > 0) throw new SyncCheckError('The live page cannot be updated', plan.problems)
  if (isEmptyIncrementalPlan(plan)) return { outcome: 'no-change', detail: 'live pages already match HubSpot' }

  const dry = ctx.options.dryRun
  if (plan.patches.length > 0) {
    const tx = await commitPatches(ctx.client, plan.patches, dry)
    ctx.log(`  ${dry ? 'dry-run ' : ''}patch transaction ${tx}: ${plan.patches.map((patch) => `${patch.id} [${patch.changed.join(', ')}]`).join('; ')}`)
  }
  if (plan.unpublish.length > 0) {
    const tx = await commitActions(ctx.client, plan.unpublish, dry)
    ctx.log(`  ${dry ? 'dry-run ' : ''}unpublish transaction ${tx}: ${plan.removed.map((doc) => doc.documentId).join(', ')}`)
  }
  ctx.log(`  revalidate: ${await revalidate(ctx)}`)

  const now = ctx.now()
  const removedIds = new Set(plan.removed.map((doc) => doc.hubspotId))
  const typeOf = (id: string): SyncObjectTypeId => (bundle.kind === 'development' && id === bundle.development.id ? DEVELOPMENT_OBJECT.objectTypeId : LISTING_OBJECT.objectTypeId)
  const updates: RecordUpdate[] = plan.changedRecords
    .filter((id) => !removedIds.has(id))
    .map((id) => ({ objectTypeId: typeOf(id), id, properties: { last_synced_at: now.toISOString() } }))
  const removed: RemovedRecord[] = plan.removed.flatMap((doc) =>
    doc.hubspotId === null ? [] : [{ objectTypeId: LISTING_OBJECT.objectTypeId, hubspotId: doc.hubspotId, reason: doc.reason, internalOnly: doc.internalOnly }]
  )
  for (const record of removed) {
    updates.push({
      objectTypeId: record.objectTypeId,
      id: record.hubspotId,
      properties: {
        live_website_url: '',
        ai_sync_notes: renderRemovedNote(now, ctx.runId, record.reason),
        last_synced_at: now.toISOString(),
        ...(record.internalOnly ? {} : { website_status: 'draft_ready' as const }),
      },
    })
  }
  await ctx.deps.writer.update(updates, 'Published: structured sync')
  if (removed.length > 0) {
    const units = unitsById(bundle)
    await ctx.deps.slack.send(
      unitsRemovedMessage({
        name: driver.name,
        hubspotUrl: driver.hubspotUrl,
        runId: ctx.runId,
        dataset: ctx.options.dataset,
        removed: removed.map((record) => `${units.get(record.hubspotId) ? unitLabel(units.get(record.hubspotId) as ListingRecord) : `Listing ${record.hubspotId}`}: ${record.reason}`),
      })
    )
  }
  const changedFields = [...new Set(plan.patches.flatMap((patch) => patch.changed))]
  return {
    outcome: 'completed',
    detail: `patched ${plan.patches.length} doc(s) [${changedFields.join(', ') || '-'}], unpublished ${plan.removed.length}`,
  }
}

// ---------------------------------------------------------------------------------------------
// One driver
// ---------------------------------------------------------------------------------------------

async function recordFailure(
  ctx: Ctx,
  ref: DriverRef,
  name: string | null,
  transition: string,
  step: string,
  error: unknown
): Promise<string> {
  const problems = error instanceof PipelineInputError || error instanceof SyncCheckError ? error.problems : []
  const message = errorMessage(error)
  const at = ctx.now()
  const hubspotUrl = hubspotRecordUrl(ref.objectTypeId, ref.id)
  const notes = renderSyncErrorNotes({ at, runId: ctx.runId, transition, step, message, problems })
  ctx.log(`  FAILED at ${transition}/${step}: ${message}`)
  const secondary: string[] = []
  if (ctx.deps.writer.allows(ref.id)) {
    try {
      await ctx.deps.writer.update([syncErrorUpdate(ref.objectTypeId, ref.id, notes)], 'Sync Error')
    } catch (writeError) {
      secondary.push(`Sync Error not written to HubSpot ${driverKey(ref)}: ${errorMessage(writeError)}`)
    }
  } else {
    secondary.push(`Sync Error not written to HubSpot ${driverKey(ref)}: the record is not in the write allowlist`)
  }
  try {
    await ctx.deps.slack.send(syncErrorMessage({ name: name ?? driverKey(ref), hubspotUrl, runId: ctx.runId, dataset: ctx.options.dataset, transition, step, message }))
  } catch (slackError) {
    secondary.push(`Slack alert for ${driverKey(ref)} failed: ${errorMessage(slackError)}`)
  }
  for (const line of secondary) ctx.log(`  ! ${line}`)
  ctx.errors.push(`${driverKey(ref)} ${transition}/${step}: ${message}`, ...secondary)
  return message
}

async function processDriver(ctx: Ctx, ref: DriverRef): Promise<BundleReport> {
  const report: BundleReport = { driver: driverKey(ref), name: null, transition: null, outcome: 'skipped', detail: '', stepsRun: [], stepsSkipped: [] }
  const lockDoc = driverDocId(ref)
  const dry = ctx.options.dryRun
  if (!dry) {
    const lock = await acquireLock(ctx.client, lockDoc, {
      runId: ctx.runId,
      now: ctx.now(),
      staleAfterMs: ctx.options.lockStaleAfterMs ?? ctx.options.maxDurationMs + 60_000,
    })
    if (!lock.acquired) {
      return { ...report, outcome: 'locked', detail: `locked by ${lock.heldBy} since ${lock.since} (expires ${lock.expiresAt})` }
    }
    if (lock.takenOverFrom) ctx.log(`  took over the stale lock of ${lock.takenOverFrom}`)
  }

  let step = 'load'
  let transitionLabel = 'load'
  let state: PipelineState | null = null
  let crashed = false
  try {
    const bundle = await ctx.deps.source.loadBundle(ref)
    const record = driverRecordOf(bundle)
    if (record.id !== ref.id || record.objectTypeId !== ref.objectTypeId) {
      return { ...report, outcome: 'skipped', detail: `${driverKey(ref)} is a unit of Project ${record.id}: the Development drives publishing` }
    }
    report.name = displayName(record)
    const status = record.sync.website_status
    const transition = transitionFor(status)
    report.transition = transition
    if (transition === null) return { ...report, outcome: 'skipped', detail: `Website Status is ${status ?? 'empty'}: nothing to do` }
    transitionLabel = transition

    const blocked = bundleRecordIds(bundle).filter((id) => !ctx.deps.writer.allows(id))
    if (blocked.length > 0) {
      return { ...report, outcome: 'skipped', detail: `HubSpot record(s) ${blocked.join(', ')} are not in the write allowlist: nothing was read into Sanity or written` }
    }
    const documentId = resolveDocumentId(ref.objectTypeId === DEVELOPMENT_OBJECT.objectTypeId ? 'development' : 'listing', ref.id, record.sync.sanity_id)
    const driver: Driver = { ref, bundle, record, name: report.name, documentId, hubspotUrl: hubspotRecordUrl(ref.objectTypeId, ref.id) }
    ctx.log(`${driverKey(ref)} "${driver.name}": ${transition} (${documentId})`)

    if (transition === 'incremental') {
      step = 'incremental'
      const result = await runIncremental(ctx, driver)
      return { ...report, outcome: result.outcome, detail: result.detail, stepsRun: ['incremental'] }
    }

    step = 'status-history'
    const change: WebsiteStatusChange = await ctx.deps.source.statusChange(ref)
    if (change.value !== status) throw new SupersededError(`website_status is now ${change.value ?? 'empty'} (the bundle read ${status})`)
    const key = idempotencyKey(documentId, transition, change.changedAt)
    state = dry ? null : await readState(ctx.client, lockDoc)
    const plan = planSteps(state, key, transition)
    if (plan.alreadyComplete) {
      return { ...report, outcome: 'already-complete', detail: `key ${key} already completed by ${state?.runId ?? '?'}; HubSpot still shows ${status}`, stepsSkipped: plan.done }
    }
    const current: PipelineState =
      plan.resumed && state
        ? { ...state, runId: ctx.runId, failed: null }
        : { key, transition, runId: ctx.runId, startedAt: ctx.now().toISOString(), steps: {}, completedAt: null, failed: null }
    state = current
    if (plan.resumed) ctx.log(`  resuming ${key}: done [${plan.done.join(', ')}], todo [${plan.todo.join(', ')}]`)

    const outputs = new Map<StepName, string>()
    for (const [name, value] of Object.entries(current.steps)) if (value) outputs.set(name as StepName, value.output)
    const run = stepRunner(ctx, driver, transition)
    for (const name of TRANSITION_STEPS[transition]) {
      if (current.steps[name]) {
        report.stepsSkipped.push(name)
        continue
      }
      step = name
      if (name === 'hubspot-status') {
        const latest = await ctx.deps.source.statusChange(ref)
        if (latest.value !== change.value || latest.changedAt !== change.changedAt) {
          throw new SupersededError(`website_status changed to ${latest.value ?? 'empty'} at ${latest.changedAt} while the run worked`)
        }
      }
      const output = await run(name, outputs)
      outputs.set(name, output)
      current.steps[name] = { doneAt: ctx.now().toISOString(), output }
      if (!dry) await writeState(ctx.client, lockDoc, current)
      report.stepsRun.push(name)
      ctx.log(`  ✓ ${name}`)
      if (ctx.options.simulateCrashAfter === name) throw new SimulatedCrashError(name)
    }
    current.completedAt = ctx.now().toISOString()
    if (!dry) await writeState(ctx.client, lockDoc, current)
    return { ...report, outcome: 'completed', detail: key }
  } catch (error) {
    if (error instanceof SimulatedCrashError) {
      crashed = true
      throw error
    }
    if (error instanceof SupersededError) {
      ctx.log(`  superseded: ${error.message}`)
      return { ...report, outcome: 'superseded', detail: error.message }
    }
    const message = await recordFailure(ctx, ref, report.name, transitionLabel, step, error)
    if (state && !dry) {
      state.failed = { step, message: message.slice(0, 2000), at: ctx.now().toISOString(), runId: ctx.runId }
      try {
        await writeState(ctx.client, lockDoc, state)
      } catch (stateError) {
        ctx.errors.push(`Could not record the failure in ${lockDoc}: ${errorMessage(stateError)}`)
      }
    }
    return { ...report, outcome: 'failed', detail: `${transitionLabel}/${step}: ${message}` }
  } finally {
    if (!dry && !crashed) {
      try {
        await releaseLock(ctx.client, lockDoc, ctx.runId)
      } catch (releaseError) {
        ctx.errors.push(`Could not release the lock on ${lockDoc}: ${errorMessage(releaseError)}`)
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------------------------

export async function runListingSync(options: RunOptions, deps: RunDeps): Promise<RunReport> {
  const now = options.now ?? (() => new Date())
  const startedAt = now()
  const runId = options.runId ?? newRunId(startedAt)
  const ctx: Ctx = {
    options,
    deps,
    client: deps.client ?? createPipelineClient(options.dataset),
    build: deps.build ?? buildDrafts,
    runId,
    now,
    log: deps.log,
    errors: [],
  }
  const deadline = startedAt.getTime() + options.maxDurationMs * (options.budgetFraction ?? 0.6)
  const aiLimit = options.aiBundlesPerRun ?? 1
  const report: RunReport = {
    runId,
    dataset: options.dataset,
    dryRun: options.dryRun,
    startedAt: startedAt.toISOString(),
    finishedAt: '',
    ok: false,
    bundles: [],
    ignored: [],
    stoppedEarly: false,
    watermark: { previous: null, next: null },
    errors: ctx.errors,
    hubspotRequests: 0,
    slackMessages: 0,
  }
  deps.log(`Listing sync ${runId} · dataset ${options.dataset}${options.dryRun ? ' · DRY RUN' : ''} · HubSpot ${deps.writer.mode} · Slack ${deps.slack.mode} · links ${options.siteUrl} · ${deps.source.label}`)

  try {
    if (options.target.kind === 'record') {
      const ref = await deps.source.resolveDriver(options.target)
      report.bundles.push(await processDriver(ctx, ref))
    } else {
      const previous = await readScanWatermark(ctx.client)
      report.watermark.previous = previous
      const since = previous ? new Date(Date.parse(previous) - 60 * 60 * 1000).toISOString() : null
      const { items, ignored } = await deps.source.findWork({ modifiedSince: since })
      report.ignored = ignored
      const priority = (status: string) => TRANSITION_PRIORITY[transitionFor(status === 'internal_only' ? 'published' : (status as Parameters<typeof transitionFor>[0])) ?? 'incremental']
      items.sort((a, b) => priority(a.status) - priority(b.status))
      deps.log(`work: ${items.length} bundle(s)${since ? ` (incremental window since ${since})` : ' (first scan: every published bundle)'}; ${ignored.length} ignored`)
      let aiStarted = 0
      let incrementalDeferred = false
      for (const item of items) {
        const isAi = item.status === 'generate_ai_draft'
        const isIncremental = item.status === 'published' || item.status === 'internal_only'
        const base: BundleReport = { driver: driverKey(item.driver), name: null, transition: null, outcome: 'deferred', detail: '', stepsRun: [], stepsSkipped: [] }
        if (now().getTime() > deadline) {
          report.stoppedEarly = true
          if (isIncremental) incrementalDeferred = true
          report.bundles.push({ ...base, detail: 'time budget used up (60% of maxDuration); the next run continues' })
          continue
        }
        if (isAi && aiStarted >= aiLimit) {
          report.bundles.push({ ...base, detail: `AI draft limit per run (${aiLimit}) reached; the next run takes it` })
          continue
        }
        if (isAi) aiStarted++
        report.bundles.push(await processDriver(ctx, item.driver))
      }
      if (!incrementalDeferred && !options.dryRun) {
        await writeScanWatermark(ctx.client, startedAt)
        report.watermark.next = startedAt.toISOString()
      }
    }
  } catch (error) {
    if (error instanceof SimulatedCrashError) throw error
    const message = errorMessage(error)
    ctx.errors.push(`run: ${message}`)
    deps.log(`RUN FAILED: ${message}`)
    try {
      await deps.slack.send(runFailedMessage({ runId, dataset: options.dataset, message }))
    } catch (slackError) {
      ctx.errors.push(`Slack alert for the run failure failed: ${errorMessage(slackError)}`)
    }
  }

  report.finishedAt = now().toISOString()
  report.ok = ctx.errors.length === 0
  report.hubspotRequests = deps.writer.requests.length
  report.slackMessages = deps.slack.sent.length
  return report
}

export type { DevelopmentBundle }
