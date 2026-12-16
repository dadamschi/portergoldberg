/**
 * Typed reads of Listing and Development records, including the fetch-by-`website_status` query
 * the Phase 4 sync engine runs.
 */

import { HUBSPOT_CLIENT_ID } from '../constants'
import { hubspotGet, hubspotSearch, type SearchFilter } from './http'
import {
  BUILDING_PROPERTIES,
  DEVELOPMENT_COPY_PROPERTIES,
  LISTING_COPY_PROPERTIES,
  NATIVE_DEVELOPMENT_PROPERTIES,
  NATIVE_LISTING_PROPERTIES,
  SHARED_SYNC_PROPERTIES,
  UNIT_PROPERTIES,
  type BuildingProperties,
  type DevelopmentCopyProperties,
  type ListingCopyProperties,
  type NativeDevelopmentProperties,
  type NativeListingProperties,
  type PropertyValues,
  type ReadSpec,
  type SharedSyncProperties,
  type UnitProperties,
  type WebsiteStatus,
  isWebsiteStatus,
  readTextValue,
} from './listing-properties'
import {
  DEVELOPMENT_OBJECT,
  LISTING_OBJECT,
  type DevelopmentObjectTypeId,
  type ListingObjectTypeId,
  type PipelineObject,
} from './object-types'
import {
  expectArray,
  expectId,
  expectObject,
  expectPropertyBag,
  expectString,
  HubSpotResponseShapeError,
  nextAfter,
} from './parse'

export type RecordRef = { objectTypeId: string; id: string }

type RecordBase = {
  id: string
  /** HubSpot app link for humans (Slack messages, ai_sync_notes). */
  appUrl: string
  createdAt: string
  updatedAt: string
  /** Requested property names that are not defined on the object in this portal yet. */
  missingDefinitions: string[]
}

export type ListingRecord = RecordBase & {
  kind: 'listing'
  objectTypeId: ListingObjectTypeId
  native: NativeListingProperties
  sync: SharedSyncProperties
  unit: UnitProperties
  /** Website Copy fields, raw as HubSpot returns them (lib/ai/copy-fields.ts normalizes and parses them). */
  copy: ListingCopyProperties
}

export type DevelopmentRecord = RecordBase & {
  kind: 'development'
  objectTypeId: DevelopmentObjectTypeId
  native: NativeDevelopmentProperties
  sync: SharedSyncProperties
  building: BuildingProperties
  /** Website Copy fields, raw as HubSpot returns them (lib/ai/copy-fields.ts normalizes and parses them). */
  copy: DevelopmentCopyProperties
}

export type PipelineRecord = ListingRecord | DevelopmentRecord

/** Display name for logs and manifests. */
export function recordName(record: PipelineRecord): string | null {
  return record.native.hs_name
}

// ---------------------------------------------------------------------------------------------
// Property definitions
// ---------------------------------------------------------------------------------------------

/**
 * Names of every property defined on the object (built-in and custom), from the object schema.
 */
export async function getPropertyDefinitionNames(object: PipelineObject): Promise<ReadonlySet<string>> {
  const path = `/crm/v3/schemas/${object.objectTypeId}`
  const schema = await hubspotGet(path, { scopes: object.scopes })
  const properties = expectArray(schema.properties, `GET ${path} properties`)
  const names = new Set<string>()
  for (const [index, raw] of properties.entries()) {
    names.add(expectString(expectObject(raw, `GET ${path} properties[${index}]`), 'name', `GET ${path} properties[${index}]`))
  }
  if (!names.has('hs_object_id')) {
    throw new HubSpotResponseShapeError(`GET ${path}`, 'schema has no hs_object_id property; wrong object type?')
  }
  return names
}

function specNames(...specMaps: Record<string, ReadSpec>[]): string[] {
  return specMaps.flatMap((specs) => Object.keys(specs))
}

const LISTING_PROPERTY_NAMES = specNames(NATIVE_LISTING_PROPERTIES, SHARED_SYNC_PROPERTIES, UNIT_PROPERTIES, LISTING_COPY_PROPERTIES)
const DEVELOPMENT_PROPERTY_NAMES = specNames(NATIVE_DEVELOPMENT_PROPERTIES, SHARED_SYNC_PROPERTIES, BUILDING_PROPERTIES, DEVELOPMENT_COPY_PROPERTIES)

