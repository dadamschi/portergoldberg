/**
 * Model rooms → Sanity `room` objects, in code: sentence-case names, typographic dimensions, numbers
 * from `dimensions.ts`, closets/halls/unsized rooms skipped, deterministic `_key`s.
 */

import { createHash } from 'node:crypto'
import type { Room } from '../../../types'
import { ROOM_LEVELS, type FloorplanDrawing, type ModelRoom } from '../schemas'
import { parseDimensions } from './dimensions'
import { interiorLevels, type LevelInput } from './levels'

export type SkippedRoom = { name: string; dimensionsRaw: string; reason: 'closet_or_hall' | 'unsized' }

export type NormalizedRooms = {
  rooms: Room[]
  skipped: SkippedRoom[]
  /** Rooms whose printed dimensions could not be parsed (kept, confidence forced to low). */
  unparsed: string[]
  interiorLevels: Room['level'][]
}

const CLOSET_OR_HALL = /\b(closets?|w\.?i\.?c\.?|walk[- ]?in|hall|halls|hallway|corridor)\b/i

/** "Living/ Dining Room" → "Living / dining room"; short all-caps tokens (TV, WIC) are kept. */
export function sentenceCase(name: string): string {
  const cleaned = name
    .replace(/\s*\/\s*/g, ' / ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return cleaned
  // A name that is just an abbreviation (WC, TV) stays as printed.
  if (/^[A-Z]{2,3}$/.test(cleaned)) return cleaned
  const wholeNameIsUpper = cleaned === cleaned.toUpperCase()
  const words = cleaned.split(' ').map((word) => {
    const isAcronym = !wholeNameIsUpper && /^[A-Z]{2,3}$/.test(word)
    return isAcronym ? word : word.toLowerCase()
  })
  const joined = words.join(' ')
  return joined.charAt(0).toUpperCase() + joined.slice(1)
}

/** Deterministic `_key` for a room; `used` keeps keys unique within one rooms array. */
export function roomKey(seed: string, used: Set<string>): string {
  const base = `room-${createHash('sha256').update(seed).digest('hex').slice(0, 10)}`
  let key = base
  for (let n = 2; used.has(key); n++) key = `${base}-${n}`
  used.add(key)
  return key
}

export function normalizeRooms(modelRooms: ModelRoom[], drawings: FloorplanDrawing[]): NormalizedRooms {
  const kindByDrawing = new Map(drawings.map((drawing) => [drawing.name.trim().toLowerCase(), drawing.kind]))
  const rooms: Room[] = []
  const levelInputs: LevelInput[] = []
  const skipped: SkippedRoom[] = []
  const unparsed: string[] = []
  const usedKeys = new Set<string>()

  for (const modelRoom of modelRooms) {
    const name = sentenceCase(modelRoom.name)
    const dimensionsRaw = modelRoom.dimensionsRaw.trim()
    if (!name) {
      throw new Error(`Floor plan reading has a room with no name (dimensions "${dimensionsRaw}")`)
    }
    // Every labelled space counts toward levels, including the ones skipped from the table below.
    levelInputs.push({
      name,
      level: modelRoom.level,
      drawingKind: kindByDrawing.get(modelRoom.drawing.trim().toLowerCase()),
    })
    if (CLOSET_OR_HALL.test(name)) {
      skipped.push({ name, dimensionsRaw, reason: 'closet_or_hall' })
      continue
    }
    if (!dimensionsRaw) {
      skipped.push({ name, dimensionsRaw, reason: 'unsized' })
      continue
    }

    const parsed = parseDimensions(dimensionsRaw)
    const room: Room = {
      _key: roomKey(`${modelRoom.level}|${name}|${dimensionsRaw}`, usedKeys),
      _type: 'room',
      name,
      level: modelRoom.level,
      dimensionsRaw: parsed ? parsed.display : dimensionsRaw,
      confidence: parsed ? modelRoom.confidence : 'low',
    }
    if (parsed) {
      room.widthFeet = parsed.widthFeet
      room.lengthFeet = parsed.lengthFeet
      room.approxSqft = parsed.approxSqft
    } else {
      unparsed.push(name)
    }
    const features = modelRoom.features.trim()
    if (features) room.features = features
    rooms.push(room)
  }

  return { rooms: sortRoomsByLevel(rooms), skipped, unparsed, interiorLevels: interiorLevels(levelInputs) }
}

/** Display order: by level (Lower Level … 3rd Floor, Roof Deck last), original order within a level. */
export function sortRoomsByLevel(rooms: Room[]): Room[] {
  const levelRank = (room: Room) => ROOM_LEVELS.indexOf(room.level)
  return rooms
    .map((room, index) => ({ room, index }))
    .sort((a, b) => levelRank(a.room) - levelRank(b.room) || a.index - b.index)
    .map(({ room }) => room)
}
