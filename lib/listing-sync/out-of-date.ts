/**
 * "Website Out of Date" (user decision 2026-12-13): pure decisions; run.ts does the I/O.
 *
 * - Generate stores the fingerprint of its exact build input in `pipelineFingerprint.<driverDocId>` (the
 *   baseline, with the time and the Generate idempotency key).
 * - Scans recompute the fingerprint of Draft Ready / Published drivers from metadata (`source.loadInput`, no file
 *   bytes, no AI) and compare it with the baseline. Changes set the driver's `website_out_of_date` and a block on
 *   top of its `ai_sync_notes`; reverted changes clear both. Nothing differs → nothing is written.
 * - No baseline (drafts made before this feature) or an incomparable one (another fingerprint version): the
 *   current fingerprint becomes the baseline, without flagging.
 * - Which drivers: those with a record changed in the scan window, and once an hour a sweep of every Draft Ready /
 *   Published driver (a new Note with photos does not bump the record's hs_lastmodifieddate; checked 2026-12-13).
 */

import {
  compareFingerprints,
  fingerprintBundle,
  FINGERPRINT_VERSION,
  isPieceKind,
  type BundleFingerprint,
  type FingerprintChange,
  type FingerprintPiece,
} from '../ai/fingerprint'
import type { BuildInput } from '../ai/inputs'
import type { ListingBundle } from '../hubspot/bundle'
import { renderOutOfDateBlock, type OutOfDateDesired } from './payloads'

// ---------------------------------------------------------------------------------------------
// The fingerprint contract (lib/ai/fingerprint.ts), injected so checks can use fakes
// ---------------------------------------------------------------------------------------------

export type FingerprintFns = {
  fingerprintBundle: (input: BuildInput) => BundleFingerprint
  compareFingerprints: (stored: BundleFingerprint, current: BundleFingerprint) => FingerprintChange | 'incomparable'
}

export const LIB_AI_FINGERPRINTS: FingerprintFns = { fingerprintBundle, compareFingerprints }

type JsonObject = Record<string, unknown>

