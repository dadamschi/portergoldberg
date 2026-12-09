/**
 * Property website sections an editor can hide (propertySite.hiddenSections).
 * Client-safe (no server imports): used by the public page, the listing editor and its validation.
 * Keep in sync with HIDEABLE_SECTIONS in studio/schemas/listingPropertySite.js.
 *
 * The hero and the contact section always show. The "Other Halcyon projects" gallery has its own
 * switch (propertySite.showDeveloperGallery).
 */
export const PROPERTY_HIDEABLE_SECTIONS = [
  { key: 'overview', title: 'Introduction & At a Glance' },
  { key: 'residences', title: 'Residences' },
  { key: 'plans', title: 'Floor Plans' },
  { key: 'features', title: 'Features & Finishes' },
  { key: 'design', title: 'Interior Gallery' },
  { key: 'location', title: 'Neighborhood & Map' },
  { key: 'developer', title: 'Developer' },
  { key: 'brochure', title: 'Brochure link' },
] as const

export type PropertyHideableSection = (typeof PROPERTY_HIDEABLE_SECTIONS)[number]['key']

const SECTION_KEYS: readonly string[] = PROPERTY_HIDEABLE_SECTIONS.map((s) => s.key)

export function isPropertyHideableSection(value: string): value is PropertyHideableSection {
  return SECTION_KEYS.includes(value)
}

/** Validates a stored hiddenSections list; unknown keys are a data error. */
export function parseHiddenSections(value: readonly string[] | null | undefined, context: string): PropertyHideableSection[] {
  return (value ?? []).map((key) => {
    if (!isPropertyHideableSection(key)) {
      throw new Error(`${context}: unknown hidden section "${key}"`)
    }
    return key
  })
}

// -----------------------------------------------------------------------------
// Units
// -----------------------------------------------------------------------------

export const PROPERTY_UNIT_STATUSES = [
  { value: 'available', title: 'Available' },
  { value: 'coming', title: 'Coming soon' },
  { value: 'underContract', title: 'Under contract' },
  { value: 'sold', title: 'Sold' },
] as const

export type PropertyUnitStatus = (typeof PROPERTY_UNIT_STATUSES)[number]['value']

export const PROPERTY_UNIT_STATUS_LABEL: Record<PropertyUnitStatus, string> = {
  available: 'Available',
  coming: 'Coming soon',
  underContract: 'Under contract',
  sold: 'Sold',
}

export function isPropertyUnitStatus(value: string): value is PropertyUnitStatus {
  return PROPERTY_UNIT_STATUSES.some((s) => s.value === value)
}
