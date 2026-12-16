/**
 * The listing sync run: finds work (or takes one record), locks each driver record, runs its transition's
 * unfinished steps, records progress in `pipelineState.<id>`, and turns any failure into a Sync Error on the
 * driver (HubSpot `ai_sync_notes` + status) before carrying on. HubSpot is the only notification surface.
 * The run's `ok` is false when any record failed; routes answer non-2xx then, so it shows in the Vercel logs.
 *
 * Draft Ready and Published drivers get the incremental sync (structured fields onto every existing doc), the
 * Website Copy mirror (copy-sync.ts: HubSpot copy onto the drafts, and onto the live docs while Published) and the
 * "Website Out of Date" check (out-of-date.ts). The check never calls the AI and never changes Website Status:
 * a failed check is logged and fails the run, but writes no Sync Error.
 */

import { copyEntryKey, copyFieldDef, normalizeCopyText, rawCopyOf, type CopyFieldKey, type CopyRecordKind, type CopySource } from '../ai/copy-fields'
import type { BundleFingerprint } from '../ai/fingerprint'
import { MAX_NOTES_CHARS } from '../ai/notes'
import type { CopyProperty } from '../hubspot/listing-properties'
import { propertyPath, unitPath } from '../inventory'
import { planCopySync, recordCopyValue, trackedCopyEntries, type CopySyncDoc } from './copy-sync'
import { resolveDocumentId } from '../ai/draft-writer'
import { PipelineInputError } from '../ai/inputs'
import { buildDrafts, type BuildInput, type BuildOptions, type BuildResult } from '../ai/property-builder'
import { createPipelineClient } from '../ai/sanity-client'
import { computeDevelopmentUnitCounts, type DevelopmentBundle, type ListingBundle } from '../hubspot/bundle'
import { DEVELOPMENT_OBJECT, LISTING_OBJECT } from '../hubspot/object-types'
import type { DevelopmentRecord, ListingRecord, WebsiteStatusChange } from '../hubspot/records'
import type { HubSpotWriter } from './hubspot-writer'
import {
  adoptedBaseline,
  advanceSweep,
  canSkipRecheck,
  decideCheck,
  DEFAULT_SWEEP_BATCH,
  desiredState,
  generateBaseline,
  LIB_AI_FINGERPRINTS,
  parseFingerprint,
  planSweep,
  recordsModifiedOf,
  type Baseline,
  type CheckResult,
  type FingerprintFns,
  type LastCheck,
  type SweepMode,
  type SweepPlan,
  type SweepState,
} from './out-of-date'
import {
  copyBlockChanged,
  generateFieldUpdates,
  hubspotRecordUrl,
  isCopyProperty,
  renderCopyNotAppliedBlock,
  objectTypeIdForRole,
  planOutOfDateWrite,
  publishFieldUpdates,
  removedStatusUpdates,
  renderRemovedNote,
  renderSyncErrorNotes,
  statusUpdates,
  syncErrorUpdate,
  unpublishFieldUpdates,
  type CopyFills,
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
  type SyncClient,
} from './sanity'
import { driverDocId, driverKey, parseDriverKey, type DriverRef, type HubSpotSource, type WorkItem } from './source'
import {
  acquireLock,
  readBaseline,
  readCopyLedger,
  readScanWatermark,
  readState,
  readSweepState,
  releaseLock,
  writeBaseline,
  writeCopyLedger,
  writeScanWatermark,
  writeState,
  writeSweepState,
} from './state'
import {
  idempotencyKey,
  incrementalTouchesLivePages,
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
  /** Scan only: the hourly out-of-date sweep (default auto). */
  sweep?: SweepMode
  /** Scan only: sweep drivers fully checked per run (default DEFAULT_SWEEP_BATCH; Infinity = all). */
  sweepBatch?: number
}

export type BuildFn = (input: BuildInput, options: BuildOptions) => Promise<BuildResult>

export type RunDeps = {
  source: HubSpotSource
  writer: HubSpotWriter
  revalidator: Revalidator | null
  log: (line: string) => void
  client?: SyncClient
  build?: BuildFn
  /** lib/ai/fingerprint.ts by default; checks inject fakes. */
  fingerprints?: FingerprintFns
  /** HubSpot HTTP requests (reads and writes) made so far, when the caller counts them (the CLI does). */
  countHubSpotRequests?: () => number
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
  /** Result of the out-of-date check (Draft Ready / Published drivers), null when none ran. */
  outOfDate: string | null
}