function object(value: unknown, context: string): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${context} is not an object`)
  return value as JsonObject
}

function piece(raw: unknown, context: string): FingerprintPiece {
  const o = object(raw, context)
  if (typeof o.label !== 'string') throw new Error(`${context}.label is not a string`)
  if (!isPieceKind(o.kind)) throw new Error(`${context}.kind is not ai, copy or facts`)
  if (typeof o.hash !== 'string') throw new Error(`${context}.hash is not a string`)
  const inputs: Record<string, string | null> = {}
  for (const [name, value] of Object.entries(object(o.inputs, `${context}.inputs`))) {
    if (value !== null && typeof value !== 'string') throw new Error(`${context}.inputs["${name}"] is not a string or null`)
    inputs[name] = value
  }
  return { label: o.label, kind: o.kind, inputs, hash: o.hash }
}

/** A fingerprint read back from JSON (build step output, stored baseline). Only the current version parses. */
export function parseFingerprint(raw: unknown, context: string): BundleFingerprint {
  const o = object(raw, context)
  if (o.version !== FINGERPRINT_VERSION) throw new Error(`${context}.version is ${JSON.stringify(o.version)}, expected ${FINGERPRINT_VERSION}`)
  const pieces: Record<string, FingerprintPiece> = {}
  for (const [key, value] of Object.entries(object(o.pieces, `${context}.pieces`))) pieces[key] = piece(value, `${context}.pieces["${key}"]`)
  return { version: FINGERPRINT_VERSION, pieces }
}

// ---------------------------------------------------------------------------------------------
// The stored baseline (`pipelineFingerprint.<driverDocId>`)
// ---------------------------------------------------------------------------------------------

export type CheckResult = 'up-to-date' | 'out-of-date' | 'adopted' | 'failed'

export type LastCheck = {
  at: string
  /** A sweep or one-record run (compared even when no record looked changed). */
  full: boolean
  /** `<objectTypeId>/<id>` → hs_lastmodifieddate of every bundle record at that check. */
  recordsModified: Record<string, string>
  result: CheckResult
  changed: number
  message: string | null
}

export type Baseline = {
  /** `<objectTypeId>/<id>` of the driver. */
  driver: string
  /** Version of the stored fingerprint; another than FINGERPRINT_VERSION (after an upgrade) is incomparable. */
  version: number
  fingerprintJson: string
  /** When the baseline input was read: Generate's input load, or the adopting check. */
  baselineAt: string
  source: 'generate' | 'adopted'
  /** The Generate idempotency key that made it (null when adopted). */
  key: string | null
  runId: string
  /** Why it was adopted; null after Generate. */
  adoptedBecause: string | null
  /** The driver was already flagged when the baseline was adopted: that flag stays until Generate. */
  flagCarried: boolean
  lastCheck: LastCheck | null
}

export function generateBaseline(input: {
  driver: string
  fingerprint: BundleFingerprint
  inputLoadedAt: string
  key: string
  runId: string
}): Baseline {
  return {
    driver: input.driver,
    version: input.fingerprint.version,
    fingerprintJson: JSON.stringify(input.fingerprint),
    baselineAt: input.inputLoadedAt,
    source: 'generate',
    key: input.key,
    runId: input.runId,
    adoptedBecause: null,
    flagCarried: false,
    lastCheck: null,
  }
}

export function adoptedBaseline(input: {
  driver: string
  fingerprint: BundleFingerprint
  at: string
  runId: string
  because: string
  flagged: boolean
  lastCheck: LastCheck
}): Baseline {
  return {
    driver: input.driver,
    version: input.fingerprint.version,
    fingerprintJson: JSON.stringify(input.fingerprint),
    baselineAt: input.at,
    source: 'adopted',
    key: null,
    runId: input.runId,
    adoptedBecause: input.because,
    flagCarried: input.flagged,
    lastCheck: input.lastCheck,
  }
}

// ---------------------------------------------------------------------------------------------
// One check
// ---------------------------------------------------------------------------------------------

/** `<objectTypeId>/<id>` → hs_lastmodifieddate for the driver and every unit of the bundle. */
export function recordsModifiedOf(bundle: ListingBundle): Record<string, string> {
  const records = bundle.kind === 'development' ? [bundle.development, ...bundle.units] : [bundle.listing]
  return Object.fromEntries(records.map((record) => [`${record.objectTypeId}/${record.id}`, record.updatedAt]))
}

export function sameRecordsModified(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => b[key] === a[key])
}

/**
 * A window check skips the recompute (and its HubSpot reads) when no bundle record changed since the last check,
 * whatever that check found. Full checks (the hourly sweep, a one-record run) always recompute.
 */
export function canSkipRecheck(baseline: Baseline | null, recordsModified: Record<string, string>, full: boolean): boolean {
  return !full && baseline !== null && baseline.lastCheck !== null && sameRecordsModified(baseline.lastCheck.recordsModified, recordsModified)
}

export type CheckDecision = { kind: 'adopt'; because: string } | { kind: 'compare'; baseline: Baseline; change: FingerprintChange }

export function decideCheck(baseline: Baseline | null, current: BundleFingerprint, compare: FingerprintFns['compareFingerprints']): CheckDecision {
  if (baseline === null) return { kind: 'adopt', because: 'no stored fingerprint (drafts made before the out-of-date check)' }
  // The contract types a fingerprint with the current version only, so another stored version is not parsed.
  if (baseline.version !== FINGERPRINT_VERSION) {
    return { kind: 'adopt', because: `incomparable: the stored fingerprint is version ${baseline.version}, the current one ${FINGERPRINT_VERSION}` }
  }
  const result = compare(parseFingerprint(JSON.parse(baseline.fingerprintJson), `${baseline.driver} stored fingerprint`), current)
  if (result === 'incomparable') return { kind: 'adopt', because: 'incomparable (compareFingerprints)' }
  return { kind: 'compare', baseline, change: result }
}

export function desiredState(change: FingerprintChange, flagCarried: boolean, at: Date): OutOfDateDesired {
  if (change.changed.length > 0) return { kind: 'flag', block: renderOutOfDateBlock(change, at) }
  return flagCarried ? { kind: 'keep' } : { kind: 'clear' }
}

// ---------------------------------------------------------------------------------------------
// Hourly sweep (`pipelineState.outOfDateSweep`)
// ---------------------------------------------------------------------------------------------

export const SWEEP_INTERVAL_MS = 60 * 60 * 1000
/** Drivers fully checked per scheduled run while a sweep is pending (spreads the HubSpot reads over runs). */
export const DEFAULT_SWEEP_BATCH = 5

/** A sweep: when it started, the drivers (`<objectTypeId>/<id>`) still to check, and when it finished. */
export type SweepState = { startedAt: string; completedAt: string | null; pending: string[] }

/** auto: start one an hour after the last one started; force: start one now (CLI `--sweep`); off: none. */
export type SweepMode = 'auto' | 'force' | 'off'

export type SweepPlan =
  | { kind: 'off' }
  | { kind: 'not-due'; nextAt: string }
  | { kind: 'continue'; state: SweepState }
  | { kind: 'start'; because: string }

export function planSweep(state: SweepState | null, now: Date, mode: SweepMode): SweepPlan {
  if (mode === 'off') return { kind: 'off' }
  if (mode === 'force') return { kind: 'start', because: 'forced' }
  if (state === null) return { kind: 'start', because: 'no sweep yet' }
  if (state.completedAt === null) return { kind: 'continue', state }
  const nextAt = Date.parse(state.startedAt) + SWEEP_INTERVAL_MS
  if (now.getTime() >= nextAt) return { kind: 'start', because: `the last sweep started ${state.startedAt}` }
  return { kind: 'not-due', nextAt: new Date(nextAt).toISOString() }
}

/** After a run: drivers checked in it (any outcome except deferred or locked) leave the pending list. */
export function advanceSweep(state: SweepState, checked: ReadonlySet<string>, now: Date): SweepState {
  const pending = state.pending.filter((key) => !checked.has(key))
  return { startedAt: state.startedAt, pending, completedAt: pending.length === 0 ? now.toISOString() : null }
}
