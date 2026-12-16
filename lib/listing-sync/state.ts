/**
 * Private sync bookkeeping in the target dataset (dotted ids are never returned to unauthenticated reads):
 * - `pipelineLock.<id>`: per-record lock. Create → 409 means another run holds it; a lock past its expiry
 *   is taken over with `ifRevisionId`, so only one run wins.
 * - `pipelineState.<id>`: idempotency key + finished steps of the current transition.
 * - `pipelineState.scan`: when the last complete incremental scan started (the scan window).
 * - `pipelineFingerprint.<id>`: the out-of-date baseline (fingerprint, time, Generate key) and the last check.
 * - `pipelineState.outOfDateSweep`: the hourly out-of-date sweep (start, pending drivers, end).
 * - `pipelineCopy.<id>`: the Website Copy ledger (hash + source per document and field, last 10 values).
 */

import { ClientError } from '@sanity/client'
import { emptyCopyLedger, isCopySource, type CopyLedger } from './copy-sync'
import type { Baseline, CheckResult, LastCheck, SweepState } from './out-of-date'
import type { SyncClient } from './sanity'
import { isStepName, type KeyedTransition, type PipelineState, type StepName, type StepRecord } from './transitions'

export const LOCK_TYPE = 'pipelineLock'
export const STATE_TYPE = 'pipelineState'
export const SCAN_STATE_ID = 'pipelineState.scan'
export const FINGERPRINT_TYPE = 'pipelineFingerprint'
export const SWEEP_STATE_ID = 'pipelineState.outOfDateSweep'

export function lockId(driverDocId: string): string {
  return `pipelineLock.${driverDocId}`
}

export function stateId(driverDocId: string): string {
  return `pipelineState.${driverDocId}`
}

function isConflict(error: unknown): boolean {
  return error instanceof ClientError && error.statusCode === 409
}

type LockDoc = { _id: string; _rev: string; runId: string; acquiredAt: string; expiresAt: string }

export type LockResult =
  | { acquired: true; takenOverFrom: string | null }
  | { acquired: false; heldBy: string; since: string; expiresAt: string }

export async function acquireLock(
  client: SyncClient,
  driverDocId: string,
  options: { runId: string; now: Date; staleAfterMs: number }
): Promise<LockResult> {
  const id = lockId(driverDocId)
  const fields = {
    runId: options.runId,
    acquiredAt: options.now.toISOString(),
    expiresAt: new Date(options.now.getTime() + options.staleAfterMs).toISOString(),
  }
  try {
    await client.create({ _id: id, _type: LOCK_TYPE, ...fields })
    return { acquired: true, takenOverFrom: null }
  } catch (error) {
    if (!isConflict(error)) throw error
  }
  const existing = await client.fetch<LockDoc | null>(`*[_id == $id][0]{_id, _rev, runId, acquiredAt, expiresAt}`, { id })
  if (!existing) {
    // Released between our create and read: try once more, and let a second conflict surface as "locked".
    try {
      await client.create({ _id: id, _type: LOCK_TYPE, ...fields })
      return { acquired: true, takenOverFrom: null }
    } catch (error) {
      if (!isConflict(error)) throw error
      return { acquired: false, heldBy: 'another run', since: options.now.toISOString(), expiresAt: fields.expiresAt }
    }
  }
  if (Date.parse(existing.expiresAt) > options.now.getTime()) {
    return { acquired: false, heldBy: existing.runId, since: existing.acquiredAt, expiresAt: existing.expiresAt }
  }
  try {
    await client.patch(id).ifRevisionId(existing._rev).set(fields).commit()
    return { acquired: true, takenOverFrom: existing.runId }
  } catch (error) {
    if (!isConflict(error)) throw error
    return { acquired: false, heldBy: 'another run (took over the stale lock first)', since: existing.acquiredAt, expiresAt: existing.expiresAt }
  }
}

/** Deletes the lock if this run still holds it. */
export async function releaseLock(client: SyncClient, driverDocId: string, runId: string): Promise<void> {
  const id = lockId(driverDocId)
  const existing = await client.fetch<LockDoc | null>(`*[_id == $id][0]{_id, _rev, runId, acquiredAt, expiresAt}`, { id })
  if (!existing || existing.runId !== runId) return
  await client.delete(id)
}

