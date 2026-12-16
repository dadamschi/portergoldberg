/**
 * Website Copy mirror (user decision 2026-12-16). Pure: run.ts does the I/O; scripts/pipeline/check-sync.ts tests it.
 *
 * The HubSpot Website Copy fields are the source of truth. On every incremental sync of a Draft Ready or Published
 * driver:
 * - Published driver: valid HubSpot copy that differs from Sanity is set on the live doc AND the draft (if any).
 *   Draft Ready driver: on the draft only (the live page changes only through Publish to Website).
 * - An empty HubSpot field never clears website text.
 * - Copy that does not parse (too long, a finishes line out of format) is not applied: the live text stays, and
 *   the problem goes into the driver's "Copy not applied" notes block (which also sets Website Out of Date).
 * - Adoption (one time): HubSpot empty, no `pipelineCopy` entry, and the website has valid text → that text is
 *   written into the empty HubSpot field (the only incremental HubSpot copy write) and recorded as `adopted`.
 * - `pipelineCopy.<driverDocId>` keeps, per document and field, the hash and source of the text the pipeline
 *   last saw or wrote, and the last COPY_HISTORY_LIMIT values (a private backup; scripts/pipeline/copy-history.ts).
 */

import {
  copyEntryKey,
  copyFieldsFor,
  copyHash,
  formatCopyValue,
  parseCopyField,
  rawCopyOf,
  sameCopyValue,
  sanityCopyFields,
  sanityCopyValue,
  type CopyBag,
  type CopyFieldKey,
  type CopyRecordKind,
  type CopySource,
  type CopyValue,
  type SanityCopy,
} from '../ai/copy-fields'
import type { CopyProperty } from '../hubspot/listing-properties'
import type { RecordUpdate, SyncObjectTypeId } from './payloads'
import type { DocPair, DocPatch, SyncDoc } from './transitions'

// ---------------------------------------------------------------------------------------------
// The ledger (`pipelineCopy.<driverDocId>`)
// ---------------------------------------------------------------------------------------------

export type CopyEntry = { hash: string; source: CopySource; at: string }
export type CopyHistoryItem = { at: string; source: CopySource; runId: string; value: string }
/** Keys: `copyEntryKey(documentId, field)`. */
export type CopyLedger = { entries: Record<string, CopyEntry>; history: Record<string, CopyHistoryItem[]> }

export const COPY_HISTORY_LIMIT = 10

export function emptyCopyLedger(): CopyLedger {
  return { entries: {}, history: {} }
}

export function isCopySource(value: unknown): value is CopySource {
  return value === 'ai' || value === 'hubspot' || value === 'adopted'
}

/**
 * Records a value: the entry takes the new hash and source; the history gets the value when its hash differs from
 * the entry's (an unchanged value is not repeated). Returns a new ledger.
 */
export function recordCopyValue(
  ledger: CopyLedger,
  key: string,
  value: { text: string; source: CopySource; at: string; runId: string }
): CopyLedger {
  const hash = copyHash(value.text)
  const entry = ledger.entries[key]
  if (entry?.hash === hash) return ledger
  const history = [...(ledger.history[key] ?? []), { at: value.at, source: value.source, runId: value.runId, value: value.text }].slice(-COPY_HISTORY_LIMIT)
  return {
    entries: { ...ledger.entries, [key]: { hash, source: value.source, at: value.at } },
    history: { ...ledger.history, [key]: history },
  }
}

/** The entry keys a ledger tracks (Generate's `copyEntries`). */
export function trackedCopyEntries(ledger: CopyLedger): Set<string> {
  return new Set(Object.keys(ledger.entries))
}

// ---------------------------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------------------------

/** The only Sanity fields the copy mirror patches, per type (on live docs while the driver is Published). */
export const INCREMENTAL_COPY_FIELDS = {
  development: ['headline', 'architectureNarrative', 'finishPackages', 'seo'],
  listing: ['description', 'seo'],
} as const satisfies Record<CopyRecordKind, readonly string[]>

export type CopySyncDoc = {
  hubspotId: string
  objectTypeId: SyncObjectTypeId
  record: CopyRecordKind
  /** "Unit 2N" / the building address: prefixes problems. */
  label: string
  documentId: string
  pair: DocPair
  bag: CopyBag
}

export type CopySyncInput = {
  driverStatus: 'published' | 'draft_ready'
  docs: CopySyncDoc[]
  ledger: CopyLedger
  now: string
  runId: string
  /**
   * Whether the adoption writes will really reach HubSpot (write mode). In print mode they are only printed, so the
   * ledger does not record them as tracked (a later run adopts again instead of treating the field as cleared).
   */
  adoptionWritesSent: boolean
}

