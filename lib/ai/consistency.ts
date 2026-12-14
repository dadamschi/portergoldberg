/**
 * Pure HubSpot-vs-floor-plan checks. Warnings only (they go to ai_sync_notes); nothing here changes data.
 * Beds and baths are never derived from the plan: a mismatch is reported for the agent to check.
 */

import type { Room, RoomLevel } from '../../types'
import { formatBaths, parseMlsBaths, parsePrintedBaths } from './mapping'
import { isInteriorRoom } from './floorplan/levels'
import type { FloorplanReading } from './schemas'

const BEDROOM_NAME = /\b(bed ?rooms?|bdrm|primary suite|guest suite)\b/i
const SQFT_TOLERANCE = 0.03
/** Sized interior rooms usually cover 45–85% of the interior (halls, baths and closets are not sized). */
const MIN_ROOM_COVERAGE = 0.35

export type ConsistencyInput = {
  label: string
  rooms: Room[]
  interiorLevels: RoomLevel[]
  reading: Pick<FloorplanReading, 'printedInteriorSqft' | 'bedroomsShown' | 'bathroomsShown'>
  hubspot: { bedrooms: number | null; bathrooms: number | null; squareFootage: number | null }
  unparsed: string[]
}

export function countBedrooms(rooms: Pick<Room, 'name'>[]): number {
  return rooms.filter((room) => BEDROOM_NAME.test(room.name)).length
}

function digits(text: string): number | null {
  const cleaned = text.replace(/[,\s]/g, '')
  return /^\d+$/.test(cleaned) ? Number(cleaned) : null
}

export function checkFloorplanConsistency(input: ConsistencyInput): string[] {
  const warnings: string[] = []
  const { hubspot, reading } = input

  // Bedrooms
  const planBedrooms = countBedrooms(input.rooms)
  if (hubspot.bedrooms === null) {
    warnings.push(`HubSpot Bedroom(s) is empty; the floor plan shows ${planBedrooms} bedrooms.`)
  } else if (planBedrooms !== hubspot.bedrooms) {
    warnings.push(`The floor plan shows ${planBedrooms} bedrooms; HubSpot Bedroom(s) says ${hubspot.bedrooms}.`)
  }
  const printedBedrooms = reading.bedroomsShown ? digits(reading.bedroomsShown) : null
  if (printedBedrooms !== null && hubspot.bedrooms !== null && printedBedrooms !== hubspot.bedrooms) {
    warnings.push(`The floor plan prints ${printedBedrooms} bedrooms; HubSpot Bedroom(s) says ${hubspot.bedrooms}.`)
  }

  // Baths: only when the plan prints a count.
  if (reading.bathroomsShown) {
    const printed = parsePrintedBaths(reading.bathroomsShown)
    if (printed === null) {
      warnings.push(`The floor plan prints "${reading.bathroomsShown}" baths, which could not be compared.`)
    } else if (hubspot.bathrooms === null) {
      warnings.push(`HubSpot Bathroom(s) is empty; the floor plan prints ${formatBaths(printed)} baths.`)
    } else {
      const fromHubspot = parseMlsBaths(hubspot.bathrooms)
      if (fromHubspot.full !== printed.full || fromHubspot.half !== printed.half) {
        warnings.push(
          `The floor plan prints ${formatBaths(printed)} baths; HubSpot Bathroom(s) ${hubspot.bathrooms} means ${formatBaths(fromHubspot)}.`
        )
      }
    }
  }

  // Square footage. An empty HubSpot Square Footage is allowed (user decision 2026-12-14): nothing to compare.
  const printedSqft = reading.printedInteriorSqft ? digits(reading.printedInteriorSqft) : null
  const interiorArea = input.rooms
    .filter((room) => isInteriorRoom(room))
    .reduce((sum, room) => sum + (room.approxSqft ?? 0), 0)
  const hubspotSqft = hubspot.squareFootage
  if (hubspotSqft !== null && printedSqft !== null) {
    const diff = Math.abs(printedSqft - hubspotSqft) / hubspotSqft
    if (diff > SQFT_TOLERANCE) {
      warnings.push(
        `The floor plan prints ${printedSqft.toLocaleString('en-US')} sq ft; HubSpot Square Footage says ` +
          `${hubspotSqft.toLocaleString('en-US')} (${Math.round(diff * 100)}% apart).`
      )
    }
  } else if (hubspotSqft !== null && interiorArea > hubspotSqft) {
    warnings.push(
      `Sized interior rooms add up to ${interiorArea.toLocaleString('en-US')} sq ft, more than HubSpot Square Footage ` +
        `(${hubspotSqft.toLocaleString('en-US')}). Check the sizes or the square footage.`
    )
  } else if (hubspotSqft !== null && interiorArea > 0 && interiorArea < hubspotSqft * MIN_ROOM_COVERAGE) {
    warnings.push(
      `Sized interior rooms add up to only ${interiorArea.toLocaleString('en-US')} sq ft of HubSpot's ` +
        `${hubspotSqft.toLocaleString('en-US')}. Some rooms may be missing from the reading.`
    )
  }

  // Levels
  if (input.interiorLevels.length === 0) warnings.push('No interior level was found on the floor plan.')

  // Rooms to check by hand
  const low = input.rooms.filter((room) => room.confidence === 'low')
  if (low.length > 0) {
    warnings.push(`Check these sizes on the floor plan (low confidence): ${low.map((room) => `${room.name} ${room.dimensionsRaw}`).join('; ')}.`)
  }
  if (input.unparsed.length > 0) {
    warnings.push(`These printed sizes could not be parsed into feet: ${input.unparsed.join(', ')}.`)
  }
  return warnings
}
