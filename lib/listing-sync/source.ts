/**
 * Where the sync reads HubSpot from. The live source uses `lib/hubspot` (read-only); the CLI adds a
 * fixture source (scripts/pipeline/sync-fixture-source.ts) with the same interface for staging tests.
 *
 * Request budget (see lib/listing-sync/AGENTS.md): a scan with nothing to do costs 2 search requests (one per
 * object, each OR-ing "action status" and "changed in the window"); a Listing changed in the window costs one
 * association read (its Project); `listCheckDrivers` (hourly sweep start) costs 2 searches plus one association
 * read per standalone-type Listing.
 */

import { attachmentFromManifest, type BuildInput } from '../ai/inputs'
import { batchAssociatedIds, listAssociatedIds } from '../hubspot/associations'
import { collectBundleAttachments } from '../hubspot/attachments'
import { resolveBundle, type ListingBundle } from '../hubspot/bundle'
import { hubspotSearch, type SearchFilter } from '../hubspot/http'
import { isWebsiteStatus, type WebsiteStatus } from '../hubspot/listing-properties'
import { DEVELOPMENT_OBJECT, LISTING_OBJECT, resolvePipelineObject } from '../hubspot/object-types'
import { expectArray, expectId, expectObject, expectPropertyBag, nextAfter } from '../hubspot/parse'
import { fetchDevelopmentCopy, fetchListingCopy, fetchWebsiteStatusChange, type WebsiteStatusChange } from '../hubspot/records'
import type { CopyBag } from '../ai/copy-fields'
import type { SyncObjectTypeId } from './payloads'

/** The record whose website_status drives a bundle: a Project, or a standalone Listing. */
export type DriverRef = { objectTypeId: SyncObjectTypeId; id: string }

export type WorkItem = {
  driver: DriverRef
  /**
   * action: the driver has an action status. changed: a record of the bundle changed in the scan window (the
   * driver is Draft Ready or Published, or a unit changed: its Project's status is read with the bundle).
   */
  reason: 'action' | 'changed'
  /** The driver's status when the search saw it; null for a Project found through a changed unit. */
  status: WebsiteStatus | null
  via: string
}

export interface HubSpotSource {
  readonly label: string
  /**
   * Drivers with an action status, plus drivers whose bundle changed since `modifiedSince` (Draft Ready or
   * Published Projects and standalone Listings, and the Project of any changed unit). `modifiedSince` null
   * (first scan): action statuses only; the out-of-date sweep covers every Draft Ready / Published driver.
   */
  findWork(input: { modifiedSince: string | null }): Promise<{ items: WorkItem[]; ignored: string[] }>
  /** Every driver in Draft Ready or Published (the hourly out-of-date sweep). */
  listCheckDrivers(): Promise<DriverRef[]>
  /** A Project, or the Project of a unit Listing, or the standalone Listing itself. */
  resolveDriver(target: { objectType: string; recordId: string }): Promise<DriverRef>
  loadBundle(driver: DriverRef): Promise<ListingBundle>
  /** Attachments for the AI builder and the fingerprint: metadata only, file bytes are downloaded lazily. */
  loadInput(bundle: ListingBundle): Promise<BuildInput>
  statusChange(driver: DriverRef): Promise<WebsiteStatusChange>
  /**
   * The current Website Copy of these records, keyed by `driverKey` (`<objectTypeId>/<id>`). Generate reads it again
   * right before writing AI fills, so text an agent typed meanwhile is kept (one search per object type).
   */
  readCopy(records: DriverRef[]): Promise<Map<string, CopyBag>>
}

/** Statuses a driver can set to ask for work. */
export const ACTION_STATUSES = ['generate_ai_draft', 'publish_to_website', 'unpublish'] as const satisfies readonly WebsiteStatus[]
/** Driver statuses that get the incremental sync and the out-of-date check. */
export const CHECKED_STATUSES = ['draft_ready', 'published'] as const satisfies readonly WebsiteStatus[]

function isIn<T extends string>(value: string | null, list: readonly T[]): value is T {
  return value !== null && (list as readonly string[]).includes(value)
}

export function driverKey(driver: DriverRef): string {
  return `${driver.objectTypeId}/${driver.id}`
}

export function parseDriverKey(key: string): DriverRef {
  const match = /^(0-970|0-420)\/(\d+)$/.exec(key)
  if (!match) throw new Error(`"${key}" is not a driver key (<0-970|0-420>/<id>)`)
  const objectTypeId = match[1] === DEVELOPMENT_OBJECT.objectTypeId ? DEVELOPMENT_OBJECT.objectTypeId : LISTING_OBJECT.objectTypeId
  return { objectTypeId, id: match[2] }
}

