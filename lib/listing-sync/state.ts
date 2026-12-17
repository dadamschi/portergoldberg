/**
 * Private sync bookkeeping in the target dataset (dotted ids are never returned to unauthenticated reads):
 * - `pipelineLock.<id>`: per-record lock. Create → 409 means another run holds it; a lock past its expiry
 *   is taken over with `ifRevisionId`, so only one run wins.
 * - `pipelineState.<id>`: idempotency key + finished steps of the current transition.
 * - `pipelineState.scan`: when the last complete incremental scan started (the scan window).
 */

import { ClientError, type SanityClient } from '@sanity/client'
import { isStepName, type KeyedTransition, type PipelineState, type StepName, type StepRecord } from './transitions'

export const LOCK_TYPE = 'pipelineLock'
export const STATE_TYPE = 'pipelineState'
export const SCAN_STATE_ID = 'pipelineState.scan'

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
  client: SanityClient,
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
export async function releaseLock(client: SanityClient, driverDocId: string, runId: string): Promise<void> {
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

export async function readState(client: SanityClient, driverDocId: string): Promise<PipelineState | null> {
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

export async function writeState(client: SanityClient, driverDocId: string, state: PipelineState): Promise<void> {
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

export async function readScanWatermark(client: SanityClient): Promise<string | null> {
  const doc = await client.fetch<{ lastIncrementalScanAt: string | null } | null>(`*[_id == $id][0]{lastIncrementalScanAt}`, { id: SCAN_STATE_ID })
  if (!doc || doc.lastIncrementalScanAt === null) return null
  if (Number.isNaN(Date.parse(doc.lastIncrementalScanAt))) throw new Error(`${SCAN_STATE_ID}.lastIncrementalScanAt is not a date`)
  return doc.lastIncrementalScanAt
}

export async function writeScanWatermark(client: SanityClient, at: Date): Promise<void> {
  await client.createOrReplace({ _id: SCAN_STATE_ID, _type: 'pipelineScanState', lastIncrementalScanAt: at.toISOString() })
}