// ---------------------------------------------------------------------------------------------
// Pipeline state
// ---------------------------------------------------------------------------------------------

type StateDoc = {
  _id: string
  key: string
  transition: string
  runId: string
  startedAt: string
  completedAt: string | null
  stepsJson: string
  failedJson: string | null
}

function parseSteps(json: string, id: string): Partial<Record<StepName, StepRecord>> {
  const raw: unknown = JSON.parse(json)
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(`${id}.stepsJson is not an object`)
  const steps: Partial<Record<StepName, StepRecord>> = {}
  for (const [name, value] of Object.entries(raw)) {
    if (!isStepName(name)) throw new Error(`${id}.stepsJson has unknown step "${name}" (an older engine version?): delete ${id} and rerun`)
    if (typeof value !== 'object' || value === null) throw new Error(`${id}.stepsJson.${name} is not an object`)
    const record = value as Record<string, unknown>
    if (typeof record.doneAt !== 'string' || typeof record.output !== 'string') throw new Error(`${id}.stepsJson.${name} is malformed`)
    steps[name] = { doneAt: record.doneAt, output: record.output }
  }
  return steps
}

function parseFailed(json: string | null, id: string): PipelineState['failed'] {
  if (json === null) return null
  const raw: unknown = JSON.parse(json)
  if (typeof raw !== 'object' || raw === null) throw new Error(`${id}.failedJson is not an object`)
  const record = raw as Record<string, unknown>
  if (typeof record.step !== 'string' || typeof record.message !== 'string' || typeof record.at !== 'string' || typeof record.runId !== 'string') {
    throw new Error(`${id}.failedJson is malformed`)
  }
  return { step: record.step, message: record.message, at: record.at, runId: record.runId }
}

function isKeyedTransition(value: string): value is KeyedTransition {
  return value === 'generate' || value === 'publish' || value === 'unpublish'
}

export async function readState(client: SyncClient, driverDocId: string): Promise<PipelineState | null> {
  const id = stateId(driverDocId)
  const doc = await client.fetch<StateDoc | null>(
    `*[_id == $id][0]{_id, key, transition, runId, startedAt, completedAt, stepsJson, failedJson}`,
    { id }
  )
  if (!doc) return null
  if (!isKeyedTransition(doc.transition)) throw new Error(`${id} has unknown transition "${doc.transition}"`)
  return {
    key: doc.key,
    transition: doc.transition,
    runId: doc.runId,
    startedAt: doc.startedAt,
    completedAt: doc.completedAt,
    steps: parseSteps(doc.stepsJson, id),
    failed: parseFailed(doc.failedJson, id),
  }
}

export async function writeState(client: SyncClient, driverDocId: string, state: PipelineState): Promise<void> {
  await client.createOrReplace({
    _id: stateId(driverDocId),
    _type: STATE_TYPE,
    key: state.key,
    transition: state.transition,
    runId: state.runId,
    startedAt: state.startedAt,
    completedAt: state.completedAt,
    stepsJson: JSON.stringify(state.steps),
    failedJson: state.failed ? JSON.stringify(state.failed) : null,
  })
}

// ---------------------------------------------------------------------------------------------
// Scan watermark
// ---------------------------------------------------------------------------------------------

export async function readScanWatermark(client: SyncClient): Promise<string | null> {
  const doc = await client.fetch<{ lastIncrementalScanAt: string | null } | null>(`*[_id == $id][0]{lastIncrementalScanAt}`, { id: SCAN_STATE_ID })
  if (!doc || doc.lastIncrementalScanAt === null) return null
  if (Number.isNaN(Date.parse(doc.lastIncrementalScanAt))) throw new Error(`${SCAN_STATE_ID}.lastIncrementalScanAt is not a date`)
  return doc.lastIncrementalScanAt
}

export async function writeScanWatermark(client: SyncClient, at: Date): Promise<void> {
  await client.createOrReplace({ _id: SCAN_STATE_ID, _type: 'pipelineScanState', lastIncrementalScanAt: at.toISOString() })
}