/** Deterministic Sanity-style id of the driver, used for lock and state docs (independent of sanity_id). */
export function driverDocId(driver: DriverRef): string {
  return driver.objectTypeId === DEVELOPMENT_OBJECT.objectTypeId ? `development-hs-${driver.id}` : `listing-hs-${driver.id}`
}

function singleParent(listingId: string, parents: readonly string[]): string | null {
  if (parents.length > 1) throw new Error(`Listing ${listingId} is associated with ${parents.length} Developments (${parents.join(', ')})`)
  return parents[0] ?? null
}

async function parentProjectOf(listingId: string): Promise<string | null> {
  return singleParent(listingId, await listAssociatedIds(LISTING_OBJECT.objectTypeId, listingId, DEVELOPMENT_OBJECT.objectTypeId, DEVELOPMENT_OBJECT.scopes))
}

/**
 * The Project of each Listing, one batch read per 1,000 listings. The association is what makes a Listing a
 * unit: Website Listing Type is optional and never decides it (user decision 2026-12-15).
 */
async function parentProjectsOf(listingIds: readonly string[]): Promise<Map<string, string | null>> {
  const parents = new Map<string, string | null>()
  if (listingIds.length === 0) return parents
  const associated = await batchAssociatedIds(LISTING_OBJECT.objectTypeId, listingIds, DEVELOPMENT_OBJECT.objectTypeId, DEVELOPMENT_OBJECT.scopes)
  for (const [id, projects] of associated) parents.set(id, singleParent(id, projects))
  return parents
}

function parentFrom(parents: ReadonlyMap<string, string | null>, listingId: string): string | null {
  const parent = parents.get(listingId)
  if (parent === undefined) throw new Error(`No Project lookup for Listing ${listingId}`)
  return parent
}

// ---------------------------------------------------------------------------------------------
// Lightweight search: ids and a few properties only (no schema read, no record parsing)
// ---------------------------------------------------------------------------------------------

type SearchHit = { id: string; properties: Record<string, string | null> }

function statusFilter(statuses: readonly WebsiteStatus[]): SearchFilter {
  return { propertyName: 'website_status', operator: 'IN', values: [...statuses] }
}

function modifiedFilter(since: string): SearchFilter {
  const ms = Date.parse(since)
  if (Number.isNaN(ms)) throw new Error(`modifiedSince must be an ISO date, got "${since}"`)
  return { propertyName: 'hs_lastmodifieddate', operator: 'GTE', value: String(ms) }
}

/** CRM search with OR-ed filter groups, every page. */
async function searchHits(object: typeof DEVELOPMENT_OBJECT | typeof LISTING_OBJECT, groups: SearchFilter[][], properties: string[]): Promise<SearchHit[]> {
  const hits: SearchHit[] = []
  let after: string | null = null
  const context = `search ${object.label}`
  do {
    const response = await hubspotSearch(
      object.objectTypeId,
      {
        filterGroups: groups.map((filters) => ({ filters })),
        properties,
        sorts: [{ propertyName: 'hs_lastmodifieddate', direction: 'ASCENDING' }],
        limit: 100,
        ...(after ? { after } : {}),
      },
      { scopes: object.scopes }
    )
    for (const [index, raw] of expectArray(response.results, `${context} results`).entries()) {
      const hit = expectObject(raw, `${context} results[${index}]`)
      hits.push({ id: expectId(hit, 'id', `${context} results[${index}]`), properties: expectPropertyBag(hit.properties, `${context} results[${index}].properties`) })
    }
    after = nextAfter(response, context)
  } while (after)
  return hits
}

function hitStatus(hit: SearchHit, label: string): WebsiteStatus | null {
  const raw = hit.properties.website_status ?? null
  if (raw === null || raw === '') return null
  if (!isWebsiteStatus(raw)) throw new Error(`${label} ${hit.id} has an unknown website_status "${raw}"`)
  return raw
}

