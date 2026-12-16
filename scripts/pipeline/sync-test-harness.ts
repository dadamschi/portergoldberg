/**
 * In-memory stand-ins for whole listing-sync runs in scripts/pipeline/check-sync.ts (no HubSpot, Sanity or
 * model calls): a Sanity client with the few queries the sync sends, a HubSpot source over editable records
 * that applies the run's (printed) writes back like HubSpot would, a fake AI build, and fake fingerprints.
 */

import { ClientError, type Action, type PatchOperations } from '@sanity/client'
import type { CopyBag } from '../../lib/ai/copy-fields'
import { FINGERPRINT_VERSION, type BundleFingerprint, type FingerprintChange, type FingerprintPiece, type PieceKind } from '../../lib/ai/fingerprint'
import type { BuildInput } from '../../lib/ai/inputs'
import type { BuildOptions, BuildResult, CopyOutcome, DocumentOutcome } from '../../lib/ai/property-builder'
import type { ListingBundle } from '../../lib/hubspot/bundle'
import type { DevelopmentCopyProperties, ListingCopyProperties, WebsiteStatus } from '../../lib/hubspot/listing-properties'
import type { DevelopmentRecord, ListingRecord, WebsiteStatusChange } from '../../lib/hubspot/records'
import { createHubSpotWriter, type HubSpotWriter } from '../../lib/listing-sync/hubspot-writer'
import type { FingerprintFns } from '../../lib/listing-sync/out-of-date'
import { runListingSync, type RunOptions, type RunReport, type RunTarget } from '../../lib/listing-sync/run'
import type { SyncClient, SyncDocument, SyncTransaction } from '../../lib/listing-sync/sanity'
import { driverKey, type DriverRef, type HubSpotSource, type WorkItem } from '../../lib/listing-sync/source'

// ---------------------------------------------------------------------------------------------
// Sanity
// ---------------------------------------------------------------------------------------------

type StoredDoc = { _id: string; _rev: string } & Record<string, unknown>

export class FakeSanity implements SyncClient {
  readonly docs = new Map<string, StoredDoc>()
  readonly patchTransactions: { id: string; operations: PatchOperations }[][] = []
  readonly actionTransactions: Action[][] = []
  private revision = 0

  private nextRev(): string {
    this.revision++
    return `rev-${this.revision}`
  }

  put(doc: Record<string, unknown> & { _id: string }): void {
    this.docs.set(doc._id, { ...doc, _rev: typeof doc._rev === 'string' ? doc._rev : this.nextRev() })
  }

  get(id: string): StoredDoc | null {
    return this.docs.get(id) ?? null
  }

  async fetch<R>(query: string, params: Record<string, string | string[]>): Promise<R> {
    if (query.startsWith('*[_id == $id][0]')) {
      const id = params.id
      if (typeof id !== 'string') throw new Error('fake Sanity: $id must be a string')
      // The sync's projections only pick fields; returning the whole stored doc is equivalent for its readers.
      return (this.docs.get(id) ?? null) as R
    }
    if (query.startsWith('*[_id in $ids]')) {
      const ids = params.ids
      if (!Array.isArray(ids)) throw new Error('fake Sanity: $ids must be a list')
      const docs = ids.flatMap((id) => this.docs.get(id) ?? [])
      if (!query.includes('"seoTitle": seo.title')) return docs as R
      // The sync's doc projection renames seo.title / seo.description and reads missing copy fields as null.
      return docs.map((doc) => {
        const seo = typeof doc.seo === 'object' && doc.seo !== null ? (doc.seo as { title?: string; description?: string }) : null
        return {
          ...doc,
          headline: doc.headline ?? null,
          architectureNarrative: doc.architectureNarrative ?? null,
          finishPackages: doc.finishPackages ?? null,
          description: doc.description ?? null,
          seoTitle: seo?.title ?? null,
          seoDescription: seo?.description ?? null,
        }
      }) as R
    }
    if (query.startsWith('*[_type == "listing" && parentDevelopment._ref == $developmentId')) {
      const parent = params.developmentId
      return [...this.docs.values()]
        .filter((doc) => doc._type === 'listing' && typeof doc.parentDevelopment === 'object' && doc.parentDevelopment !== null && (doc.parentDevelopment as { _ref?: string })._ref === parent)
        .map((doc) => doc._id) as R
    }
    throw new Error(`fake Sanity: unsupported query ${query.slice(0, 80)}`)
  }