/** Every property name the pipeline reads for an object, in catalog order. */
export function requestedPropertyNames(object: PipelineObject): string[] {
  return object.kind === 'listing' ? [...LISTING_PROPERTY_NAMES] : [...DEVELOPMENT_PROPERTY_NAMES]
}

// ---------------------------------------------------------------------------------------------
// Value parsing
// ---------------------------------------------------------------------------------------------

type ParsedValue = string | number | boolean | string[] | null

/** File-property values: one HubSpot file id, or several separated by `;`. */
function parseFileIds(name: string, raw: string, context: string): string[] | null {
  const ids = raw
    .split(';')
    .map((id) => id.trim())
    .filter((id) => id.length > 0)
  for (const id of ids) {
    if (!/^\d+$/.test(id)) {
      throw new HubSpotResponseShapeError(context, `file property "${name}" holds a non-numeric file id "${id}"`)
    }
  }
  return ids.length > 0 ? ids : null
}

function parseValue(name: string, spec: ReadSpec, raw: string | null, context: string): ParsedValue {
  if (raw === null || raw === '') return null
  switch (spec.type) {
    case 'string':
      return spec.fieldType === 'file' ? parseFileIds(name, raw, context) : readTextValue(spec, raw)
    case 'number': {
      const value = Number(raw)
      if (!Number.isFinite(value)) {
        throw new HubSpotResponseShapeError(context, `property "${name}" should be numeric, got "${raw}"`)
      }
      return value
    }
    case 'datetime':
      if (Number.isNaN(Date.parse(raw))) {
        throw new HubSpotResponseShapeError(context, `property "${name}" should be a date, got "${raw}"`)
      }
      return raw
    case 'bool':
      if (raw === 'true') return true
      if (raw === 'false') return false
      throw new HubSpotResponseShapeError(context, `property "${name}" should be "true" or "false", got "${raw}"`)
    case 'enumeration': {
      const allowed = spec.options.map((option) => option.value)
      if (!allowed.includes(raw)) {
        throw new Error(
          `${context}: property "${name}" has value "${raw}", which is not one of [${allowed.join(', ')}]. ` +
            'Fix the option in HubSpot or update lib/hubspot/listing-properties.ts.'
        )
      }
      return raw
    }
  }
}

function parsePropertyValues<T extends Record<string, ReadSpec>>(
  specs: T,
  bag: Record<string, string | null>,
  defined: ReadonlySet<string>,
  missing: string[],
  context: string
): PropertyValues<T> {
  const values: Record<string, ParsedValue> = {}
  for (const [name, spec] of Object.entries(specs)) {
    if (!defined.has(name)) {
      values[name] = null
      missing.push(name)
      continue
    }
    if (!(name in bag)) {
      throw new HubSpotResponseShapeError(
        context,
        `property "${name}" is defined but HubSpot did not return it (sensitive-data scope missing?)`
      )
    }
    values[name] = parseValue(name, spec, bag[name], context)
  }
  // Every key of `specs` was assigned above with a value validated against its spec.
  return values as PropertyValues<T>
}

/**
 * Website Copy properties are never optional: a missing definition would read as "empty" and Generate AI Draft
 * would write AI copy over text the agents expect to see (user decision 2026-12-16). So a missing one throws.
 */
function parseRequiredPropertyValues<T extends Record<string, ReadSpec>>(
  specs: T,
  bag: Record<string, string | null>,
  defined: ReadonlySet<string>,
  objectLabel: string,
  context: string
): PropertyValues<T> {
  const missing = Object.keys(specs).filter((name) => !defined.has(name))
  if (missing.length > 0) {
    throw new Error(
      `${context}: the Website Copy propert${missing.length === 1 ? 'y' : 'ies'} ${missing.join(', ')} ` +
        `${missing.length === 1 ? 'is' : 'are'} not defined on ${objectLabel} in HubSpot. Create the Website Copy group first ` +
        '(npx tsx scripts/hubspot-listing-properties.ts prints the payloads; --apply needs the user\'s approval).'
    )
  }
  const unused: string[] = []
  return parsePropertyValues(specs, bag, defined, unused, context)
}

type RecordEnvelope = { id: string; createdAt: string; updatedAt: string; properties: Record<string, string | null> }

function parseEnvelope(raw: unknown, context: string): RecordEnvelope {
  const obj = expectObject(raw, context)
  return {
    id: expectId(obj, 'id', context),
    createdAt: expectString(obj, 'createdAt', context),
    updatedAt: expectString(obj, 'updatedAt', context),
    properties: expectPropertyBag(obj.properties, `${context} properties`),
  }
}

