/**
 * HubSpot property catalog for the listings pipeline: the only place that defines custom property
 * names, types and dropdown values. Read helpers derive their typed values from it and the
 * property-creation script builds its payloads from it.
 *
 * Matches the property design the user approved on 2026-12-13:
 * - Reuse built-ins (never duplicated): Listings hs_price, hs_bedrooms, hs_bathrooms, hs_square_footage,
 *   hs_address_1, hs_city, hs_zip, hs_neighborhood; Projects hs_name (building name AND street address),
 *   hs_description, hs_target_due_date.
 *   hs_pipeline / hs_pipeline_stage stay with the agents' project tracking and are not used here.
 * - Create on both objects (identical names and options): SHARED_SYNC_PROPERTIES.
 * - Create on Projects only: BUILDING_PROPERTIES. Create on Listings only: UNIT_PROPERTIES.
 * - Website Copy group (2026-12-16): DEVELOPMENT_COPY_PROPERTIES (Projects), LISTING_COPY_PROPERTIES (Listings).
 * - Not stored: total units and units available are computed from the associated Listings.
 * - Projects building_city (added 2026-12-13) is the Development's city.
 * - File properties (fieldType file, value = HubSpot file id(s)): Listings floor_plan (primary floor plan
 *   input) and brochure, Projects brochure. Note attachments are a secondary input. `building_address` was
 *   archived. The legacy Listing property `jameson_brochure_link` is deliberately not read.
 */

import { DEVELOPMENT_OBJECT, LISTING_OBJECT, type PipelineObject } from './object-types'

type EnumOption = { readonly value: string; readonly label: string }

/** What the read side needs to parse a value. HubSpot returns every value as a string or null. */
export type ReadSpec =
  /**
   * `fieldType: 'file'` values are HubSpot file ids and parse to `string[]`. `upperCase` values are read in
   * capitals (HubSpot keeps what the agent typed).
   */
  | { readonly type: 'string'; readonly fieldType?: 'text' | 'textarea' | 'file'; readonly upperCase?: true }
  | { readonly type: 'number' }
  | { readonly type: 'datetime' }
  | { readonly type: 'enumeration'; readonly options: readonly EnumOption[] }
  /** HubSpot checkbox (`booleancheckbox`): "true" / "false". */
  | { readonly type: 'bool' }

type CreateFields = {
  readonly label: string
  readonly description: string
  readonly hasUniqueValue?: boolean
}

/** A custom property this pipeline asks HubSpot to create. */
export type CustomPropertySpec =
  | (CreateFields & { readonly type: 'string'; readonly fieldType: 'text' | 'textarea' | 'file'; readonly upperCase?: true })
  | (CreateFields & { readonly type: 'number'; readonly fieldType: 'number' })
  | (CreateFields & { readonly type: 'datetime'; readonly fieldType: 'date' })
  | (CreateFields & { readonly type: 'enumeration'; readonly fieldType: 'select'; readonly options: readonly EnumOption[] })
  | (CreateFields & { readonly type: 'bool'; readonly fieldType: 'booleancheckbox' })

type SpecValue<S> = S extends { readonly fieldType: 'file' }
  ? string[]
  : S extends { readonly type: 'enumeration'; readonly options: readonly (infer O)[] }
    ? O extends { readonly value: infer V }
      ? V
      : never
    : S extends { readonly type: 'number' }
      ? number
      : S extends { readonly type: 'bool' }
        ? boolean
        : string

/** Parsed values for a spec map. `null` means empty in HubSpot (or the property is not defined yet). */
export type PropertyValues<T extends Record<string, ReadSpec>> = { -readonly [K in keyof T]: SpecValue<T[K]> | null }

// ---------------------------------------------------------------------------------------------
// Dropdown options (internal values are what the API reads and writes)
// ---------------------------------------------------------------------------------------------

export const WEBSITE_STATUS_OPTIONS = [
  { value: 'internal_only', label: 'Internal Only' },
  { value: 'generate_ai_draft', label: 'Generate AI Draft' },
  { value: 'draft_ready', label: 'Draft Ready' },
  { value: 'publish_to_website', label: 'Publish to Website' },
  { value: 'published', label: 'Published' },
  { value: 'unpublish', label: 'Unpublish' },
  { value: 'sync_error', label: 'Sync Error' },
] as const