  async create(doc: SyncDocument): Promise<unknown> {
    if (this.docs.has(doc._id)) {
      // Same error the real client throws, so lock takeover runs its real path.
      throw new ClientError({ statusCode: 409, headers: {}, method: 'POST', url: 'fake', body: { error: 'Conflict', message: `Document ${doc._id} already exists` } })
    }
    this.put(doc)
    return doc
  }

  async createOrReplace(doc: SyncDocument): Promise<unknown> {
    this.docs.set(doc._id, { ...doc, _rev: this.nextRev() })
    return doc
  }

  async delete(id: string): Promise<unknown> {
    this.docs.delete(id)
    return { id }
  }

  patch(id: string): ReturnType<SyncClient['patch']> {
    return {
      ifRevisionId: (rev: string) => ({
        set: (fields: Record<string, string>) => ({
          commit: async () => {
            const doc = this.docs.get(id)
            if (!doc || doc._rev !== rev) throw new Error(`fake Sanity: revision mismatch on ${id}`)
            this.docs.set(id, { ...doc, ...fields, _rev: this.nextRev() })
            return doc
          },
        }),
      }),
    }
  }

  transaction(): SyncTransaction {
    const patches: { id: string; operations: PatchOperations & { ifRevisionID: string } }[] = []
    const transaction: SyncTransaction = {
      patch: (id, operations) => {
        patches.push({ id, operations })
        return transaction
      },
      commit: async ({ dryRun }) => {
        this.patchTransactions.push(patches.map((patch) => ({ id: patch.id, operations: patch.operations })))
        if (!dryRun) {
          for (const { id, operations } of patches) {
            const doc = this.docs.get(id)
            if (!doc || doc._rev !== operations.ifRevisionID) throw new Error(`fake Sanity: revision mismatch on ${id}`)
            const next: StoredDoc = { ...doc, ...(operations.set ?? {}), _rev: this.nextRev() }
            for (const field of operations.unset ?? []) delete next[field]
            this.docs.set(id, next)
          }
        }
        return { transactionId: `tx-${this.patchTransactions.length}` }
      },
    }
    return transaction
  }

  async action(actions: Action[]): Promise<{ transactionId: string }> {
    this.actionTransactions.push(actions)
    for (const action of actions) {
      if (action.actionType !== 'sanity.action.document.unpublish') continue
      const published = this.docs.get(action.publishedId)
      if (!published) continue
      if (!this.docs.has(action.draftId)) this.docs.set(action.draftId, { ...published, _id: action.draftId, _rev: this.nextRev() })
      this.docs.delete(action.publishedId)
    }
    return { transactionId: `action-${this.actionTransactions.length}` }
  }
}

// ---------------------------------------------------------------------------------------------
// HubSpot records
// ---------------------------------------------------------------------------------------------

export const DEV_ID = '910000001'
export const DEV_DOC = `development-hs-${DEV_ID}`
export const UNIT_A = '910000011'
export const UNIT_B = '910000012'

export function emptyDevelopmentCopy(): DevelopmentCopyProperties {
  return { web_headline: null, web_building_description: null, web_finishes: null, web_seo_title: null, web_seo_description: null }
}

export function emptyListingCopy(): ListingCopyProperties {
  return { web_description: null, web_seo_title: null, web_seo_description: null }
}

export function developmentRecord(
  overrides: {
    id?: string
    website_status?: WebsiteStatus | null
    notes?: string | null
    flag?: boolean | null
    description?: string
    copy?: Partial<DevelopmentCopyProperties>
  } = {}
): DevelopmentRecord {
  const id = overrides.id ?? DEV_ID
  return {
    kind: 'development',
    objectTypeId: '0-970',
    id,
    appUrl: `fixture://development/${id}`,
    createdAt: '2026-12-13T12:00:00.000Z',
    updatedAt: '2026-12-13T12:00:00.000Z',
    missingDefinitions: [],
    native: { hs_name: '1658 N. Burling (TEST)', hs_description: overrides.description ?? 'Three units, roof decks.', hs_target_due_date: null, hs_lastmodifieddate: null },
    sync: {
      website_status: overrides.website_status === undefined ? 'draft_ready' : overrides.website_status,
      sanity_id: `development-hs-${id}`,
      website_preview_url: null,
      live_website_url: null,
      photo_gallery_url: null,
      revision_notes: null,
      ai_sync_notes: overrides.notes === undefined ? null : overrides.notes,
      website_out_of_date: overrides.flag === undefined ? null : overrides.flag,
      last_synced_at: null,
    },
    building: {
      building_city: 'Chicago',
      building_zip: '60614',
      neighborhood: 'Lincoln Park',
      project_type: 'new_construction',
      shared_amenities: null,
      finish_highlights: null,
      brochure: null,
    },
    copy: { ...emptyDevelopmentCopy(), ...overrides.copy },
  }
}