function appUrl(objectTypeId: string, id: string): string {
  return `https://app.hubspot.com/contacts/${HUBSPOT_CLIENT_ID}/record/${objectTypeId}/${id}`
}

function toListing(envelope: RecordEnvelope, defined: ReadonlySet<string>, context: string): ListingRecord {
  const missing: string[] = []
  return {
    kind: 'listing',
    objectTypeId: LISTING_OBJECT.objectTypeId,
    id: envelope.id,
    appUrl: appUrl(LISTING_OBJECT.objectTypeId, envelope.id),
    createdAt: envelope.createdAt,
    updatedAt: envelope.updatedAt,
    native: parsePropertyValues(NATIVE_LISTING_PROPERTIES, envelope.properties, defined, missing, context),
    sync: parsePropertyValues(SHARED_SYNC_PROPERTIES, envelope.properties, defined, missing, context),
    unit: parsePropertyValues(UNIT_PROPERTIES, envelope.properties, defined, missing, context),
    copy: parseRequiredPropertyValues(LISTING_COPY_PROPERTIES, envelope.properties, defined, LISTING_OBJECT.label, context),
    missingDefinitions: missing,
  }
}

function toDevelopment(envelope: RecordEnvelope, defined: ReadonlySet<string>, context: string): DevelopmentRecord {
  const missing: string[] = []
  return {
    kind: 'development',
    objectTypeId: DEVELOPMENT_OBJECT.objectTypeId,
    id: envelope.id,
    appUrl: appUrl(DEVELOPMENT_OBJECT.objectTypeId, envelope.id),
    createdAt: envelope.createdAt,
    updatedAt: envelope.updatedAt,
    native: parsePropertyValues(NATIVE_DEVELOPMENT_PROPERTIES, envelope.properties, defined, missing, context),
    sync: parsePropertyValues(SHARED_SYNC_PROPERTIES, envelope.properties, defined, missing, context),
    building: parsePropertyValues(BUILDING_PROPERTIES, envelope.properties, defined, missing, context),
    copy: parseRequiredPropertyValues(DEVELOPMENT_COPY_PROPERTIES, envelope.properties, defined, DEVELOPMENT_OBJECT.label, context),
    missingDefinitions: missing,
  }
}

// ---------------------------------------------------------------------------------------------
// Fetch by id
// ---------------------------------------------------------------------------------------------

async function fetchEnvelope(object: PipelineObject, id: string, defined: ReadonlySet<string>): Promise<RecordEnvelope> {
  if (!/^\d+$/.test(id)) throw new Error(`HubSpot record id must be numeric, got "${id}"`)
  const names = requestedPropertyNames(object).filter((name) => defined.has(name))
  const path = `/crm/v3/objects/${object.objectTypeId}/${id}?properties=${encodeURIComponent(names.join(','))}`
  const json = await hubspotGet(path, { scopes: object.scopes })
  const envelope = parseEnvelope(json, `GET ${object.label} ${id}`)
  if (envelope.id !== id) {
    throw new HubSpotResponseShapeError(`GET ${object.label} ${id}`, `response id ${envelope.id} does not match`)
  }
  return envelope
}

export async function fetchListing(id: string, defined: ReadonlySet<string>): Promise<ListingRecord> {
  const envelope = await fetchEnvelope(LISTING_OBJECT, id, defined)
  return toListing(envelope, defined, `Listing ${id}`)
}

export async function fetchDevelopment(id: string, defined: ReadonlySet<string>): Promise<DevelopmentRecord> {
  const envelope = await fetchEnvelope(DEVELOPMENT_OBJECT, id, defined)
  return toDevelopment(envelope, defined, `${DEVELOPMENT_OBJECT.label} ${id}`)
}

// ---------------------------------------------------------------------------------------------
// List all (paginated GET)
// ---------------------------------------------------------------------------------------------

const LIST_PAGE_SIZE = 100

async function listEnvelopes(object: PipelineObject): Promise<{ envelopes: RecordEnvelope[]; defined: ReadonlySet<string> }> {
  const defined = await getPropertyDefinitionNames(object)
  const properties = requestedPropertyNames(object).filter((name) => defined.has(name))
  const envelopes: RecordEnvelope[] = []
  let after: string | null = null
  do {
    const params = new URLSearchParams({ limit: String(LIST_PAGE_SIZE), properties: properties.join(',') })
    if (after) params.set('after', after)
    const path = `/crm/v3/objects/${object.objectTypeId}?${params.toString()}`
    const response = await hubspotGet(path, { scopes: object.scopes })
    const context = `list ${object.label}`
    for (const [index, raw] of expectArray(response.results, `${context} results`).entries()) {
      envelopes.push(parseEnvelope(raw, `${context} results[${index}]`))
    }
    after = nextAfter(response, context)
  } while (after)
  return { envelopes, defined }
}

