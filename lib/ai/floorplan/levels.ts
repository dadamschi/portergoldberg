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
