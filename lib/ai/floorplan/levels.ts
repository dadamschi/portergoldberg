/**
 * Interior level counting, done in code: the model reports a level per room, and code decides which
 * rooms count. Roof decks, terraces, decks, balconies, patios, porches, yards and garages are never
 * levels (a garage roof deck on its own drawing is not a third floor).
 */

import type { Room, RoomLevel } from '../../../types'
import { ROOM_LEVELS } from '../schemas'

const OUTDOOR_NAME = /\b(terrace|deck|balcony|balconies|patio|porch|yard|courtyard|roof|veranda|lanai)\b/i
const GARAGE_NAME = /\bgarage\b/i

export function isOutdoorOrGarage(name: string): boolean {
  return OUTDOOR_NAME.test(name) || GARAGE_NAME.test(name)
}

export type LevelInput = Pick<Room, 'name' | 'level'> & {
  /** Kind of the drawing the room was read from, when known. */
  drawingKind?: 'interior' | 'outdoor'
}

export function isInteriorRoom(room: LevelInput): boolean {
  if (room.level === 'Roof Deck') return false
  if (room.drawingKind === 'outdoor') return false
  return !isOutdoorOrGarage(room.name)
}

/** Distinct interior levels in display order (Lower Level first). */
export function interiorLevels(rooms: LevelInput[]): RoomLevel[] {
  const present = new Set(rooms.filter(isInteriorRoom).map((room) => room.level))
  return ROOM_LEVELS.filter((level) => present.has(level))
}

export function countInteriorLevels(rooms: LevelInput[]): number {
  return interiorLevels(rooms).length
}

// ---------------------------------------------------------------------------------------------
// Single-level units: the level comes from the Listing's Unit Floor (user decision 2026-12-13)
// ---------------------------------------------------------------------------------------------

/** Unit Floor → level. "1" Main Level, "2" 2nd Floor, "3" 3rd Floor, Garden/G/LL/Lower → Lower Level. */
export function levelFromUnitFloor(unitFloor: string | null): RoomLevel | null {
  const value = unitFloor?.trim().toLowerCase() ?? ''
  switch (value) {
    case '1':
      return 'Main Level'
    case '2':
      return '2nd Floor'
    case '3':
      return '3rd Floor'
    case 'garden':
    case 'g':
    case 'll':
    case 'lower':
      return 'Lower Level'
    default:
      return null
  }
}

export type UnitFloorLevelResult = {
  rooms: Room[]
  interiorLevels: RoomLevel[]
  /** Set when the plan has one interior level but Unit Floor names none (goes to ai_sync_notes). */
  note: string | null
}

/**
 * When the plan reads as exactly one interior level, the rooms on that level move to the level named by
 * Unit Floor. Roof Deck rooms and rooms read on any other level stay as read; multi-level plans are untouched.
 * An unmapped Unit Floor (empty, 4+, PH, …) keeps the plan's reading and returns a note.
 */
export function applyUnitFloorLevel(rooms: Room[], levels: RoomLevel[], unitFloor: string | null): UnitFloorLevelResult {
  if (levels.length !== 1) return { rooms, interiorLevels: levels, note: null }
  const planLevel = levels[0]
  const mapped = levelFromUnitFloor(unitFloor)
  if (mapped === null) {
    const floor = unitFloor?.trim() ? `"${unitFloor.trim()}"` : 'empty'
    return {
      rooms,
      interiorLevels: levels,
      note: `Unit Floor is ${floor}, so the one-level floor plan keeps the level it reads as (${planLevel}). Set Unit Floor to 1, 2, 3 or Garden to change it.`,
    }
  }
  if (mapped === planLevel) return { rooms, interiorLevels: levels, note: null }
  const moved = rooms.map((room) => (room.level === planLevel ? { ...room, level: mapped } : room))
  const rank = (room: Room) => ROOM_LEVELS.indexOf(room.level)
  const sorted = moved
    .map((room, index) => ({ room, index }))
    .sort((a, b) => rank(a.room) - rank(b.room) || a.index - b.index)
    .map(({ room }) => room)
  return { rooms: sorted, interiorLevels: [mapped], note: null }
}