export type SweepReport = {
  plan: SweepPlan['kind']
  startedAt: string | null
  pendingBefore: number
  checked: number
  pendingAfter: number
  nextAt: string | null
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
  sweep: SweepReport | null
  errors: string[]
  /** HubSpot write requests (batch updates) built, printed or sent. */
  hubspotRequests: number
  /** Every HubSpot HTTP request (reads and writes), when the caller counts them; null otherwise. */
  hubspotHttpRequests: number | null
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

/** One Website Copy field of a drafted doc: its final text and where it came from (property-builder CopyOutcome). */
type CopyField = { key: CopyFieldKey; property: CopyProperty; label: string; source: CopySource; text: string; hash: string }

type BuildSummary = {
  transactionId: string
  drafted: { hubspotId: string; objectTypeId: SyncObjectTypeId; documentId: string; role: Role; label: string; copy: CopyField[] }[]
  notesByRecord: Record<string, string>
  skipped: string[]
  warnings: number
  aiCalls: number
  /** Fingerprint of the exact build input and when it was read: the `baseline` step stores it. */
  baseline: { fingerprint: BundleFingerprint; inputLoadedAt: string }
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

const COPY_FIELD_KEYS: readonly CopyFieldKey[] = ['headline', 'buildingDescription', 'finishes', 'description', 'seoTitle', 'seoDescription']

function copyFieldOf(raw: unknown, context: string): CopyField {
  const d = obj(raw, context)
  const key = str(d, 'key', context)
  const property = str(d, 'property', context)
  const source = str(d, 'source', context)
  const fieldKey = COPY_FIELD_KEYS.find((candidate) => candidate === key)
  if (fieldKey === undefined) throw new Error(`${context}.key "${key}" is not a Website Copy field`)
  if (!isCopyProperty(property)) throw new Error(`${context}.property "${property}" is not a Website Copy property`)
  if (source !== 'ai' && source !== 'hubspot' && source !== 'adopted') throw new Error(`${context}.source "${source}" is not ai, hubspot or adopted`)
  return { key: fieldKey, property, label: str(d, 'label', context), source, text: str(d, 'text', context), hash: str(d, 'hash', context) }
}

function parseBuildSummary(json: string): BuildSummary {
  const o = obj(JSON.parse(json), 'build output')
  if (o.baseline === undefined) {
    throw new Error('The build step output has no fingerprint (an older engine wrote it): set Website Status to Generate AI Draft again')
  }
  const baseline = obj(o.baseline, 'build output.baseline')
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
      return {
        hubspotId: str(d, 'hubspotId', c),
        objectTypeId: objectTypeId(d, 'objectTypeId', c),
        documentId: str(d, 'documentId', c),
        role: role(d, 'role', c),
        label: str(d, 'label', c),
        copy: arr(d.copy, `${c}.copy`).map((field, fieldIndex) => copyFieldOf(field, `${c}.copy[${fieldIndex}]`)),
      }
    }),
    notesByRecord,
    skipped: arr(o.skipped, 'build output.skipped').map((value, index) => {
      if (typeof value !== 'string') throw new Error(`build output.skipped[${index}] is not a string`)
      return value
    }),
    warnings: num(o, 'warnings', 'build output'),
    aiCalls: num(o, 'aiCalls', 'build output'),
    baseline: {
      fingerprint: parseFingerprint(baseline.fingerprint, 'build output.baseline.fingerprint'),
      inputLoadedAt: str(baseline, 'inputLoadedAt', 'build output.baseline'),
    },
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
  client: SyncClient
  build: BuildFn
  fingerprints: FingerprintFns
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

async function revalidatePaths(ctx: Ctx, paths: string[]): Promise<string> {
  const revalidator = ctx.deps.revalidator
  if (paths.length === 0) return 'skipped: no live page changed'
  if (revalidator === null) return 'skipped: not running inside Next.js'
  if (ctx.options.dryRun) return `skipped: dry run (${paths.join(', ')})`
  await revalidator.revalidatePaths(paths)
  return `revalidated ${paths.join(', ')} (${revalidator.label})`
}

/** Appends a line to a record's notes, cutting the older text so the notes stay within MAX_NOTES_CHARS. */
function appendNote(notes: string, line: string): string {
  const joined = `${notes}\n${line}`
  if (joined.length <= MAX_NOTES_CHARS) return joined
  return `${notes.slice(0, Math.max(0, MAX_NOTES_CHARS - line.length - 3))}…\n${line}`
}

function copyRecordOf(objectTypeId: SyncObjectTypeId): CopyRecordKind {
  return objectTypeId === DEVELOPMENT_OBJECT.objectTypeId ? 'development' : 'listing'
}

type CopyWriteSummary = { written: string[]; kept: string[] }

function parseCopyWriteSummary(json: string): CopyWriteSummary {
  const o = obj(JSON.parse(json), 'hubspot-fields output')
  const list = (key: string) =>
    arr(o[key], `hubspot-fields output.${key}`).map((value, index) => {
      if (typeof value !== 'string') throw new Error(`hubspot-fields output.${key}[${index}] is not a string`)
      return value
    })
  return { written: list('copyWritten'), kept: list('copyKept') }
}

// ---------------------------------------------------------------------------------------------
// Keyed transitions
// ---------------------------------------------------------------------------------------------

type StepRunner = (step: StepName, outputs: Map<StepName, string>) => Promise<string>

function generateSteps(ctx: Ctx, driver: Driver, key: string): StepRunner {
  return async (step, outputs) => {
    const summary = () => {
      const json = outputs.get('build')
      if (json === undefined) throw new Error('The build step output is missing')
      return parseBuildSummary(json)
    }
    switch (step) {
      case 'build': {
        const inputLoadedAt = ctx.now().toISOString()
        const input = await ctx.deps.source.loadInput(driver.bundle)
        // Before the AI: a fingerprint failure costs no model call. Same input object as the build gets.
        const fingerprint = ctx.fingerprints.fingerprintBundle(input)
        // Fields the pipeline tracked before: an empty HubSpot field without an entry adopts the website text.
        const copyEntries = trackedCopyEntries(await readCopyLedger(ctx.client, driverDocId(driver.ref)))
        const result = await ctx.build(input, { dataset: ctx.options.dataset, dryRun: ctx.options.dryRun, log: (line) => ctx.log(`    · ${line}`), copyEntries })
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
              copy: doc.copy,
            }
          }),
          notesByRecord: result.notesByRecord,
          skipped: result.skippedUnits.map((unit) => `Unit ${unit.unitNumber ?? unit.hubspotId}: ${unit.reason}`),
          warnings: result.warnings.length,
          aiCalls: result.usage.totals.modelCalls,
          baseline: { fingerprint, inputLoadedAt },
        }
        return JSON.stringify(built)
      }
      case 'baseline': {
        const built = summary()
        const baseline = generateBaseline({
          driver: driverKey(driver.ref),
          fingerprint: built.baseline.fingerprint,
          inputLoadedAt: built.baseline.inputLoadedAt,
          key,
          runId: ctx.runId,
        })
        if (!ctx.options.dryRun) await writeBaseline(ctx.client, driverDocId(driver.ref), baseline)
        const pieces = Object.keys(built.baseline.fingerprint.pieces).length
        ctx.log(`  ${ctx.options.dryRun ? 'dry-run: not saved: ' : ''}out-of-date baseline (${pieces} piece(s), input read ${built.baseline.inputLoadedAt})`)
        return JSON.stringify({ pieces, inputLoadedAt: built.baseline.inputLoadedAt })
      }
      case 'hubspot-fields': {
        const built = summary()
        // AI and adopted text goes only into fields that are STILL empty: read them again right before the write.
        const toFill = built.drafted.filter((doc) => doc.copy.some((field) => field.source !== 'hubspot'))
        const bags = toFill.length > 0 ? await ctx.deps.source.readCopy(toFill.map((doc) => ({ objectTypeId: doc.objectTypeId, id: doc.hubspotId }))) : new Map()
        const fills: CopyFills = {}
        const notesByRecord = { ...built.notesByRecord }
        const written: string[] = []
        const kept: string[] = []
        for (const doc of toFill) {
          const bag = bags.get(driverKey({ objectTypeId: doc.objectTypeId, id: doc.hubspotId }))
          if (!bag) throw new Error(`No Website Copy re-read for ${doc.objectTypeId}/${doc.hubspotId}`)
          for (const field of doc.copy) {
            if (field.source === 'hubspot') continue
            const entry = copyEntryKey(doc.documentId, field.key)
            const now = normalizeCopyText(rawCopyOf(copyFieldDef(copyRecordOf(doc.objectTypeId), field.key), bag))
            if (now === '') {
              fills[doc.hubspotId] = { ...fills[doc.hubspotId], [field.property]: field.text }
              written.push(entry)
            } else if (now === field.text) {
              written.push(entry) // a resumed run: this text was written before the crash
            } else {
              kept.push(entry)
              const notes = notesByRecord[doc.hubspotId]
              if (notes === undefined) throw new Error(`No ai_sync_notes for HubSpot record ${doc.hubspotId}`)
              notesByRecord[doc.hubspotId] = appendNote(
                notes,
                `  ! Kept your edit of ${field.label}: it was typed in HubSpot while the AI draft was made. The draft shows it after the next sync.`
              )
            }
          }
        }
        await ctx.deps.writer.update(
          generateFieldUpdates(ctx.options.siteUrl, built.drafted, notesByRecord, ctx.now(), { objectTypeId: driver.ref.objectTypeId, hubspotId: driver.ref.id }, fills),
          'Generate AI Draft: draft fields'
        )
        if (kept.length > 0) ctx.log(`  kept ${kept.length} Website Copy edit(s) made during the run: ${kept.join(', ')}`)
        return JSON.stringify({ records: built.drafted.length, copyWritten: written, copyKept: kept })
      }
      case 'copy-backup': {
        const built = summary()
        const fieldsJson = outputs.get('hubspot-fields')
        if (fieldsJson === undefined) throw new Error('The hubspot-fields step output is missing')
        const { written } = parseCopyWriteSummary(fieldsJson)
        // Print mode sends nothing: AI/adopted text is then not in HubSpot, so it is not recorded as tracked.
        const sent = ctx.deps.writer.mode === 'write'
        const docId = driverDocId(driver.ref)
        let ledger = await readCopyLedger(ctx.client, docId)
        const before = ledger
        const at = ctx.now().toISOString()
        let skipped = 0
        for (const doc of built.drafted) {
          for (const field of doc.copy) {
            const entry = copyEntryKey(doc.documentId, field.key)
            if (field.source !== 'hubspot' && (!sent || !written.includes(entry))) {
              skipped++
              continue
            }
            ledger = recordCopyValue(ledger, entry, { text: field.text, source: field.source, at, runId: ctx.runId })
          }
        }
        const changed = ledger !== before
        if (changed && !ctx.options.dryRun) await writeCopyLedger(ctx.client, docId, ledger)
        ctx.log(`  ${ctx.options.dryRun ? 'dry-run: not saved: ' : ''}Website Copy backup ${changed ? 'updated' : 'unchanged'}${skipped > 0 ? ` (${skipped} field(s) not in HubSpot, not tracked)` : ''}`)
        return JSON.stringify({ changed, skipped })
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

function stepRunner(ctx: Ctx, driver: Driver, transition: KeyedTransition, key: string): StepRunner {
  switch (transition) {
    case 'generate':
      return generateSteps(ctx, driver, key)
    case 'publish':
      return publishSteps(ctx, driver)
    case 'unpublish':
      return unpublishSteps(ctx, driver)
  }
}

// ---------------------------------------------------------------------------------------------
// Incremental (Draft Ready / Published): structured fields, then the out-of-date check
// ---------------------------------------------------------------------------------------------

type StructuredResult = {
  written: boolean
  detail: string
  /** The driver's notes after this sync's HubSpot write, when it replaced them (a standalone taken down). */
  driverNotes: string | undefined
}

/** Structured fields onto every existing doc; units excluded in HubSpot off any live page. Failures → Sync Error. */
async function runStructuredSync(ctx: Ctx, driver: Driver): Promise<StructuredResult> {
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
  for (const line of plan.skippedDrafts) ctx.log(`  structured: ${line}`)
  if (isEmptyIncrementalPlan(plan)) return { written: false, detail: 'structured fields already match HubSpot', driverNotes: undefined }

  const dry = ctx.options.dryRun
  if (plan.patches.length > 0) {
    const tx = await commitPatches(ctx.client, plan.patches, dry)
    ctx.log(`  ${dry ? 'dry-run ' : ''}patch transaction ${tx}: ${plan.patches.map((patch) => `${patch.id} [${patch.changed.join(', ')}]`).join('; ')}`)
  }
  if (plan.unpublish.length > 0) {
    const tx = await commitActions(ctx.client, plan.unpublish, dry)
    ctx.log(`  ${dry ? 'dry-run ' : ''}unpublish transaction ${tx}: ${plan.removed.map((doc) => doc.documentId).join(', ')}`)
  }
  ctx.log(`  revalidate: ${incrementalTouchesLivePages(plan) ? await revalidate(ctx) : 'skipped: only drafts changed'}`)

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
  await ctx.deps.writer.update(updates, 'Structured sync')
  const changedFields = [...new Set(plan.patches.flatMap((patch) => patch.changed))]
  const driverUpdate = updates.find((update) => update.objectTypeId === driver.ref.objectTypeId && update.id === driver.ref.id)
  return {
    written: true,
    detail: `patched ${plan.patches.length} doc(s) [${changedFields.join(', ') || '-'}], unpublished ${plan.removed.length}`,
    driverNotes: driverUpdate?.properties.ai_sync_notes,
  }
}

type CopySyncOutcome = { written: boolean; detail: string; copyBlock: string | null }

/**
 * Mirrors the HubSpot Website Copy onto the drafts (and the live docs while the driver is Published), adopts website
 * text into empty, untracked HubSpot fields, and keeps the ledger. Reads the docs again (after the structured sync
 * committed) so the revision guards are current. Failures → Sync Error, like the structured sync.
 */
async function runCopySync(ctx: Ctx, driver: Driver): Promise<CopySyncOutcome> {
  const status = driver.record.sync.website_status
  if (status !== 'published' && status !== 'draft_ready') throw new Error(`The copy mirror runs for Draft Ready / Published drivers, not ${status ?? 'empty'}`)
  const bundle = driver.bundle
  const listings: ListingRecord[] = bundle.kind === 'development' ? bundle.units : [bundle.listing]
  const listingDocs = listings.map((listing) => ({ listing, documentId: resolveDocumentId('listing', listing.id, listing.sync.sanity_id) }))
  const pairs = await fetchPairs(ctx.client, [...(bundle.kind === 'development' ? [driver.documentId] : []), ...listingDocs.map((doc) => doc.documentId)])
  const docs: CopySyncDoc[] = []
  if (bundle.kind === 'development') {
    docs.push({
      hubspotId: bundle.development.id,
      objectTypeId: DEVELOPMENT_OBJECT.objectTypeId,
      record: 'development',
      label: driver.name,
      documentId: driver.documentId,
      pair: pairOf(pairs, driver.documentId),
      bag: bundle.development.copy,
    })
  }
  for (const { listing, documentId } of listingDocs) {
    docs.push({
      hubspotId: listing.id,
      objectTypeId: LISTING_OBJECT.objectTypeId,
      record: 'listing',
      label: bundle.kind === 'development' ? `Unit ${listing.unit.unit_number ?? listing.id}` : driver.name,
      documentId,
      pair: pairOf(pairs, documentId),
      bag: listing.copy,
    })
  }
  const docId = driverDocId(driver.ref)
  const ledger = await readCopyLedger(ctx.client, docId)
  const now = ctx.now()
  const sent = ctx.deps.writer.mode === 'write'
  const plan = planCopySync({ driverStatus: status, docs, ledger, now: now.toISOString(), runId: ctx.runId, adoptionWritesSent: sent })
  const copyBlock = plan.problems.length > 0 ? renderCopyNotAppliedBlock(plan.problems, now) : null
  for (const problem of plan.problems) ctx.log(`  copy not applied: ${problem}`)
  const dry = ctx.options.dryRun
  if (plan.patches.length > 0) {
    const tx = await commitPatches(ctx.client, plan.patches, dry)
    ctx.log(`  ${dry ? 'dry-run ' : ''}copy transaction ${tx}: ${plan.patches.map((patch) => `${patch.id} [${patch.changed.join(', ')}]`).join('; ')}`)
  }
  // Only the pages showing changed live copy: the building page shows its copy and so does every unit page.
  const paths = new Set<string>()
  const developmentSlug = bundle.kind === 'development' ? (pairOf(pairs, driver.documentId).published?.slug ?? null) : null
  for (const changed of plan.liveChanged) {
    if (bundle.kind === 'standalone') {
      if (changed.slug) paths.add(propertyPath(changed.slug))
      continue
    }
    if (developmentSlug === null) continue
    if (changed.record === 'development') {
      paths.add(propertyPath(developmentSlug))
      for (const { documentId } of listingDocs) {
        const unitSlug = pairOf(pairs, documentId).published?.slug
        if (unitSlug) paths.add(unitPath(developmentSlug, unitSlug))
      }
    } else if (changed.slug) {
      paths.add(unitPath(developmentSlug, changed.slug))
    }
  }
  if (plan.liveChanged.length > 0) ctx.log(`  revalidate: ${await revalidatePaths(ctx, [...paths])}`)

  const updates = new Map<string, RecordUpdate>()
  for (const adoption of plan.adoptions) updates.set(adoption.id, { ...adoption, properties: { ...adoption.properties } })
  for (const id of plan.changedRecords) {
    const objectTypeId = bundle.kind === 'development' && id === bundle.development.id ? DEVELOPMENT_OBJECT.objectTypeId : LISTING_OBJECT.objectTypeId
    const existing = updates.get(id)
    if (existing) existing.properties.last_synced_at = now.toISOString()
    else updates.set(id, { objectTypeId, id, properties: { last_synced_at: now.toISOString() } })
  }
  if (updates.size > 0) await ctx.deps.writer.update([...updates.values()], 'Website Copy')
  if (plan.ledgerChanged && !dry) await writeCopyLedger(ctx.client, docId, plan.ledger)
  const adopted = plan.adoptions.reduce((sum, update) => sum + Object.keys(update.properties).length, 0)
  return {
    written: plan.patches.length > 0 || updates.size > 0,
    detail: `copy: patched ${plan.patches.length} doc(s), adopted ${adopted} field(s), ${plan.problems.length} problem(s)`,
    copyBlock,
  }
}

type OutOfDateOutcome = { written: boolean; detail: string; failed: boolean }

/**
 * Compares the bundle's current fingerprint with the stored baseline and brings the driver's flag and notes block
 * in line, writing nothing when HubSpot already shows the result. Never calls the AI, never changes Website
 * Status; a failure is returned (and fails the run), not turned into a Sync Error.
 */
async function runOutOfDateCheck(
  ctx: Ctx,
  driver: Driver,
  options: { full: boolean; driverNotes: string | undefined; copyBlock: string | null }
): Promise<OutOfDateOutcome> {
  const docId = driverDocId(driver.ref)
  const key = driverKey(driver.ref)
  const dry = ctx.options.dryRun
  const at = ctx.now()
  const recordsModified = recordsModifiedOf(driver.bundle)
  const lastCheck = (result: CheckResult, changed: number, message: string | null): LastCheck => ({
    at: at.toISOString(),
    full: options.full,
    recordsModified,
    result,
    changed,
    message,
  })
  const current = { flag: driver.record.sync.website_out_of_date, notes: driver.record.sync.ai_sync_notes }
  const write = async (properties: ReturnType<typeof planOutOfDateWrite>): Promise<boolean> => {
    if (properties === null) return false
    await ctx.deps.writer.update([{ objectTypeId: driver.ref.objectTypeId, id: driver.ref.id, properties }], 'Website out of date')
    return true
  }
  let baseline: Baseline | null = null
  try {
    baseline = await readBaseline(ctx.client, docId)
    if (options.driverNotes === undefined && !copyBlockChanged(current.notes, options.copyBlock) && canSkipRecheck(baseline, recordsModified, options.full)) {
      return { written: false, failed: false, detail: `no record changed since the last check (${baseline?.lastCheck?.result} at ${baseline?.lastCheck?.at})` }
    }
    const input = await ctx.deps.source.loadInput(driver.bundle)
    const fingerprint = ctx.fingerprints.fingerprintBundle(input)
    const decision = decideCheck(baseline, fingerprint, ctx.fingerprints.compareFingerprints)
    if (decision.kind === 'adopt') {
      const flagged = current.flag === true
      ctx.log(`  out-of-date: baseline adopted, not flagged (${decision.because})${flagged ? '; the existing flag stays until Generate AI Draft' : ''}`)
      // Blocks already on the driver stay; a take-down note that replaced the notes gets them back on top.
      const written = await write(planOutOfDateWrite(current, { kind: 'keep' }, options.copyBlock, options.driverNotes))
      if (!dry) {
        await writeBaseline(
          ctx.client,
          docId,
          adoptedBaseline({ driver: key, fingerprint, at: at.toISOString(), runId: ctx.runId, because: decision.because, flagged, lastCheck: lastCheck('adopted', 0, decision.because) })
        )
      }
      return { written, failed: false, detail: `baseline adopted (${decision.because})` }
    }
    const { change } = decision
    const desired = desiredState(change, decision.baseline.flagCarried, at)
    const written = await write(planOutOfDateWrite(current, desired, options.copyBlock, options.driverNotes))
    const result: CheckResult = change.changed.length > 0 ? 'out-of-date' : 'up-to-date'
    if (!dry) await writeBaseline(ctx.client, docId, { ...decision.baseline, lastCheck: lastCheck(result, change.changed.length, null) })
    const summary =
      result === 'out-of-date'
        ? `out of date: ${change.changed.map((entry) => entry.label).join(', ')}; AI would redo: ${change.aiRedo.join(', ') || 'nothing'}; copy may be stale: ${change.copyMayBeStale.join(', ') || 'none'}`
        : decision.baseline.flagCarried
          ? 'no change since the adopted baseline (a carried flag stays until Generate AI Draft)'
          : 'up to date'
    ctx.log(`  out-of-date: ${summary}${written ? ' (HubSpot updated)' : ' (HubSpot already shows it)'}`)
    return { written, failed: false, detail: summary }
  } catch (error) {
    const message = errorMessage(error)
    ctx.log(`  out-of-date check FAILED for ${driver.name} (${hubspotRecordUrl(driver.ref.objectTypeId, driver.ref.id)}): ${message}`)
    ctx.errors.push(`${key} out-of-date check (${hubspotRecordUrl(driver.ref.objectTypeId, driver.ref.id)}): ${message}`)
    if (!dry && baseline !== null) {
      try {
        await writeBaseline(ctx.client, docId, { ...baseline, lastCheck: lastCheck('failed', 0, message.slice(0, 2000)) })
      } catch (saveError) {
        ctx.errors.push(`Could not record the failed check in ${docId}: ${errorMessage(saveError)}`)
      }
    }
    return { written: false, failed: true, detail: `check failed: ${message}` }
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
  ctx.log(`  FAILED ${name ?? driverKey(ref)} (${hubspotUrl}) at ${transition}/${step}: ${message}`)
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
  for (const line of secondary) ctx.log(`  ! ${line}`)
  ctx.errors.push(`${driverKey(ref)} ${transition}/${step} (${hubspotUrl}): ${message}`, ...secondary)
  return message
}

/**
 * `full`: the out-of-date check recomputes even when no bundle record changed since the last check (sweep and
 * one-record runs); a window candidate (full false) skips the recompute then.
 */
async function processDriver(ctx: Ctx, ref: DriverRef, options: { full: boolean }): Promise<BundleReport> {
  const report: BundleReport = { driver: driverKey(ref), name: null, transition: null, outcome: 'skipped', detail: '', stepsRun: [], stepsSkipped: [], outOfDate: null }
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
    const driver: Driver = { ref, bundle, record, name: report.name, documentId }
    ctx.log(`${driverKey(ref)} "${driver.name}": ${transition} (${documentId})`)

    if (transition === 'incremental') {
      step = 'incremental'
      const structured = await runStructuredSync(ctx, driver)
      step = 'copy'
      const copy = await runCopySync(ctx, driver)
      step = 'out-of-date'
      const check = await runOutOfDateCheck(ctx, driver, { full: options.full, driverNotes: structured.driverNotes, copyBlock: copy.copyBlock })
      return {
        ...report,
        outcome: check.failed ? 'failed' : structured.written || copy.written || check.written ? 'completed' : 'no-change',
        detail: `${structured.detail}; ${copy.detail}; out-of-date: ${check.detail}`,
        stepsRun: ['incremental', 'copy', 'out-of-date'],
        outOfDate: check.detail,
      }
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
    const run = stepRunner(ctx, driver, transition, key)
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

type ScanItem = { driver: DriverRef; reason: WorkItem['reason'] | 'sweep'; status: WorkItem['status']; via: string; full: boolean }

function scanPriority(item: ScanItem): number {
  if (item.reason !== 'action') return TRANSITION_PRIORITY.incremental
  const transition = transitionFor(item.status)
  if (transition === null) throw new Error(`Work item ${driverKey(item.driver)} has no action status (${item.status ?? 'empty'})`)
  return TRANSITION_PRIORITY[transition]
}

/** The sweep's drivers for this run: pending ones already on the list get a full check; up to `batch` more join. */
function addSweepItems(queue: ScanItem[], sweep: SweepState, batch: number): void {
  const queued = new Map(queue.map((item) => [driverKey(item.driver), item]))
  let added = 0
  for (const key of sweep.pending) {
    const existing = queued.get(key)
    if (existing) {
      existing.full = true
      continue
    }
    if (added >= batch) continue
    queue.push({ driver: parseDriverKey(key), reason: 'sweep', status: null, via: 'out-of-date sweep', full: true })
    added++
  }
}

export async function runListingSync(options: RunOptions, deps: RunDeps): Promise<RunReport> {
  const now = options.now ?? (() => new Date())
  const startedAt = now()
  const runId = options.runId ?? newRunId(startedAt)
  const ctx: Ctx = {
    options,
    deps,
    client: deps.client ?? createPipelineClient(options.dataset),
    build: deps.build ?? buildDrafts,
    fingerprints: deps.fingerprints ?? LIB_AI_FINGERPRINTS,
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
    sweep: null,
    errors: ctx.errors,
    hubspotRequests: 0,
    hubspotHttpRequests: null,
  }
  deps.log(`Listing sync ${runId} · dataset ${options.dataset}${options.dryRun ? ' · DRY RUN' : ''} · HubSpot ${deps.writer.mode} · links ${options.siteUrl} · ${deps.source.label}`)

  try {
    if (options.target.kind === 'record') {
      const ref = await deps.source.resolveDriver(options.target)
      report.bundles.push(await processDriver(ctx, ref, { full: true }))
    } else {
      const previous = await readScanWatermark(ctx.client)
      report.watermark.previous = previous
      const since = previous ? new Date(Date.parse(previous) - 60 * 60 * 1000).toISOString() : null
      const { items, ignored } = await deps.source.findWork({ modifiedSince: since })
      report.ignored = ignored
      const queue: ScanItem[] = items.map((item) => ({ ...item, full: false }))

      const sweepPlan = planSweep(await readSweepState(ctx.client), startedAt, options.sweep ?? 'auto')
      let sweep: SweepState | null = null
      if (sweepPlan.kind === 'start') {
        sweep = { startedAt: startedAt.toISOString(), completedAt: null, pending: (await deps.source.listCheckDrivers()).map(driverKey) }
        deps.log(`out-of-date sweep started (${sweepPlan.because}): ${sweep.pending.length} Draft Ready / Published driver(s)`)
      } else if (sweepPlan.kind === 'continue') {
        sweep = sweepPlan.state
        deps.log(`out-of-date sweep of ${sweep.startedAt} continues: ${sweep.pending.length} driver(s) pending`)
      }
      if (sweep) addSweepItems(queue, sweep, options.sweepBatch ?? DEFAULT_SWEEP_BATCH)
      report.sweep = {
        plan: sweepPlan.kind,
        startedAt: sweep?.startedAt ?? null,
        pendingBefore: sweep?.pending.length ?? 0,
        checked: 0,
        pendingAfter: sweep?.pending.length ?? 0,
        nextAt: sweepPlan.kind === 'not-due' ? sweepPlan.nextAt : null,
      }

      queue.sort((a, b) => scanPriority(a) - scanPriority(b))
      deps.log(`work: ${queue.length} bundle(s)${since ? ` (changes since ${since})` : ' (first scan: action statuses; the sweep covers the rest)'}; ${ignored.length} ignored`)
      let aiStarted = 0
      let windowDeferred = false
      const checked = new Set<string>()
      for (const item of queue) {
        const key = driverKey(item.driver)
        const isAi = item.reason === 'action' && item.status === 'generate_ai_draft'
        const base: BundleReport = { driver: key, name: null, transition: null, outcome: 'deferred', detail: '', stepsRun: [], stepsSkipped: [], outOfDate: null }
        if (now().getTime() > deadline) {
          report.stoppedEarly = true
          if (item.reason === 'changed') windowDeferred = true
          report.bundles.push({ ...base, detail: 'time budget used up (60% of maxDuration); the next run continues' })
          continue
        }
        if (isAi && aiStarted >= aiLimit) {
          report.bundles.push({ ...base, detail: `AI draft limit per run (${aiLimit}) reached; the next run takes it` })
          continue
        }
        if (isAi) aiStarted++
        const result = await processDriver(ctx, item.driver, { full: item.full })
        report.bundles.push(result)
        if (result.outcome !== 'locked') checked.add(key)
      }
      if (sweep && !options.dryRun) {
        const next = advanceSweep(sweep, checked, now())
        await writeSweepState(ctx.client, next)
        report.sweep.checked = sweep.pending.length - next.pending.length
        report.sweep.pendingAfter = next.pending.length
        if (next.completedAt) deps.log(`out-of-date sweep of ${next.startedAt} complete`)
      }
      if (!windowDeferred && !options.dryRun) {
        await writeScanWatermark(ctx.client, startedAt)
        report.watermark.next = startedAt.toISOString()
      }
    }
  } catch (error) {
    if (error instanceof SimulatedCrashError) throw error
    const message = errorMessage(error)
    ctx.errors.push(`run: ${message}`)
    deps.log(`RUN FAILED: ${message}`)
  }

  report.finishedAt = now().toISOString()
  report.ok = ctx.errors.length === 0
  report.hubspotRequests = deps.writer.requests.length
  report.hubspotHttpRequests = deps.countHubSpotRequests ? deps.countHubSpotRequests() : null
  return report
}

export type { DevelopmentBundle }