export function unitRecord(
  id: string,
  unitNumber: string,
  overrides: {
    website_status?: WebsiteStatus | null
    listing_status?: ListingRecord['unit']['listing_status']
    hs_price?: number | null
    bedrooms?: number
    copy?: Partial<ListingCopyProperties>
  } = {}
): ListingRecord {
  return {
    kind: 'listing',
    objectTypeId: '0-420',
    id,
    appUrl: `fixture://listing/${id}`,
    createdAt: '2026-12-13T12:00:00.000Z',
    updatedAt: '2026-12-13T12:00:00.000Z',
    missingDefinitions: [],
    native: {
      hs_name: null, hs_address_1: null, hs_address_2: null, hs_city: null, hs_state_province: null, hs_zip: null, hs_neighborhood: null,
      hs_listing_type: null, hs_price: overrides.hs_price === undefined ? 1895000 : overrides.hs_price, hs_bedrooms: overrides.bedrooms ?? 2,
      hs_bathrooms: 2.1, hs_square_footage: 1800, hs_year_built: null, hs_lot_size: null, hs_lastmodifieddate: null,
    },
    sync: {
      website_status: overrides.website_status === undefined ? null : overrides.website_status,
      sanity_id: `listing-hs-${id}`, website_preview_url: null, live_website_url: null, photo_gallery_url: null, revision_notes: null,
      ai_sync_notes: null, website_out_of_date: null, last_synced_at: null,
    },
    unit: {
      listing_type: null, unit_number: unitNumber, mls_number: null, hoa_monthly: 450, annual_taxes: null, parking: null,
      outdoor_space: null, listing_status: overrides.listing_status === undefined ? 'active' : overrides.listing_status, exposure: null, unit_floor: null,
      floor_plan: null, brochure: null, rooms_override: null,
    },
    copy: { ...emptyListingCopy(), ...overrides.copy },
  }
}

export function developmentBundle(development: DevelopmentRecord, units: ListingRecord[]): ListingBundle {
  return { kind: 'development', requested: { objectTypeId: '0-970', id: development.id }, development, units, company: null }
}

/** A Sanity doc as the sync projects it (SyncDoc fields), for `FakeSanity.put`. */
export function sanityDoc(id: string, fields: Record<string, unknown>): Record<string, unknown> & { _id: string } {
  const isDevelopment = id.includes('development')
  const publishedId = id.replace(/^drafts\./, '')
  return {
    _id: id,
    _type: isDevelopment ? 'development' : 'listing',
    hubspotId: publishedId.replace(/^(development|listing)-hs-/, ''),
    slug: isDevelopment ? '1658-n-burling-test' : `unit-${publishedId.slice(-2)}`,
    name: isDevelopment ? '1658 N. Burling (TEST)' : null,
    address: isDevelopment ? '1658 N. Burling (TEST)' : null,
    unitNumber: isDevelopment ? null : '1N',
    statusType: isDevelopment ? null : 'active',
    listingType: isDevelopment ? null : 'developmentUnit',
    price: isDevelopment ? null : '1895000',
    mlsNumber: null,
    unitsAvailable: isDevelopment ? 2 : null,
    parentDevelopment: isDevelopment ? null : { _type: 'reference', _ref: DEV_DOC },
    headline: null,
    architectureNarrative: null,
    finishPackages: null,
    seo: null,
    description: null,
    ...fields,
  }
}

// ---------------------------------------------------------------------------------------------
// HubSpot source: editable bundles; writes are applied back with a new hs_lastmodifieddate
// ---------------------------------------------------------------------------------------------

export class FakeHubSpot {
  readonly bundles = new Map<string, ListingBundle>()
  work: WorkItem[] = []
  checkDrivers: DriverRef[] = []
  statusChangedAt = '2026-12-13T20:00:00.000Z'
  loadInputCalls = 0
  listCheckDriversCalls = 0
  readCopyCalls = 0
  /** Test hook: runs right before Generate re-reads the Website Copy (an agent typing during the run). */
  beforeReadCopy: (() => void) | null = null
  private clock = Date.parse('2026-12-13T12:00:00.000Z')