// ---------------------------------------------------------------------------------------------
// Out-of-date baseline
// ---------------------------------------------------------------------------------------------

export function fingerprintId(driverDocId: string): string {
  return `pipelineFingerprint.${driverDocId}`
}

type BaselineDoc = {
  _id: string
  driver: string
  version: number
  fingerprintJson: string
  baselineAt: string
  source: string
  key: string | null
  runId: string
  adoptedBecause: string | null
  flagCarried: boolean
  lastCheckJson: string | null
}

const CHECK_RESULTS: readonly CheckResult[] = ['up-to-date', 'out-of-date', 'adopted', 'failed']

function isCheckResult(value: unknown): value is CheckResult {
  return typeof value === 'string' && (CHECK_RESULTS as readonly string[]).includes(value)
}

function parseLastCheck(json: string | null, id: string): LastCheck | null {
  if (json === null) return null
  const raw: unknown = JSON.parse(json)
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(`${id}.lastCheckJson is not an object`)
  const o = raw as Record<string, unknown>
  const modified = o.recordsModified
  if (typeof modified !== 'object' || modified === null || Array.isArray(modified)) throw new Error(`${id}.lastCheckJson.recordsModified is not an object`)
  const recordsModified: Record<string, string> = {}
  for (const [key, value] of Object.entries(modified)) {
    if (typeof value !== 'string') throw new Error(`${id}.lastCheckJson.recordsModified["${key}"] is not a string`)
    recordsModified[key] = value
  }
  if (typeof o.at !== 'string' || typeof o.full !== 'boolean' || !isCheckResult(o.result) || typeof o.changed !== 'number') {
    throw new Error(`${id}.lastCheckJson is malformed`)
  }
  if (o.message !== null && typeof o.message !== 'string') throw new Error(`${id}.lastCheckJson.message is not a string or null`)
  return { at: o.at, full: o.full, recordsModified, result: o.result, changed: o.changed, message: o.message }
}

export async function readBaseline(client: SyncClient, driverDocId: string): Promise<Baseline | null> {
  const id = fingerprintId(driverDocId)
  const doc = await client.fetch<BaselineDoc | null>(
    `*[_id == $id][0]{_id, driver, version, fingerprintJson, baselineAt, source, key, runId, adoptedBecause, flagCarried, lastCheckJson}`,
    { id }
  )
  if (!doc) return null
  if (doc.source !== 'generate' && doc.source !== 'adopted') throw new Error(`${id}.source "${doc.source}" is not generate or adopted`)
  if (typeof doc.version !== 'number' || typeof doc.fingerprintJson !== 'string' || typeof doc.flagCarried !== 'boolean') {
    throw new Error(`${id} is malformed: delete it and the next check adopts a new baseline`)
  }
  return {
    driver: doc.driver,
    version: doc.version,
    fingerprintJson: doc.fingerprintJson,
    baselineAt: doc.baselineAt,
    source: doc.source,
    key: doc.key,
    runId: doc.runId,
    adoptedBecause: doc.adoptedBecause,
    flagCarried: doc.flagCarried,
    lastCheck: parseLastCheck(doc.lastCheckJson, id),
  }
}

export async function writeBaseline(client: SyncClient, driverDocId: string, baseline: Baseline): Promise<void> {
  await client.createOrReplace({
    _id: fingerprintId(driverDocId),
    _type: FINGERPRINT_TYPE,
    driver: baseline.driver,
    version: baseline.version,
    fingerprintJson: baseline.fingerprintJson,
    baselineAt: baseline.baselineAt,
    source: baseline.source,
    key: baseline.key,
    runId: baseline.runId,
    adoptedBecause: baseline.adoptedBecause,
    flagCarried: baseline.flagCarried,
    lastCheckJson: baseline.lastCheck ? JSON.stringify(baseline.lastCheck) : null,
  })
}

// ---------------------------------------------------------------------------------------------
// Out-of-date sweep
// ---------------------------------------------------------------------------------------------

type SweepDoc = { startedAt: string; completedAt: string | null; pendingJson: string }