export const PROJECT_TYPE_OPTIONS = [
  { value: 'new_construction', label: 'New Construction' },
  { value: 'gut_rehab', label: 'Gut Rehab' },
  { value: 'teardown', label: 'Teardown' },
] as const

/**
 * Optional (user decision 2026-12-15). Agents use it for paperwork (condo documents, a plat of survey). A
 * Listing is a development unit because it is associated with a Project, never because of this field.
 */
export const LISTING_TYPE_OPTIONS = [
  { value: 'sfh', label: 'SFH' },
  { value: 'condo', label: 'Condo' },
] as const

export const LISTING_STATUS_OPTIONS = [
  { value: 'coming_soon', label: 'Coming Soon' },
  { value: 'packaging_prep', label: 'Packaging & Prep' },
  { value: 'active', label: 'Active' },
  { value: 'under_contract', label: 'Under Contract' },
  { value: 'sold', label: 'Sold' },
  { value: 'off_market', label: 'Off-Market' },
] as const

/** Native `hs_listing_type` options, as defined in portal 46095216 on 2026-12-13. */
export const HS_LISTING_TYPE_OPTIONS = [
  { value: 'house', label: 'House' },
  { value: 'townhouse', label: 'Townhouse' },
  { value: 'multi_family', label: 'Multi-family' },
  { value: 'condos_co_ops', label: 'Condos/co-ops' },
  { value: 'lots_land', label: 'Lots/land' },
  { value: 'apartments', label: 'Apartments' },
  { value: 'manufactured', label: 'Manufactured' },
] as const

export type WebsiteStatus = (typeof WEBSITE_STATUS_OPTIONS)[number]['value']
export type ProjectType = (typeof PROJECT_TYPE_OPTIONS)[number]['value']
export type ListingType = (typeof LISTING_TYPE_OPTIONS)[number]['value']
export type ListingStatus = (typeof LISTING_STATUS_OPTIONS)[number]['value']
export type HsListingType = (typeof HS_LISTING_TYPE_OPTIONS)[number]['value']

/** A text property's value as the pipeline reads it (`upperCase` specs in capitals). */
export function readTextValue(spec: Extract<ReadSpec, { type: 'string' }>, raw: string): string {
  return spec.upperCase ? raw.toUpperCase() : raw
}

export function isWebsiteStatus(value: string): value is WebsiteStatus {
  return WEBSITE_STATUS_OPTIONS.some((option) => option.value === value)
}

/** Listing statuses that are never published, whatever the Development's website_status. */
export const NEVER_PUBLISHED_LISTING_STATUSES = ['packaging_prep', 'off_market'] as const satisfies readonly ListingStatus[]

/** Listing statuses counted as "units available" on a Development. */
export const AVAILABLE_LISTING_STATUSES = ['coming_soon', 'active'] as const satisfies readonly ListingStatus[]

export function listingStatusLabel(status: ListingStatus): string {
  const option = LISTING_STATUS_OPTIONS.find((candidate) => candidate.value === status)
  if (!option) throw new Error(`Unknown listing_status "${status}"`)
  return option.label
}

// ---------------------------------------------------------------------------------------------
// Custom properties
// ---------------------------------------------------------------------------------------------

/**
 * Created on BOTH Projects (0-970) and Listings (0-420) with identical names and options.
 * HubSpot is the agents' only editing surface, so labels and descriptions are written for them:
 * fields the sync writes say so and say "do not edit".
 */
