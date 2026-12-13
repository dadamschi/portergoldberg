/**
 * Resolves a HubSpot record into the composite bundle the AI builder works on:
 * - a Development (parent building) with its child unit Listings, or
 * - a standalone SFH/Condo Listing with no parent.
 *
 * Starting from a unit Listing resolves its parent Development and every sibling unit.
 * The Development object type comes only from DEVELOPMENT_OBJECT; there is no fallback.
 */

import { listAssociatedIds } from './associations'
import { resolveDevelopmentCompany, type DevelopmentCompany } from './companies'
import { AVAILABLE_LISTING_STATUSES, listingStatusLabel, NEVER_PUBLISHED_LISTING_STATUSES } from './listing-properties'
import { DEVELOPMENT_OBJECT, LISTING_OBJECT, resolvePipelineObject } from './object-types'
import {
  fetchDevelopment,
  fetchListing,
  getPropertyDefinitionNames,
  type DevelopmentRecord,
  type ListingRecord,
  type RecordRef,
} from './records'

export type StandaloneBundle = {
  kind: 'standalone'
  requested: RecordRef
  listing: ListingRecord
  /**
   * Listing↔Listing associations (unlabeled type 949). Not used to build the bundle; reported so
   * records that model a building as a parent Listing are visible during migration.
   */
  linkedListingIds: string[]
}

export type DevelopmentBundle = {
  kind: 'development'
  requested: RecordRef
  development: DevelopmentRecord
  /** Child unit Listings, sorted by unit_number then name. */
  units: ListingRecord[]
  /** The developer: the Project's Primary (else only) associated Company; null when it has none. */
  company: DevelopmentCompany | null
}

export type ListingBundle = StandaloneBundle | DevelopmentBundle

function unitSortKey(unit: ListingRecord): string {
  return `${unit.unit.unit_number ?? ''}\u0000${unit.native.hs_name ?? ''}\u0000${unit.id}`
}

async function resolveDevelopmentBundle(developmentId: string, requested: RecordRef): Promise<DevelopmentBundle> {
  const developmentDefinitions = await getPropertyDefinitionNames(DEVELOPMENT_OBJECT)
  const development = await fetchDevelopment(developmentId, developmentDefinitions)

  const unitIds = await listAssociatedIds(
    DEVELOPMENT_OBJECT.objectTypeId,
    developmentId,
    LISTING_OBJECT.objectTypeId,
    DEVELOPMENT_OBJECT.scopes
  )
  const listingDefinitions = await getPropertyDefinitionNames(LISTING_OBJECT)
  const units: ListingRecord[] = []
  for (const unitId of unitIds) {
    units.push(await fetchListing(unitId, listingDefinitions))
  }
  units.sort((a, b) => unitSortKey(a).localeCompare(unitSortKey(b)))

  if (requested.objectTypeId === LISTING_OBJECT.objectTypeId && !units.some((unit) => unit.id === requested.id)) {
    throw new Error(
      `Listing ${requested.id} points to Development ${developmentId}, but that Development does not list it as a unit.`
    )
  }
  const company = await resolveDevelopmentCompany(developmentId)
  return { kind: 'development', requested, development, units, company }
}

export async function resolveBundle(target: { objectType: string; recordId: string }): Promise<ListingBundle> {
  const object = resolvePipelineObject(target.objectType)
  const requested: RecordRef = { objectTypeId: object.objectTypeId, id: target.recordId }

  if (object.kind === 'development') {
    return resolveDevelopmentBundle(target.recordId, requested)
  }

  const listingDefinitions = await getPropertyDefinitionNames(LISTING_OBJECT)
  const listing = await fetchListing(target.recordId, listingDefinitions)

  const parentIds = await listAssociatedIds(
    LISTING_OBJECT.objectTypeId,
    listing.id,
    DEVELOPMENT_OBJECT.objectTypeId,
    DEVELOPMENT_OBJECT.scopes
  )
  if (parentIds.length > 1) {
    throw new Error(
      `Listing ${listing.id} is associated with ${parentIds.length} Developments (${parentIds.join(', ')}). ` +
        'A unit must belong to exactly one Development.'
    )
  }
  if (parentIds.length === 1) {
    return resolveDevelopmentBundle(parentIds[0], requested)
  }

  const linkedListingIds = await listAssociatedIds(LISTING_OBJECT.objectTypeId, listing.id, LISTING_OBJECT.objectTypeId)
  return { kind: 'standalone', requested, listing, linkedListingIds }
}

// ---------------------------------------------------------------------------------------------
// Publishing rules (approved 2026-12-13): the Development's website_status drives publishing;
// units set to Internal Only are excluded; Packaging & Prep and Off-Market are never published.
// ---------------------------------------------------------------------------------------------

export type PublishEligibility = { eligible: true } | { eligible: false; reason: string }

/** Whether a unit (or a standalone listing) may appear on the website. */
export function listingPublishEligibility(listing: ListingRecord): PublishEligibility {
  if (listing.sync.website_status === 'internal_only') {
    return { eligible: false, reason: 'Website Status is Internal Only' }
  }
  const status = listing.unit.listing_status
  if (status !== null && (NEVER_PUBLISHED_LISTING_STATUSES as readonly string[]).includes(status)) {
    return { eligible: false, reason: `Website Listing Status "${listingStatusLabel(status)}" is never published` }
  }
  return { eligible: true }
}

export type DevelopmentUnitCounts = {
  /** Every associated unit Listing. */
  totalUnits: number
  /** Units whose listing_status is in AVAILABLE_LISTING_STATUSES. */
  unitsAvailable: number
  /** Units with no listing_status yet; the caller decides whether that blocks a sync. */
  unitsWithoutListingStatus: string[]
}

/** Replaces stored total_units / units_available: both are computed from the associated Listings. */
export function computeDevelopmentUnitCounts(bundle: DevelopmentBundle): DevelopmentUnitCounts {
  return {
    totalUnits: bundle.units.length,
    unitsAvailable: bundle.units.filter(
      (unit) =>
        unit.unit.listing_status !== null &&
        (AVAILABLE_LISTING_STATUSES as readonly string[]).includes(unit.unit.listing_status)
    ).length,
    unitsWithoutListingStatus: bundle.units.filter((unit) => unit.unit.listing_status === null).map((unit) => unit.id),
  }
}