  add(bundle: ListingBundle): void {
    this.bundles.set(driverKey(driverOf(bundle)), bundle)
  }

  /** Simulates an agent edit (or HubSpot applying a write): change a record, then bump its hs_lastmodifieddate. */
  edit<T extends DevelopmentRecord | ListingRecord>(record: T, change: (record: T) => void): void {
    change(record)
    this.clock += 1000
    record.updatedAt = new Date(this.clock).toISOString()
  }

  records(): (DevelopmentRecord | ListingRecord)[] {
    return [...this.bundles.values()].flatMap((bundle) => (bundle.kind === 'development' ? [bundle.development, ...bundle.units] : [bundle.listing]))
  }

  /** What HubSpot does with the run's batch updates. */
  applyWrites(writer: HubSpotWriter): void {
    for (const { request } of writer.requests) {
      for (const input of request.body.inputs) {
        const record = this.records().find((candidate) => candidate.id === input.id)
        if (!record) throw new Error(`fake HubSpot: no record ${input.id}`)
        this.edit(record, (target) => {
          for (const [property, value] of Object.entries(input.properties)) {
            switch (property) {
              case 'website_out_of_date':
                target.sync.website_out_of_date = value === 'true'
                break
              case 'website_status':
                target.sync.website_status = value as WebsiteStatus
                break
              case 'ai_sync_notes':
                target.sync.ai_sync_notes = value === '' ? null : value
                break
              case 'sanity_id':
              case 'website_preview_url':
              case 'live_website_url':
              case 'last_synced_at':
                target.sync[property] = value === '' ? null : value
                break
              default:
                if (!(property in target.copy)) throw new Error(`fake HubSpot: unexpected property ${property}`)
                Object.assign(target.copy, { [property]: value })
            }
          }
        })
      }
    }
  }

  source(): HubSpotSource {
    const bundleOf = (driver: DriverRef): ListingBundle => {
      const bundle = this.bundles.get(driverKey(driver))
      if (!bundle) throw new Error(`fake HubSpot: no bundle for ${driverKey(driver)}`)
      return bundle
    }
    return {
      label: 'fake HubSpot',
      findWork: async () => ({ items: this.work.map((item) => ({ ...item })), ignored: [] }),
      listCheckDrivers: async () => {
        this.listCheckDriversCalls++
        return [...this.checkDrivers]
      },
      resolveDriver: async (target) => {
        for (const bundle of this.bundles.values()) {
          const ids = bundle.kind === 'development' ? [bundle.development.id, ...bundle.units.map((unit) => unit.id)] : [bundle.listing.id]
          if (ids.includes(target.recordId)) return driverOf(bundle)
        }
        throw new Error(`fake HubSpot: no record ${target.recordId}`)
      },
      loadBundle: async (driver) => structuredClone(bundleOf(driver)),
      loadInput: async (bundle) => {
        this.loadInputCalls++
        return { bundle, attachments: [] }
      },
      statusChange: async (driver): Promise<WebsiteStatusChange> => {
        const bundle = bundleOf(driver)
        const record = bundle.kind === 'development' ? bundle.development : bundle.listing
        return { value: record.sync.website_status, changedAt: this.statusChangedAt }
      },
      readCopy: async (records) => {
        this.readCopyCalls++
        this.beforeReadCopy?.()
        const bags = new Map<string, CopyBag>()
        for (const ref of records) {
          const record = this.records().find((candidate) => candidate.objectTypeId === ref.objectTypeId && candidate.id === ref.id)
          if (!record) throw new Error(`fake HubSpot: no record ${driverKey(ref)}`)
          bags.set(driverKey(ref), structuredClone(record.copy))
        }
        return bags
      },
    }
  }
}

export function driverOf(bundle: ListingBundle): DriverRef {
  return bundle.kind === 'development' ? { objectTypeId: '0-970', id: bundle.development.id } : { objectTypeId: '0-420', id: bundle.listing.id }
}

// ---------------------------------------------------------------------------------------------
// Fingerprints and the AI build
// ---------------------------------------------------------------------------------------------

function text(value: number | string | null): string | null {
  return value === null ? null : String(value)
}

/**
 * A small stand-in for lib/ai/fingerprint.ts with the same contract: the building description (AI), each unit's
 * bedrooms (AI copy) and HOA (page facts); `incomparable` makes the comparison refuse.
 */