export const SHARED_SYNC_PROPERTIES = {
  website_status: {
    label: 'Website Status',
    type: 'enumeration',
    fieldType: 'select',
    options: WEBSITE_STATUS_OPTIONS,
    description:
      'Controls the website page. On a Development, choose "Generate AI Draft" to build draft pages from the ' +
      'building and its units, "Publish to Website" to make the reviewed drafts live, or "Unpublish" to take ' +
      'them down. On a unit, "Internal Only" keeps that unit off the website. "Draft Ready", "Published" and ' +
      '"Sync Error" are set by the website sync.',
  },
  sanity_id: {
    label: 'Website Record ID',
    type: 'string',
    fieldType: 'text',
    hasUniqueValue: true,
    description: 'Set by the website sync (Sanity document ID). Do not edit.',
  },
  website_preview_url: {
    label: 'Website Preview Link',
    type: 'string',
    fieldType: 'text',
    description: 'Set by the website sync. Open this link to review the draft page before publishing.',
  },
  live_website_url: {
    label: 'Live Website Link',
    type: 'string',
    fieldType: 'text',
    description: 'Set by the website sync when the page goes live on portergoldberg.com.',
  },
  photo_gallery_url: {
    label: 'Photo Gallery Link',
    type: 'string',
    fieldType: 'text',
    description: "Optional. Paste a shared Google Drive or Dropbox folder link to the photographer's high-resolution photos.",
  },
  revision_notes: {
    label: 'Revision Notes',
    type: 'string',
    fieldType: 'textarea',
    description:
      'Optional. Guides the AI when Generate AI Draft fills empty Website Copy fields (e.g. "Emphasize the roof ' +
      'deck and Lincoln Park schools") and can correct room sizes. The AI never replaces filled copy: for new AI ' +
      'wording, clear that Website Copy field, then set Website Status to "Generate AI Draft".',
  },
  ai_sync_notes: {
    label: 'AI Sync Notes',
    type: 'string',
    fieldType: 'textarea',
    description: 'Set by the website sync: what was extracted, warnings to check, and any errors. Do not edit.',
  },
  website_out_of_date: {
    label: 'Website Out of Date',
    type: 'bool',
    fieldType: 'booleancheckbox',
    description:
      'Set by the website sync: checked when this record changed in a way the website draft or live page does ' +
      'not show yet (AI Sync Notes says what changed). Set Website Status to "Generate AI Draft" to update. Do not edit.',
  },
  last_synced_at: {
    label: 'Last Synced At',
    type: 'datetime',
    fieldType: 'date',
    description: 'Set by the website sync: time of the last successful sync. Do not edit.',
  },
} as const satisfies Record<string, CustomPropertySpec>

/** Created on Projects (Developments) only: shared building data that every unit page inherits. */
export const BUILDING_PROPERTIES = {
  // The Development's city comes from the Project, never from unit addresses (corner and large buildings can
  // have units on different streets). Created 2026-12-13 with the user's approval.
  building_city: {
    label: 'Building City',
    type: 'string',
    fieldType: 'text',
    description: 'City of the building, e.g. Chicago. The website shows it with the address and neighborhood.',
  },
  building_zip: {
    label: 'Building Zip',
    type: 'string',
    fieldType: 'text',
    description: 'Zip code of the building, e.g. 60647.',
  },
  neighborhood: {
    label: 'Neighborhood',
    type: 'string',
    fieldType: 'text',
    description: 'Neighborhood shown on the website for the building (e.g. Logan Square).',
  },
  project_type: {
    label: 'Project Type',
    type: 'enumeration',
    fieldType: 'select',
    options: PROJECT_TYPE_OPTIONS,
    description: 'New Construction, Gut Rehab or Teardown.',
  },
  shared_amenities: {
    label: 'Shared Amenities',
    type: 'string',
    fieldType: 'textarea',
    description: 'Amenities every unit shares (e.g. roof deck, elevator, bike room). One per line.',
  },
  finish_highlights: {
    label: 'Finish Highlights',
    type: 'string',
    fieldType: 'textarea',
    description: 'Finishes shared across units (cabinetry, counters, flooring, appliances). One per line.',
  },
  brochure: {
    label: 'Brochure',
    type: 'string',
    fieldType: 'file',
    description: 'Upload the building brochure or flipbook as a PDF. It is offered as a download on the website.',
  },
} as const satisfies Record<string, CustomPropertySpec>

