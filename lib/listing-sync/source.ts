/**
 * Where the sync reads HubSpot from. The live source uses `lib/hubspot` (read-only); the CLI adds a
 * fixture source (scripts/pipeline/sync-fixture-source.ts) with the same interface for staging tests.
 */

import { attachmentFromManifest, type BuildInput } from '../ai/inputs'
import { listAssociatedIds } from '../hubspot/associations'
import { collectBundleAttachments } from '../hubspot/attachments'
import { resolveBundle, type ListingBundle } from '../hubspot/bundle'
import type { WebsiteStatus } from '../hubspot/listing-properties'
import { DEVELOPMENT_OBJECT, LISTING_OBJECT, resolvePipelineObject } from '../hubspot/object-types'
import {
  fetchWebsiteStatusChange,
  searchDevelopmentsByWebsiteStatus,
  searchListingsByWebsiteStatus,
  type WebsiteStatusChange,
} from '../hubspot/records'
import type { SyncObjectTypeId } from './payloads'

/** The record whose website_status drives a bundle: a Project, or a standalone Listing. */
export type DriverRef = { objectTypeId: SyncObjectTypeId; id: string }

export type WorkItem = {
  driver: DriverRef
  /** The status that put the item on the list (the driver's own, or `published` for a changed unit). */
  status: WebsiteStatus
  via: string
}

export interface HubSpotSource {
  readonly label: string
  /** Drivers with an action status, plus published bundles changed since `modifiedSince` (null: all). */
  findWork(input: { modifiedSince: string | null }): Promise<{ items: WorkItem[]; ignored: string[] }>
  /** A Project, or the Project of a unit Listing, or the standalone Listing itself. */
  resolveDriver(target: { objectType: string; recordId: string }): Promise<DriverRef>
  loadBundle(driver: DriverRef): Promise<ListingBundle>
  /** Attachments for the AI builder (files are downloaded lazily). */
  loadInput(bundle: ListingBundle): Promise<BuildInput>
  statusChange(driver: DriverRef): Promise<WebsiteStatusChange>
}

/** Statuses a driver can set to ask for work. */
export const ACTION_STATUSES = ['generate_ai_draft', 'publish_to_website', 'unpublish'] as const satisfies readonly WebsiteStatus[]
/** Unit statuses that can change a live page: price/status edits on Published units, or a unit set to Internal Only. */
export const INCREMENTAL_STATUSES = ['published', 'internal_only'] as const satisfies readonly WebsiteStatus[]

export function driverKey(driver: DriverRef): string {
  return `${driver.objectTypeId}/${driver.id}`
}

/** Deterministic Sanity-style id of the driver, used for lock and state docs (independent of sanity_id). */
export function driverDocId(driver: DriverRef): string {
  return driver.objectTypeId === DEVELOPMENT_OBJECT.objectTypeId ? `development-hs-${driver.id}` : `listing-hs-${driver.id}`
}

async function parentProjectOf(listingId: string): Promise<string | null> {
  const parents = await listAssociatedIds(LISTING_OBJECT.objectTypeId, listingId, DEVELOPMENT_OBJECT.objectTypeId, DEVELOPMENT_OBJECT.scopes)
  if (parents.length > 1) throw new Error(`Listing ${listingId} is associated with ${parents.length} Developments (${parents.join(', ')})`)
  return parents[0] ?? null
}

export function createLiveHubSpotSource(): HubSpotSource {
  return {
    label: 'HubSpot (live, read-only)',

    async findWork({ modifiedSince }) {
      const items: WorkItem[] = []
      const ignored: string[] = []
      const seen = new Set<string>()
      const add = (item: WorkItem) => {
        const key = driverKey(item.driver)
        if (seen.has(key)) return
        seen.add(key)
        items.push(item)
      }
      for (const project of await searchDevelopmentsByWebsiteStatus({ statuses: ACTION_STATUSES })) {
        const status = project.sync.website_status
        if (status === null) throw new Error(`Search returned Project ${project.id} without a website_status`)
        add({ driver: { objectTypeId: DEVELOPMENT_OBJECT.objectTypeId, id: project.id }, status, via: `Project status ${status}` })
      }
      for (const listing of await searchListingsByWebsiteStatus({ statuses: ACTION_STATUSES })) {
        const status = listing.sync.website_status
        if (status === null) throw new Error(`Search returned Listing ${listing.id} without a website_status`)
        const parent = await parentProjectOf(listing.id)
        if (parent !== null) {
          ignored.push(`Listing ${listing.id} is a unit of Project ${parent}: its own status "${status}" is ignored (the Development drives publishing).`)
          continue
        }
        add({ driver: { objectTypeId: LISTING_OBJECT.objectTypeId, id: listing.id }, status, via: `Listing status ${status}` })
      }
      const changed = await searchListingsByWebsiteStatus({ statuses: INCREMENTAL_STATUSES, ...(modifiedSince ? { modifiedSince } : {}) })
      for (const listing of changed) {
        const parent = await parentProjectOf(listing.id)
        if (parent !== null) {
          add({ driver: { objectTypeId: DEVELOPMENT_OBJECT.objectTypeId, id: parent }, status: 'published', via: `unit Listing ${listing.id} changed` })
        } else if (listing.sync.website_status === 'published') {
          add({ driver: { objectTypeId: LISTING_OBJECT.objectTypeId, id: listing.id }, status: 'published', via: 'Listing changed' })
        }
      }
      return { items, ignored }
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
  }
}