export function fakeFingerprints(): FingerprintFns & { setIncomparable(value: boolean): void } {
  let incomparable = false
  const fingerprintBundle = (input: BuildInput): BundleFingerprint => {
    const pieces: Record<string, FingerprintPiece> = {}
    const add = (key: string, label: string, kind: PieceKind, inputs: Record<string, string | null>) => {
      pieces[key] = { label, kind, inputs, hash: JSON.stringify(Object.entries(inputs).sort()) }
    }
    const bundle = input.bundle
    if (bundle.kind !== 'development') throw new Error('fake fingerprint: development bundles only')
    add('development-copy', 'Building Website Copy', 'copy', { Description: bundle.development.native.hs_description })
    for (const unit of bundle.units) {
      const number = unit.unit.unit_number ?? unit.id
      add(`unit-floorplan:${unit.id}`, `Unit #${number} floor plan reading`, 'ai', { [`Unit Floor (#${number})`]: unit.unit.unit_floor })
      add(`unit-copy:${unit.id}`, `Unit #${number} Website Copy`, 'copy', { [`Bedrooms (#${number})`]: text(unit.native.hs_bedrooms) })
      add(`unit-facts:${unit.id}`, `Unit #${number} page facts`, 'facts', { [`Monthly HOA (#${number})`]: text(unit.unit.hoa_monthly) })
    }
    return { version: FINGERPRINT_VERSION, pieces }
  }
  const compareFingerprints = (stored: BundleFingerprint, current: BundleFingerprint): FingerprintChange | 'incomparable' => {
    if (incomparable) return 'incomparable'
    const values = (fingerprint: BundleFingerprint) => new Map(Object.values(fingerprint.pieces).flatMap((piece) => Object.entries(piece.inputs)))
    const before = values(stored)
    const after = values(current)
    const names = [...new Set([...after.keys(), ...before.keys()])]
    const changed = names
      .filter((name) => (before.get(name) ?? null) !== (after.get(name) ?? null))
      .map((name) => ({ label: name, before: before.get(name) ?? null, after: after.get(name) ?? null }))
    const keys = [...new Set([...Object.keys(current.pieces), ...Object.keys(stored.pieces)])]
    const changedOf = (kind: PieceKind) =>
      keys
        .filter((key) => {
          const a = stored.pieces[key]
          const b = current.pieces[key]
          return (a?.kind === kind || b?.kind === kind) && a?.hash !== b?.hash
        })
        .map((key) => (current.pieces[key] ?? stored.pieces[key]).label)
    return { changed, aiRedo: changedOf('ai'), copyMayBeStale: changedOf('copy') }
  }
  return { fingerprintBundle, compareFingerprints, setIncomparable: (value) => (incomparable = value) }
}

export const AI_NOTES = 'AI draft 2026-12-13 20:00 UTC · draft saved · dataset staging · 3 AI calls, 0 reused\n\n1658 N. Burling (TEST)\n  Building copy written.'

/**
 * Records the input (and options) it was given; returns drafts for the development and every unit (no Sanity
 * writes). `copy` sets the Website Copy outcome per HubSpot record id (default: none).
 */
export function fakeBuild(): {
  build: (input: BuildInput, options: BuildOptions) => Promise<BuildResult>
  inputs: BuildInput[]
  options: BuildOptions[]
  copy: Map<string, CopyOutcome[]>
} {
  const inputs: BuildInput[] = []
  const optionsSeen: BuildOptions[] = []
  const copy = new Map<string, CopyOutcome[]>()
  const outcome = (fields: Pick<DocumentOutcome, 'hubspotId' | 'hubspotObjectTypeId' | 'role' | 'type' | 'documentId' | 'unitNumber' | 'statusType'>): DocumentOutcome => ({
    ...fields,
    draftId: `drafts.${fields.documentId}`,
    mode: 'create',
    slug: fields.unitNumber ? `unit-${fields.unitNumber.toLowerCase()}` : '1658-n-burling-test',
    rooms: 0,
    roomsSource: 'none',
    interiorLevels: [],
    correctionsApplied: [],
    revisionNotesSha: null,
    pendingFields: [],
    copy: copy.get(fields.hubspotId) ?? [],
  })
  const build = async (input: BuildInput, options: BuildOptions): Promise<BuildResult> => {
    inputs.push(input)
    optionsSeen.push(options)
    const bundle = input.bundle
    if (bundle.kind !== 'development') throw new Error('fake build: development bundles only')
    const documents = [
      outcome({ hubspotId: bundle.development.id, hubspotObjectTypeId: '0-970', role: 'development', type: 'development', documentId: `development-hs-${bundle.development.id}`, unitNumber: null, statusType: null }),
      ...bundle.units.map((unit) =>
        outcome({ hubspotId: unit.id, hubspotObjectTypeId: '0-420', role: 'unit', type: 'listing', documentId: `listing-hs-${unit.id}`, unitNumber: unit.unit.unit_number, statusType: 'active' })
      ),
    ]
    return {
      dataset: 'staging',
      dryRun: false,
      transactionId: 'tx-build',
      documents,
      skippedUnits: [],
      warnings: [],
      notesByRecord: Object.fromEntries(documents.map((doc) => [doc.hubspotId, doc.role === 'development' ? AI_NOTES : `Unit ${doc.unitNumber} notes`])),
      assets: [],
      usage: { calls: [], totals: { modelCalls: 3, cachedAnswers: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, callsWithoutCost: 0 } },
      cache: { label: 'fake', skippedWrites: 0 },
    }
  }
  return { build, inputs, options: optionsSeen, copy }
}