/** Created on Listings only: unit data. A Development unit inherits building data and overrides only these. */
export const UNIT_PROPERTIES = {
  listing_type: {
    label: 'Website Listing Type',
    type: 'enumeration',
    fieldType: 'select',
    options: LISTING_TYPE_OPTIONS,
    description: 'Optional. SFH or Condo. A unit in a Project can be Condo or empty.',
  },
  unit_number: {
    label: 'Unit Number',
    type: 'string',
    fieldType: 'text',
    // User decision 2026-12-14: always capitals on the website ("3n" → "3N").
    upperCase: true,
    description: 'Unit label as marketed, e.g. 1F, 2F, PH. Development units only.',
  },
  mls_number: {
    label: 'MLS Number',
    type: 'string',
    fieldType: 'text',
    description: 'MLS listing number, once listed. The live page updates after each sync.',
  },
  hoa_monthly: {
    label: 'Monthly HOA',
    type: 'number',
    fieldType: 'number',
    description: 'Monthly HOA dues in dollars.',
  },
  annual_taxes: {
    label: 'Annual Taxes',
    type: 'number',
    fieldType: 'number',
    description: 'Annual property taxes in dollars.',
  },
  parking: {
    label: 'Parking',
    type: 'string',
    fieldType: 'text',
    description: 'Parking, e.g. "1 garage space included".',
  },
  outdoor_space: {
    label: 'Outdoor Space',
    type: 'string',
    fieldType: 'text',
    description: 'Private outdoor space, e.g. "Private 300 sq ft roof deck".',
  },
  listing_status: {
    label: 'Website Listing Status',
    type: 'enumeration',
    fieldType: 'select',
    options: LISTING_STATUS_OPTIONS,
    description:
      'Sales status shown on the website. "Packaging & Prep" and "Off-Market" are never published. ' +
      'The live page updates after each sync.',
  },
  exposure: {
    label: 'Exposure',
    type: 'string',
    fieldType: 'text',
    description: 'Which way the unit faces, e.g. "South and East".',
  },
  unit_floor: {
    label: 'Unit Floor',
    type: 'string',
    fieldType: 'text',
    description: 'Floor the unit is on, e.g. 1, 2, 3, Garden, PH.',
  },
  floor_plan: {
    label: 'Floor Plan',
    type: 'string',
    fieldType: 'file',
    description:
      'Upload the unit floor plan as a PNG or JPG (a PDF is fine as well). The website reads the rooms and sizes from it.',
  },
  brochure: {
    label: 'Brochure',
    type: 'string',
    fieldType: 'file',
    description: 'Upload the listing brochure as a PDF. The website links to it from the listing, as it does today.',
  },
  // Parsed by lib/ai/floorplan/override.ts; when set it replaces the AI floor plan reading.
  rooms_override: {
    label: 'Rooms Override',
    type: 'string',
    fieldType: 'textarea',
    description:
      'Optional. Use when the AI gets the rooms wrong and a better floor plan image does not help: these rooms ' +
      'replace the ones read from the floor plan. One room per line: Room | Level | Size, optionally | Features, ' +
      "e.g. \"Kitchen | Main Level | 10' x 16'\". Level is Lower Level, Main Level, 2nd Floor, 3rd Floor or Roof Deck. " +
      'Then set Website Status to "Generate AI Draft" again.',
  },
} as const satisfies Record<string, CustomPropertySpec>

// ---------------------------------------------------------------------------------------------
// Website Copy (user decision 2026-12-16): the copy shown on the website lives in HubSpot. The AI only fills
// empty fields (Generate AI Draft); agents edit freely; the sync mirrors these into Sanity. Formats, limits and
// the Sanity paths are in lib/ai/copy-fields.ts (the registry). A copy property missing from the portal throws.
// ---------------------------------------------------------------------------------------------

const COPY_HINT = 'Shown on the website. Edit freely: the AI never replaces text here. Leave empty to have Generate AI Draft write it.'

/** Created on BOTH objects with identical names. */
const SHARED_COPY_PROPERTIES = {
  web_seo_title: {
    label: 'Website SEO Title',
    type: 'string',
    fieldType: 'text',
    description: `${COPY_HINT} The page title search engines show, up to 70 characters (60 or fewer is best).`,
  },
  web_seo_description: {
    label: 'Website SEO Description',
    type: 'string',
    fieldType: 'textarea',
    description: `${COPY_HINT} One sentence search engines show under the title, up to 200 characters (160 or fewer is best).`,
  },
} as const satisfies Record<string, CustomPropertySpec>

/** Created on Projects (Developments) only. */
export const DEVELOPMENT_COPY_PROPERTIES = {
  web_headline: {
    label: 'Website Headline',
    type: 'string',
    fieldType: 'text',
    description: `${COPY_HINT} The headline at the top of the building page, 1 to 20 words (6 to 12 reads best).`,
  },
  web_building_description: {
    label: 'Website Building Description',
    type: 'string',
    fieldType: 'textarea',
    description: `${COPY_HINT} The building story shown on the building page and every unit page. Separate paragraphs with a blank line.`,
  },
  web_finishes: {
    label: 'Website Finishes',
    type: 'string',
    fieldType: 'textarea',
    description:
      `${COPY_HINT} The finish lists. For each group, a heading line, then one "- item" line per finish; leave a blank ` +
      'line between groups, e.g. "Kitchen", "- Quartz counters", "- Wolf range", blank line, "Primary Bath", "- Heated floors".',
  },
  ...SHARED_COPY_PROPERTIES,
} as const satisfies Record<string, CustomPropertySpec>

