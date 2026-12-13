/**
 * HubSpot object types used by the listings pipeline.
 *
 * DEVELOPMENT_OBJECT is the one place that decides which HubSpot object stores Developments
 * (parent buildings). Change it here; nothing else hard-codes `0-970`. There is deliberately no
 * runtime fallback to another object type.
 *
 * Decision (user, 2026-12-13): Developments are the HubSpot Projects object `0-970`, activated and
 * renamed "Developments" in HubSpot. No alternative object type.
 *
 * Verified 2026-12-13 against portal 46095216 (schemas + v4 association labels):
 * - Listings `0-420`: readable (`crm.objects.listings.read`).
 * - Projects `0-970`: readable after the Projects scopes were added (records, properties, schema).
 *   Without them, records and `/crm/v3/properties/0-970` return 403 MISSING_SCOPES, and the error names
 *   the scopes in `DEVELOPMENT_OBJECT.scopes`. `/crm/v3/pipelines/0-970` returns no pipelines yet.
 * - Association type IDs below are HUBSPOT_DEFINED and unlabeled.
 */

/** Scopes named in 403 errors: `required` for this read library, `later` for Phase 4 write-back. */
export type ScopeHint = { readonly required: readonly string[]; readonly later: readonly string[] }

export const LISTING_OBJECT = {
  kind: 'listing',
  objectTypeId: '0-420',
  label: 'Listing',
  scopes: { required: ['crm.objects.listings.read'], later: ['crm.objects.listings.write'] },
} as const satisfies { scopes: ScopeHint } & Record<string, unknown>

export const DEVELOPMENT_OBJECT = {
  kind: 'development',
  objectTypeId: '0-970',
  label: 'Development (HubSpot Projects object)',
  scopes: {
    required: ['crm.objects.projects.read', 'crm.schemas.projects.read'],
    later: ['crm.objects.projects.write'],
  },
} as const satisfies { scopes: ScopeHint } & Record<string, unknown>

/** Files v3 metadata + signed URLs for private (HIDDEN_PRIVATE) record attachments. */
export const FILES_SCOPES: ScopeHint = { required: ['files.read', 'files.ui_hidden.read'], later: [] }

export const NOTE_OBJECT_TYPE_ID = '0-46'

/** Companies: the developer of a Development is the Project's associated company. */
export const COMPANY_OBJECT_TYPE_ID = '0-2'
export const COMPANY_SCOPES: ScopeHint = { required: ['crm.objects.companies.read'], later: [] }

export const ASSOCIATION_TYPE_IDS = {
  listingToDevelopment: 1321,
  developmentToListing: 1320,
  /** Symmetric and unlabeled: it carries no parent/child direction. */
  listingToListing: 949,
  listingToNote: 898,
  developmentToNote: 1248,
  /** Project → Company, label "Primary" (verified 2026-12-13 via /crm/v4/associations/0-970/0-2/labels). */
  developmentToCompanyPrimary: 1299,
  /** Project → Company, unlabeled. */
  developmentToCompany: 1236,
} as const

export type ListingObjectTypeId = (typeof LISTING_OBJECT)['objectTypeId']
export type DevelopmentObjectTypeId = (typeof DEVELOPMENT_OBJECT)['objectTypeId']
export type PipelineObjectKind = 'listing' | 'development'

export type PipelineObject = typeof LISTING_OBJECT | typeof DEVELOPMENT_OBJECT

/** Accepts an object type id (`0-420`) or a kind (`listing`, `development`). Throws on anything else. */
export function resolvePipelineObject(input: string): PipelineObject {
  const value = input.trim().toLowerCase()
  if (value === LISTING_OBJECT.objectTypeId || value === 'listing' || value === 'listings') return LISTING_OBJECT
  if (value === DEVELOPMENT_OBJECT.objectTypeId || value === 'development' || value === 'developments') {
    return DEVELOPMENT_OBJECT
  }
  throw new Error(
    `Unknown object type "${input}". Use ${LISTING_OBJECT.objectTypeId} (listing) or ` +
      `${DEVELOPMENT_OBJECT.objectTypeId} (development).`
  )
}
