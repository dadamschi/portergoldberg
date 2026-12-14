/**
 * Unit-mix summary for the building copy (decision 2026-12-13: stop one unit's change from rewriting the building).
 *
 * The building copy gets ranges over the drafted units, not one row per unit, and its cache key holds the same
 * ranges. A unit change that leaves every range as it was (1,950 → 1,960 ft² between the smallest and the largest
 * unit) does not re-run the building copy.
 *
 * The ranges hold the raw HubSpot numbers, so the fingerprint (`fingerprint.ts`) computes exactly the same value
 * without the mapping that can throw. Interior levels are left out on purpose: they come from the AI floor plan
 * reading, so a new floor plan would chain into the building copy and the fingerprint could not predict it.
 * Duplex/simplex layouts belong in the agent brief and the unit copy.
 */

import { formatBaths, mapBeds, mapSqft, parseMlsBaths } from '../mapping'

export type NumberRange = { min: number; max: number }

export type UnitMix = {
  /** HubSpot Bedrooms; null when no drafted unit has a value. */
  bedrooms: NumberRange | null
  /** HubSpot Bathrooms in MLS full.half notation; numeric order is the (full, half) order (half baths ≤ 3). */
  bathrooms: NumberRange | null
  /** HubSpot Square Footage. */
  squareFootage: NumberRange | null
}

export type UnitMixInput = { beds: number | null; baths: number | null; sqft: number | null }

function rangeOf(values: (number | null)[]): NumberRange | null {
  const present = values.filter((value): value is number => value !== null)
  if (present.length === 0) return null
  return { min: Math.min(...present), max: Math.max(...present) }
}

/** Pure, never throws: ranges over the drafted units' HubSpot values (empty values are skipped). */
export function unitMixOf(units: UnitMixInput[]): UnitMix {
  return {
    bedrooms: rangeOf(units.map((unit) => unit.beds)),
    bathrooms: rangeOf(units.map((unit) => unit.baths)),
    squareFootage: rangeOf(units.map((unit) => unit.sqft)),
  }
}

function rangeText(range: NumberRange, format: (value: number) => string): string {
  return range.min === range.max ? format(range.min) : `${format(range.min)} to ${format(range.max)}`
}

/**
 * Prompt lines with website values (2.1 → "2.5" baths). The builder has already checked every value, so the
 * mapping does not throw here.
 */
export function unitMixPromptLines(mix: UnitMix): [string, string | null][] {
  return [
    ['bedrooms', mix.bedrooms ? rangeText(mix.bedrooms, mapBeds) : null],
    ['bathrooms', mix.bathrooms ? rangeText(mix.bathrooms, (value) => formatBaths(parseMlsBaths(value))) : null],
    [
      'interior sizes',
      mix.squareFootage
        ? mix.squareFootage.min === mix.squareFootage.max
          ? mapSqft(mix.squareFootage.min)
          : `${mix.squareFootage.min.toLocaleString('en-US')} to ${mapSqft(mix.squareFootage.max)}`
        : null,
    ],
  ]
}

/**
 * Agent-facing ranges with the HubSpot values as entered, one fingerprint input each ("Bedroom range (building)"
 * and so on), so AI Sync Notes names only the range that moved.
 */
export function unitMixHubSpotRanges(mix: UnitMix): { bedrooms: string | null; bathrooms: string | null; squareFootage: string | null } {
  return {
    bedrooms: mix.bedrooms ? rangeText(mix.bedrooms, String) : null,
    bathrooms: mix.bathrooms ? rangeText(mix.bathrooms, String) : null,
    squareFootage: mix.squareFootage ? rangeText(mix.squareFootage, (value) => value.toLocaleString('en-US')) : null,
  }
}