/** Created on Listings only (units and standalone homes). */
export const LISTING_COPY_PROPERTIES = {
  web_description: {
    label: 'Website Description',
    type: 'string',
    fieldType: 'textarea',
    description: `${COPY_HINT} The description on this listing's page. Separate paragraphs with a blank line.`,
  },
  ...SHARED_COPY_PROPERTIES,
} as const satisfies Record<string, CustomPropertySpec>

export type DevelopmentCopyProperties = PropertyValues<typeof DEVELOPMENT_COPY_PROPERTIES>
export type ListingCopyProperties = PropertyValues<typeof LISTING_COPY_PROPERTIES>
export type DevelopmentCopyProperty = keyof typeof DEVELOPMENT_COPY_PROPERTIES
export type ListingCopyProperty = keyof typeof LISTING_COPY_PROPERTIES
export type CopyProperty = DevelopmentCopyProperty | ListingCopyProperty

// ---------------------------------------------------------------------------------------------
// Built-in properties the pipeline reads (never created or modified by this pipeline)
// ---------------------------------------------------------------------------------------------

export const NATIVE_LISTING_PROPERTIES = {
  hs_name: { type: 'string' },
  hs_address_1: { type: 'string' },
  hs_address_2: { type: 'string' },
  hs_city: { type: 'string' },
  hs_state_province: { type: 'string' },
  // Defined as a number in HubSpot; kept as the raw string so leading zeros survive.
  hs_zip: { type: 'string' },
  hs_neighborhood: { type: 'string' },
  hs_listing_type: { type: 'enumeration', options: HS_LISTING_TYPE_OPTIONS },
  hs_price: { type: 'number' },
  hs_bedrooms: { type: 'number' },
  // Agents use MLS "full.half" notation: 2.1 = 2 full baths + 1 half bath (not 2.1 baths).
  hs_bathrooms: { type: 'number' },
  hs_square_footage: { type: 'number' },
  hs_year_built: { type: 'number' },
  hs_lot_size: { type: 'number' },
  hs_lastmodifieddate: { type: 'datetime' },
} as const satisfies Record<string, ReadSpec>

export const NATIVE_DEVELOPMENT_PROPERTIES = {
  hs_name: { type: 'string' },
  hs_description: { type: 'string' },
  hs_target_due_date: { type: 'datetime' },
  hs_lastmodifieddate: { type: 'datetime' },
} as const satisfies Record<string, ReadSpec>

export type SharedSyncProperties = PropertyValues<typeof SHARED_SYNC_PROPERTIES>
export type BuildingProperties = PropertyValues<typeof BUILDING_PROPERTIES>
export type UnitProperties = PropertyValues<typeof UNIT_PROPERTIES>
export type NativeListingProperties = PropertyValues<typeof NATIVE_LISTING_PROPERTIES>
export type NativeDevelopmentProperties = PropertyValues<typeof NATIVE_DEVELOPMENT_PROPERTIES>

export type BuiltInReuse = {
  readonly object: PipelineObject['kind']
  readonly builtInName: keyof typeof NATIVE_LISTING_PROPERTIES | keyof typeof NATIVE_DEVELOPMENT_PROPERTIES
  /** Label agents see in HubSpot. */
  readonly builtInLabel: string
  readonly usedFor: string
}

/** Built-in properties the approved design reuses instead of creating custom ones. */
export const BUILT_IN_PROPERTIES_REUSED: readonly BuiltInReuse[] = [
  { object: 'listing', builtInName: 'hs_price', builtInLabel: 'Price', usedFor: 'asking price' },
  { object: 'listing', builtInName: 'hs_bedrooms', builtInLabel: 'Bedroom(s)', usedFor: 'beds' },
  { object: 'listing', builtInName: 'hs_bathrooms', builtInLabel: 'Bathroom(s)', usedFor: 'baths (MLS full.half notation)' },
  { object: 'listing', builtInName: 'hs_square_footage', builtInLabel: 'Square Footage', usedFor: 'interior sqft' },
  { object: 'listing', builtInName: 'hs_address_1', builtInLabel: 'Address 1', usedFor: 'street address' },
  { object: 'listing', builtInName: 'hs_city', builtInLabel: 'City', usedFor: 'city' },
  { object: 'listing', builtInName: 'hs_zip', builtInLabel: 'Zip', usedFor: 'zip code' },
  { object: 'listing', builtInName: 'hs_neighborhood', builtInLabel: 'Neighborhood', usedFor: 'neighborhood' },
  { object: 'development', builtInName: 'hs_name', builtInLabel: 'Name', usedFor: 'building name and street address' },
  { object: 'development', builtInName: 'hs_description', builtInLabel: 'Description', usedFor: "agent's brief for the AI" },
  {
    object: 'development',
    builtInName: 'hs_target_due_date',
    builtInLabel: 'Target due date',
    usedFor: 'estimated delivery date',
  },
]