// ---------------------------------------------------------------------------------------------
// One run
// ---------------------------------------------------------------------------------------------

export type Harness = {
  sanity: FakeSanity
  hubspot: FakeHubSpot
  fingerprints: ReturnType<typeof fakeFingerprints>
  build: ReturnType<typeof fakeBuild>
  revalidations: number
  /** Page paths revalidated one by one (the Website Copy mirror). */
  revalidatedPaths: string[]
  logs: string[]
}

export function harness(): Harness {
  return { sanity: new FakeSanity(), hubspot: new FakeHubSpot(), fingerprints: fakeFingerprints(), build: fakeBuild(), revalidations: 0, revalidatedPaths: [], logs: [] }
}

export type RunResult = { report: RunReport; writer: HubSpotWriter }

/** One run at `at`; the printed HubSpot writes are then applied to the fake records. */
export async function runOnce(
  h: Harness,
  target: RunTarget,
  at: string,
  extra: Partial<Pick<RunOptions, 'sweep' | 'sweepBatch' | 'simulateCrashAfter' | 'lockStaleAfterMs'>> & { writerMode?: 'print' | 'write' } = {}
): Promise<RunResult> {
  const { writerMode, ...runExtra } = extra
  // Write mode: a fake HubSpot endpoint that confirms every id (the writes are applied after the run, as in print mode).
  const writer =
    writerMode === 'write'
      ? createHubSpotWriter({ mode: 'write', allow: { kind: 'all' }, log: () => undefined, fetchImpl: fakeHubSpotFetch })
      : createHubSpotWriter({ mode: 'print', allow: null, log: () => undefined })
  if (writerMode === 'write') process.env.HUBSPOT_API_KEY ??= 'fake-hubspot-key'
  const clock = Date.parse(at)
  if (Number.isNaN(clock)) throw new Error(`runOnce: "${at}" is not a date`)
  const report = await runListingSync(
    { target, dataset: 'staging', dryRun: false, siteUrl: 'http://localhost:3000', maxDurationMs: 800_000, now: () => new Date(clock), runId: `run-${at}`, ...runExtra },
    {
      source: h.hubspot.source(),
      writer,
      revalidator: { label: 'fake', revalidateSite: () => void h.revalidations++, revalidatePaths: (paths) => void h.revalidatedPaths.push(...paths) },
      log: (line) => h.logs.push(line),
      client: h.sanity,
      build: (input, options) => h.build.build(input, options),
      fingerprints: h.fingerprints,
    }
  )
  h.hubspot.applyWrites(writer)
  return { report, writer }
}

const fakeHubSpotFetch: typeof fetch = async (_url, init) => {
  const body: unknown = JSON.parse(String(init?.body ?? '{}'))
  const inputs = typeof body === 'object' && body !== null && 'inputs' in body && Array.isArray(body.inputs) ? body.inputs : []
  const results = inputs.map((input: unknown) => ({ id: typeof input === 'object' && input !== null && 'id' in input ? input.id : null }))
  return new Response(JSON.stringify({ status: 'COMPLETE', results }), { status: 200 })
}

/** Every property written to one record in a run, in order. */
export function writesTo(writer: HubSpotWriter, id: string): Record<string, string>[] {
  return writer.requests.flatMap(({ request }) => request.body.inputs.filter((input) => input.id === id).map((input) => input.properties))
}