export function createLiveHubSpotSource(): HubSpotSource {
  return {
    label: 'HubSpot (live, read-only)',

    async findWork({ modifiedSince }) {
      const items: WorkItem[] = []
      const ignored: string[] = []
      const seen = new Map<string, WorkItem>()
      const add = (item: WorkItem) => {
        const key = driverKey(item.driver)
        const existing = seen.get(key)
        if (existing) {
          if (existing.reason === 'changed' && item.reason === 'action') Object.assign(existing, item)
          return
        }
        seen.set(key, item)
        items.push(item)
      }

      const projectGroups: SearchFilter[][] = [[statusFilter(ACTION_STATUSES)]]
      if (modifiedSince !== null) projectGroups.push([statusFilter(CHECKED_STATUSES), modifiedFilter(modifiedSince)])
      for (const hit of await searchHits(DEVELOPMENT_OBJECT, projectGroups, ['website_status'])) {
        const status = hitStatus(hit, 'Project')
        const driver = { objectTypeId: DEVELOPMENT_OBJECT.objectTypeId, id: hit.id }
        if (isIn(status, ACTION_STATUSES)) add({ driver, reason: 'action', status, via: `Project status ${status}` })
        else if (isIn(status, CHECKED_STATUSES)) add({ driver, reason: 'changed', status, via: 'Project changed' })
      }

      // Listings: action statuses, and (in the window) every change, whatever the status: a unit usually has no
      // website_status of its own, so its Project is found through the association.
      const listingGroups: SearchFilter[][] = [[statusFilter(ACTION_STATUSES)]]
      if (modifiedSince !== null) listingGroups.push([modifiedFilter(modifiedSince)])
      const listingHits = await searchHits(LISTING_OBJECT, listingGroups, ['website_status'])
      const parents = await parentProjectsOf(listingHits.map((hit) => hit.id))
      for (const hit of listingHits) {
        const status = hitStatus(hit, 'Listing')
        const isAction = isIn(status, ACTION_STATUSES)
        const parent = parentFrom(parents, hit.id)
        // A changed Listing with no website_status and no Project is not part of the pipeline.
        if (!isAction && status === null && parent === null) continue
        if (parent !== null) {
          if (isAction) ignored.push(`Listing ${hit.id} is a unit of Project ${parent}: its own status "${status}" is ignored (the Development drives publishing).`)
          add({ driver: { objectTypeId: DEVELOPMENT_OBJECT.objectTypeId, id: parent }, reason: 'changed', status: null, via: `unit Listing ${hit.id} changed` })
          continue
        }
        const driver = { objectTypeId: LISTING_OBJECT.objectTypeId, id: hit.id }
        if (isAction) add({ driver, reason: 'action', status, via: `Listing status ${status}` })
        else if (isIn(status, CHECKED_STATUSES)) add({ driver, reason: 'changed', status, via: 'Listing changed' })
      }
      return { items, ignored }
    },

    async listCheckDrivers() {
      const drivers: DriverRef[] = []
      for (const hit of await searchHits(DEVELOPMENT_OBJECT, [[statusFilter(CHECKED_STATUSES)]], ['website_status'])) {
        drivers.push({ objectTypeId: DEVELOPMENT_OBJECT.objectTypeId, id: hit.id })
      }
      const listingHits = await searchHits(LISTING_OBJECT, [[statusFilter(CHECKED_STATUSES)]], ['website_status'])
      const parents = await parentProjectsOf(listingHits.map((hit) => hit.id))
      for (const hit of listingHits) {
        // Units carry Draft Ready / Published after a Generate or Publish of their Project, which the sweep checks.
        if (parentFrom(parents, hit.id) === null) drivers.push({ objectTypeId: LISTING_OBJECT.objectTypeId, id: hit.id })
      }
      return drivers
    },

    async resolveDriver(target) {
      const object = resolvePipelineObject(target.objectType)
      if (!/^\d+$/.test(target.recordId)) throw new Error(`HubSpot record id must be numeric, got "${target.recordId}"`)
      if (object.kind === 'development') return { objectTypeId: DEVELOPMENT_OBJECT.objectTypeId, id: target.recordId }
      const parent = await parentProjectOf(target.recordId)
      return parent !== null
        ? { objectTypeId: DEVELOPMENT_OBJECT.objectTypeId, id: parent }
        : { objectTypeId: LISTING_OBJECT.objectTypeId, id: target.recordId }
    },

    loadBundle(driver) {
      return resolveBundle({ objectType: driver.objectTypeId, recordId: driver.id })
    },

    async loadInput(bundle) {
      const manifest = await collectBundleAttachments(bundle)
      return { bundle, attachments: manifest.map(attachmentFromManifest) }
    },

    statusChange(driver) {
      return fetchWebsiteStatusChange(driver.objectTypeId === DEVELOPMENT_OBJECT.objectTypeId ? DEVELOPMENT_OBJECT : LISTING_OBJECT, driver.id)
    },

    async readCopy(records) {
      const bags = new Map<string, CopyBag>()
      const ids = (objectTypeId: SyncObjectTypeId) => records.filter((record) => record.objectTypeId === objectTypeId).map((record) => record.id)
      for (const [id, bag] of await fetchDevelopmentCopy(ids(DEVELOPMENT_OBJECT.objectTypeId))) bags.set(driverKey({ objectTypeId: DEVELOPMENT_OBJECT.objectTypeId, id }), bag)
      for (const [id, bag] of await fetchListingCopy(ids(LISTING_OBJECT.objectTypeId))) bags.set(driverKey({ objectTypeId: LISTING_OBJECT.objectTypeId, id }), bag)
      return bags
    },
  }
}