/** Values the approved design computes from associated Listings instead of storing. */
export const COMPUTED_NOT_STORED = [
  { object: 'development', name: 'total_units', computedFrom: 'number of associated unit Listings' },
  {
    object: 'development',
    name: 'units_available',
    computedFrom: 'associated unit Listings whose listing_status is Coming Soon or Active',
  },
] as const

// ---------------------------------------------------------------------------------------------
// Property groups and creation payloads (consumed by scripts/hubspot-listing-properties.ts)
// ---------------------------------------------------------------------------------------------

export type PropertyGroup = { readonly name: string; readonly label: string; readonly displayOrder: number }

export const PROPERTY_GROUPS = {
  websiteSync: { name: 'website_sync', label: 'Website Sync', displayOrder: 10 },
  developmentDetails: { name: 'development_details', label: 'Development Details', displayOrder: 11 },
  unitDetails: { name: 'unit_details', label: 'Unit Details', displayOrder: 12 },
  websiteCopy: { name: 'website_copy', label: 'Website Copy', displayOrder: 13 },
} as const satisfies Record<string, PropertyGroup>

export type PropertySet = {
  readonly group: PropertyGroup
  readonly specs: Readonly<Record<string, CustomPropertySpec>>
}

/** Custom property sets for an object, in creation order. */
export function customPropertySetsFor(object: PipelineObject): PropertySet[] {
  if (object.objectTypeId === LISTING_OBJECT.objectTypeId) {
    return [
      { group: PROPERTY_GROUPS.websiteSync, specs: SHARED_SYNC_PROPERTIES },
      { group: PROPERTY_GROUPS.unitDetails, specs: UNIT_PROPERTIES },
      { group: PROPERTY_GROUPS.websiteCopy, specs: LISTING_COPY_PROPERTIES },
    ]
  }
  if (object.objectTypeId === DEVELOPMENT_OBJECT.objectTypeId) {
    return [
      { group: PROPERTY_GROUPS.websiteSync, specs: SHARED_SYNC_PROPERTIES },
      { group: PROPERTY_GROUPS.developmentDetails, specs: BUILDING_PROPERTIES },
      { group: PROPERTY_GROUPS.websiteCopy, specs: DEVELOPMENT_COPY_PROPERTIES },
    ]
  }
  const unknown: never = object
  throw new Error(`No property sets for object ${JSON.stringify(unknown)}`)
}

export type PropertyGroupCreatePayload = { name: string; label: string; displayOrder: number }

export type PropertyCreatePayload = {
  name: string
  label: string
  description: string
  groupName: string
  type: CustomPropertySpec['type']
  fieldType: CustomPropertySpec['fieldType']
  formField: false
  hasUniqueValue?: true
  options?: { label: string; value: string; displayOrder: number; hidden: false }[]
}

export function buildPropertyGroupPayload(group: PropertyGroup): PropertyGroupCreatePayload {
  return { name: group.name, label: group.label, displayOrder: group.displayOrder }
}

export function buildPropertyCreatePayload(name: string, spec: CustomPropertySpec, groupName: string): PropertyCreatePayload {
  const payload: PropertyCreatePayload = {
    name,
    label: spec.label,
    description: spec.description,
    groupName,
    type: spec.type,
    fieldType: spec.fieldType,
    formField: false,
  }
  if (spec.hasUniqueValue) payload.hasUniqueValue = true
  if (spec.type === 'bool') {
    payload.options = [
      { label: 'Yes', value: 'true', displayOrder: 0, hidden: false },
      { label: 'No', value: 'false', displayOrder: 1, hidden: false },
    ]
  }
  if (spec.type === 'enumeration') {
    payload.options = spec.options.map((option, index) => ({
      label: option.label,
      value: option.value,
      displayOrder: index,
      hidden: false,
    }))
  }
  return payload
}