export async function readSweepState(client: SyncClient): Promise<SweepState | null> {
  const doc = await client.fetch<SweepDoc | null>(`*[_id == $id][0]{startedAt, completedAt, pendingJson}`, { id: SWEEP_STATE_ID })
  if (!doc) return null
  if (typeof doc.startedAt !== 'string' || Number.isNaN(Date.parse(doc.startedAt))) throw new Error(`${SWEEP_STATE_ID}.startedAt is not a date`)
  if (doc.completedAt !== null && (typeof doc.completedAt !== 'string' || Number.isNaN(Date.parse(doc.completedAt)))) {
    throw new Error(`${SWEEP_STATE_ID}.completedAt is not a date`)
  }
  const pending: unknown = JSON.parse(doc.pendingJson)
  if (!Array.isArray(pending) || pending.some((key) => typeof key !== 'string')) throw new Error(`${SWEEP_STATE_ID}.pendingJson is not a list of driver keys`)
  return { startedAt: doc.startedAt, completedAt: doc.completedAt, pending: pending.map(String) }
}

export async function writeSweepState(client: SyncClient, state: SweepState): Promise<void> {
  await client.createOrReplace({
    _id: SWEEP_STATE_ID,
    _type: 'pipelineSweepState',
    startedAt: state.startedAt,
    completedAt: state.completedAt,
    pendingJson: JSON.stringify(state.pending),
  })
}

// ---------------------------------------------------------------------------------------------
// Website Copy ledger (`pipelineCopy.<driverDocId>`): entries + last values per document and field
// ---------------------------------------------------------------------------------------------

export const COPY_LEDGER_TYPE = 'pipelineCopy'

export function copyLedgerId(driverDocId: string): string {
  return `pipelineCopy.${driverDocId}`
}

function parseCopyEntries(json: string, id: string): CopyLedger['entries'] {
  const raw: unknown = JSON.parse(json)
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(`${id}.entriesJson is not an object`)
  const entries: CopyLedger['entries'] = {}
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== 'object' || value === null) throw new Error(`${id}.entriesJson["${key}"] is not an object`)
    const o = value as Record<string, unknown>
    if (typeof o.hash !== 'string' || !isCopySource(o.source) || typeof o.at !== 'string') throw new Error(`${id}.entriesJson["${key}"] is malformed`)
    entries[key] = { hash: o.hash, source: o.source, at: o.at }
  }
  return entries
}

function parseCopyHistory(json: string, id: string): CopyLedger['history'] {
  const raw: unknown = JSON.parse(json)
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(`${id}.historyJson is not an object`)
  const history: CopyLedger['history'] = {}
  for (const [key, list] of Object.entries(raw)) {
    if (!Array.isArray(list)) throw new Error(`${id}.historyJson["${key}"] is not a list`)
    history[key] = list.map((value, index) => {
      if (typeof value !== 'object' || value === null) throw new Error(`${id}.historyJson["${key}"][${index}] is not an object`)
      const o = value as Record<string, unknown>
      if (typeof o.at !== 'string' || !isCopySource(o.source) || typeof o.runId !== 'string' || typeof o.value !== 'string') {
        throw new Error(`${id}.historyJson["${key}"][${index}] is malformed`)
      }
      return { at: o.at, source: o.source, runId: o.runId, value: o.value }
    })
  }
  return history
}

export async function readCopyLedger(client: SyncClient, driverDocId: string): Promise<CopyLedger> {
  const id = copyLedgerId(driverDocId)
  const doc = await client.fetch<{ entriesJson: string; historyJson: string } | null>(`*[_id == $id][0]{entriesJson, historyJson}`, { id })
  if (!doc) return emptyCopyLedger()
  if (typeof doc.entriesJson !== 'string' || typeof doc.historyJson !== 'string') throw new Error(`${id} is malformed`)
  return { entries: parseCopyEntries(doc.entriesJson, id), history: parseCopyHistory(doc.historyJson, id) }
}

export async function writeCopyLedger(client: SyncClient, driverDocId: string, ledger: CopyLedger): Promise<void> {
  await client.createOrReplace({
    _id: copyLedgerId(driverDocId),
    _type: COPY_LEDGER_TYPE,
    entriesJson: JSON.stringify(ledger.entries),
    historyJson: JSON.stringify(ledger.history),
  })
}
