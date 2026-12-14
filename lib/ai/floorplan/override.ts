/**
 * HubSpot `rooms_override` (Listings): rooms written by an agent that REPLACE the floor plan reading, for when
 * the AI gets rooms wrong and a better floor plan image does not help (revision notes can only fix sizes).
 *
 * One room per line: `Room | Level | Size`, optionally `| Features`, e.g.
 *   Kitchen | Main Level | 10' x 16'
 *   Family Room | Main Level | 17' x 15' | Opens to rear terrace
 * Blank lines are ignored. Level is one of the five Sanity values, case-insensitive, no aliases. Size goes
 * through `parseDimensions`. Any bad line invalidates the whole override: the caller reports every problem
 * (unit, line number, reason) as a PipelineInputError. Pure: no model call, numbers computed here.
 */

import type { Room, RoomLevel } from '../../../types'
import { ROOM_LEVELS } from '../schemas'
import { parseDimensions } from './dimensions'
import { interiorLevels } from './levels'
import { roomKey, sentenceCase, sortRoomsByLevel } from './normalize'

export type RoomsOverride = { rooms: Room[]; interiorLevels: RoomLevel[] }

export type RoomsOverrideResult = { ok: true; value: RoomsOverride } | { ok: false; problems: string[] }

export const ROOMS_OVERRIDE_FORMAT = 'Room | Level | Size, optionally | Features'

function levelFromText(text: string): RoomLevel | null {
  const wanted = text.trim().toLowerCase()
  return ROOM_LEVELS.find((level) => level.toLowerCase() === wanted) ?? null
}

function quote(line: string): string {
  const trimmed = line.trim()
  return JSON.stringify(trimmed.length > 60 ? `${trimmed.slice(0, 57)}...` : trimmed)
}

/** True when the HubSpot value has any non-blank line (an all-blank value means "no override"). */
export function hasRoomsOverride(text: string | null): text is string {
  return text !== null && text.trim().length > 0
}

export function parseRoomsOverride(text: string): RoomsOverrideResult {
  const problems: string[] = []
  const rooms: Room[] = []
  const usedKeys = new Set<string>()
  const lines = text.replace(/\r\n?/g, '\n').split('\n')

  lines.forEach((line, index) => {
    if (line.trim().length === 0) return
    const where = `line ${index + 1} ${quote(line)}`
    const parts = line.split('|').map((part) => part.trim())
    if (parts.length < 3 || parts.length > 4) {
      problems.push(`${where}: expected "${ROOMS_OVERRIDE_FORMAT}", found ${parts.length} part${parts.length === 1 ? '' : 's'}`)
      return
    }
    const [rawName, rawLevel, rawSize, rawFeatures = ''] = parts
    const name = sentenceCase(rawName)
    const level = levelFromText(rawLevel)
    const size = parseDimensions(rawSize)
    if (!name) problems.push(`${where}: the room name is empty`)
    if (!level) problems.push(`${where}: level "${rawLevel}" is not one of ${ROOM_LEVELS.join(', ')}`)
    if (!size) problems.push(`${where}: size "${rawSize}" is not a size like 17' x 15' or 14'2" x 11'8"`)
    if (!name || !level || !size) return
    const room: Room = {
      _key: roomKey(`override|${level}|${name}|${size.display}`, usedKeys),
      _type: 'room',
      name,
      level,
      dimensionsRaw: size.display,
      widthFeet: size.widthFeet,
      lengthFeet: size.lengthFeet,
      approxSqft: size.approxSqft,
      // Typed by the agent: as sure as the data gets.
      confidence: 'high',
    }
    if (rawFeatures) room.features = rawFeatures
    rooms.push(room)
  })

  if (problems.length > 0) return { ok: false, problems }
  if (rooms.length === 0) return { ok: false, problems: ['it has no rooms'] }
  return { ok: true, value: { rooms: sortRoomsByLevel(rooms), interiorLevels: interiorLevels(rooms) } }
}