export type CopySyncPlan = {
  /** Copy-only patches, with revision guards (live doc and draft). */
  patches: DocPatch[]
  /** Documents whose PUBLISHED version changed (their pages are revalidated). */
  liveChanged: { hubspotId: string; documentId: string; record: CopyRecordKind; slug: string | null }[]
  /** HubSpot records with any doc patched (they get last_synced_at). */
  changedRecords: string[]
  /** Adoption writes: website text into EMPTY HubSpot copy fields. Nothing else. */
  adoptions: RecordUpdate[]
  /** "Copy not applied" lines (field, line, what to fix). */
  problems: string[]
  /** The ledger after this sync; `ledgerChanged` false when nothing new was seen. */
  ledger: CopyLedger
  ledgerChanged: boolean
}

function sanityCopyOf(doc: SyncDoc): SanityCopy {
  return {
    headline: doc.headline,
    architectureNarrative: doc.architectureNarrative,
    finishPackages: doc.finishPackages,
    seoTitle: doc.seoTitle,
    seoDescription: doc.seoDescription,
    description: doc.description,
  }
}

function assertCopyPatch(record: CopyRecordKind, fields: Record<string, unknown>): void {
  const allowed: readonly string[] = INCREMENTAL_COPY_FIELDS[record]
  for (const field of Object.keys(fields)) {
    if (!allowed.includes(field)) throw new Error(`The copy mirror refuses to patch "${field}" on a ${record}: Website Copy fields only`)
  }
}

/** Which docs mirror HubSpot copy: live + draft for a Published driver, the draft only for Draft Ready. */
function mirrorTargets(pair: DocPair, driverStatus: CopySyncInput['driverStatus']): SyncDoc[] {
  if (driverStatus === 'published') return [pair.published, pair.draft].filter((doc): doc is SyncDoc => doc !== null)
  return pair.draft ? [pair.draft] : []
}

/**
 * Where adoption reads the website text: for a Published driver the live doc (an unpublished draft's text must not
 * reach the live page through HubSpot), for Draft Ready the draft, else the live doc.
 */
function adoptionSource(pair: DocPair, driverStatus: CopySyncInput['driverStatus']): SyncDoc | null {
  return driverStatus === 'published' ? (pair.published ?? pair.draft) : (pair.draft ?? pair.published)
}

export function planCopySync(input: CopySyncInput): CopySyncPlan {
  const plan: CopySyncPlan = { patches: [], liveChanged: [], changedRecords: [], adoptions: [], problems: [], ledger: input.ledger, ledgerChanged: false }
  for (const doc of input.docs) {
    if (doc.pair.published === null && doc.pair.draft === null) continue
    const targets = mirrorTargets(doc.pair, input.driverStatus)
    const changes = new Map<SyncDoc, Partial<Record<CopyFieldKey, CopyValue>>>()
    const adopted: Partial<Record<CopyProperty, string>> = {}
    for (const def of copyFieldsFor(doc.record)) {
      const entryKey = copyEntryKey(doc.documentId, def.key)
      const parsed = parseCopyField(def, rawCopyOf(def, doc.bag))
      if (parsed === null) {
        // Empty in HubSpot: never clears the website. Adopt the website text once, when the pipeline never tracked it.
        if (plan.ledger.entries[entryKey] !== undefined) continue
        const source = adoptionSource(doc.pair, input.driverStatus)
        const website = source ? sanityCopyValue(def, sanityCopyOf(source)) : null
        if (website === null) continue
        const text = formatCopyValue(def, website)
        const check = parseCopyField(def, text)
        if (check === null || !check.ok) continue
        adopted[def.property] = text
        if (input.adoptionWritesSent) plan.ledger = recordCopyValue(plan.ledger, entryKey, { text, source: 'adopted', at: input.now, runId: input.runId })
        continue
      }
      if (!parsed.ok) {
        plan.problems.push(...parsed.problems.map((problem) => `${doc.label}: ${problem}`))
        continue
      }
      const text = formatCopyValue(def, parsed.value)
      const entry = plan.ledger.entries[entryKey]
      if (entry?.hash !== copyHash(text)) plan.ledger = recordCopyValue(plan.ledger, entryKey, { text, source: 'hubspot', at: input.now, runId: input.runId })
      for (const target of targets) {
        const have = sanityCopyValue(def, sanityCopyOf(target))
        if (have !== null && sameCopyValue(def, have, parsed.value)) continue
        const values = changes.get(target) ?? {}
        values[def.key] = parsed.value
        changes.set(target, values)
      }
    }
    if (Object.keys(adopted).length > 0) plan.adoptions.push({ objectTypeId: doc.objectTypeId, id: doc.hubspotId, properties: adopted })
    for (const [target, values] of changes) {
      const fields = sanityCopyFields(doc.record, values, sanityCopyOf(target))
      assertCopyPatch(doc.record, fields)
      plan.patches.push({ id: target._id, rev: target._rev, operations: { set: fields }, changed: Object.keys(fields) })
      if (target === doc.pair.published) plan.liveChanged.push({ hubspotId: doc.hubspotId, documentId: doc.documentId, record: doc.record, slug: target.slug })
      if (!plan.changedRecords.includes(doc.hubspotId)) plan.changedRecords.push(doc.hubspotId)
    }
  }
  plan.ledgerChanged = plan.ledger !== input.ledger
  return plan
}