/** Every Listing in the portal (for discovery and dry runs; the sync engine filters by website_status). */
export async function listListings(): Promise<ListingRecord[]> {
  const { envelopes, defined } = await listEnvelopes(LISTING_OBJECT)
  return envelopes.map((envelope) => toListing(envelope, defined, `Listing ${envelope.id}`))
}

/** Every Development in the portal. */
export async function listDevelopments(): Promise<DevelopmentRecord[]> {
  const { envelopes, defined } = await listEnvelopes(DEVELOPMENT_OBJECT)
  return envelopes.map((envelope) => toDevelopment(envelope, defined, `${DEVELOPMENT_OBJECT.label} ${envelope.id}`))
}

// ---------------------------------------------------------------------------------------------
// Search by website_status
// ---------------------------------------------------------------------------------------------

const SEARCH_PAGE_SIZE = 100

export type WebsiteStatusQuery = {
  /** One or more website_status values (IN). */
  statuses: readonly WebsiteStatus[]
  /** Only records with hs_lastmodifieddate at or after this ISO time (the incremental sync window). */
  modifiedSince?: string
}

function searchFilters(query: WebsiteStatusQuery): SearchFilter[] {
  if (query.statuses.length === 0) throw new Error('website_status search needs at least one status')
  const filters: SearchFilter[] = [
    query.statuses.length === 1
      ? { propertyName: 'website_status', operator: 'EQ', value: query.statuses[0] }
      : { propertyName: 'website_status', operator: 'IN', values: [...query.statuses] },
  ]
  if (query.modifiedSince !== undefined) {
    const ms = Date.parse(query.modifiedSince)
    if (Number.isNaN(ms)) throw new Error(`modifiedSince must be an ISO date, got "${query.modifiedSince}"`)
    filters.push({ propertyName: 'hs_lastmodifieddate', operator: 'GTE', value: String(ms) })
  }
  return filters
}

async function searchEnvelopes(object: PipelineObject, query: WebsiteStatusQuery): Promise<{
  envelopes: RecordEnvelope[]
  defined: ReadonlySet<string>
}> {
  const defined = await getPropertyDefinitionNames(object)
  if (!defined.has('website_status')) {
    throw new Error(
      `"website_status" is not defined on ${object.label} (${object.objectTypeId}). Create the website ` +
        'properties first: npx tsx scripts/hubspot-listing-properties.ts'
    )
  }
  const properties = requestedPropertyNames(object).filter((name) => defined.has(name))
  const filters = searchFilters(query)
  const envelopes: RecordEnvelope[] = []
  let after: string | null = null
  do {
    const response = await hubspotSearch(
      object.objectTypeId,
      {
        filterGroups: [{ filters }],
        properties,
        sorts: [{ propertyName: 'hs_lastmodifieddate', direction: 'ASCENDING' }],
        limit: SEARCH_PAGE_SIZE,
        ...(after ? { after } : {}),
      },
      { scopes: object.scopes }
    )
    const context = `search ${object.label} website_status in [${query.statuses.join(', ')}]`
    for (const [index, raw] of expectArray(response.results, `${context} results`).entries()) {
      envelopes.push(parseEnvelope(raw, `${context} results[${index}]`))
    }
    after = nextAfter(response, context)
  } while (after)
  return { envelopes, defined }
}

export async function searchListingsByWebsiteStatus(status: WebsiteStatus | WebsiteStatusQuery): Promise<ListingRecord[]> {
  const query = typeof status === 'string' ? { statuses: [status] } : status
  const { envelopes, defined } = await searchEnvelopes(LISTING_OBJECT, query)
  return envelopes.map((envelope) => toListing(envelope, defined, `Listing ${envelope.id}`))
}

export async function searchDevelopmentsByWebsiteStatus(status: WebsiteStatus | WebsiteStatusQuery): Promise<DevelopmentRecord[]> {
  const query = typeof status === 'string' ? { statuses: [status] } : status
  const { envelopes, defined } = await searchEnvelopes(DEVELOPMENT_OBJECT, query)
  return envelopes.map((envelope) => toDevelopment(envelope, defined, `${DEVELOPMENT_OBJECT.label} ${envelope.id}`))
}

// ---------------------------------------------------------------------------------------------
// Website Copy re-read (Generate AI Draft reads the copy again right before it writes AI fills)
// ---------------------------------------------------------------------------------------------

export type CopyBagsById<T> = Map<string, T>

/**
 * Current Website Copy values of several records of one object, one CRM search per 100 ids
 * (`hs_object_id IN [...]`, a read; lib/hubspot sends no other POSTs). Every id must come back.
 */
async function fetchCopyBags<T extends Record<string, ReadSpec>>(object: PipelineObject, specs: T, ids: readonly string[]): Promise<CopyBagsById<PropertyValues<T>>> {
  const result: CopyBagsById<PropertyValues<T>> = new Map()
  if (ids.length === 0) return result
  for (const id of ids) if (!/^\d+$/.test(id)) throw new Error(`HubSpot record id must be numeric, got "${id}"`)
  const defined = await getPropertyDefinitionNames(object)
  const unique = [...new Set(ids)]
  for (let start = 0; start < unique.length; start += SEARCH_PAGE_SIZE) {
    const chunk = unique.slice(start, start + SEARCH_PAGE_SIZE)
    const response = await hubspotSearch(
      object.objectTypeId,
      { filterGroups: [{ filters: [{ propertyName: 'hs_object_id', operator: 'IN', values: chunk }] }], properties: Object.keys(specs), limit: SEARCH_PAGE_SIZE },
      { scopes: object.scopes }
    )
    const context = `re-read Website Copy of ${object.label}`
    for (const [index, raw] of expectArray(response.results, `${context} results`).entries()) {
      const envelope = parseEnvelope(raw, `${context} results[${index}]`)
      result.set(envelope.id, parseRequiredPropertyValues(specs, envelope.properties, defined, object.label, `${object.label} ${envelope.id}`))
    }
  }
  const missing = unique.filter((id) => !result.has(id))
  if (missing.length > 0) throw new Error(`Re-reading Website Copy: HubSpot returned no ${object.label} for id(s) ${missing.join(', ')}`)
  return result
}

export function fetchListingCopy(ids: readonly string[]): Promise<CopyBagsById<ListingCopyProperties>> {
  return fetchCopyBags(LISTING_OBJECT, LISTING_COPY_PROPERTIES, ids)
}

export function fetchDevelopmentCopy(ids: readonly string[]): Promise<CopyBagsById<DevelopmentCopyProperties>> {
  return fetchCopyBags(DEVELOPMENT_OBJECT, DEVELOPMENT_COPY_PROPERTIES, ids)
}

// ---------------------------------------------------------------------------------------------
// website_status history (idempotency key for the sync engine)
// ---------------------------------------------------------------------------------------------

export type WebsiteStatusChange = {
  value: WebsiteStatus | null
  /** ISO time the current value was set (latest history entry). */
  changedAt: string
}

/** The current website_status and when it was set, from `propertiesWithHistory` (GET). */
export async function fetchWebsiteStatusChange(object: PipelineObject, id: string): Promise<WebsiteStatusChange> {
  if (!/^\d+$/.test(id)) throw new Error(`HubSpot record id must be numeric, got "${id}"`)
  const path = `/crm/v3/objects/${object.objectTypeId}/${id}?properties=website_status&propertiesWithHistory=website_status`
  const json = await hubspotGet(path, { scopes: object.scopes })
  const context = `GET ${object.label} ${id} website_status history`
  const history = expectArray(expectObject(json.propertiesWithHistory, `${context} propertiesWithHistory`).website_status, context)
  if (history.length === 0) {
    throw new HubSpotResponseShapeError(context, 'website_status has no history; set Website Status on the record first')
  }
  const latest = expectObject(history[0], `${context}[0]`)
  const raw = expectString(latest, 'value', `${context}[0]`)
  const changedAt = expectString(latest, 'timestamp', `${context}[0]`)
  if (Number.isNaN(Date.parse(changedAt))) throw new HubSpotResponseShapeError(context, `timestamp "${changedAt}" is not a date`)
  if (raw === '') return { value: null, changedAt }
  if (!isWebsiteStatus(raw)) {
    throw new Error(`${context}: value "${raw}" is not a known website_status. Update lib/hubspot/listing-properties.ts.`)
  }
  return { value: raw, changedAt }
}
