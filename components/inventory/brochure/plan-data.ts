import {
  STATUS_LABEL,
  formatFileSize,
  groupRoomsByLevel,
  interiorLevels,
  residenceType,
  sanityImageUrl,
} from '@/lib/inventory'
import type { ListingStatusType, PublicRoom, ResidenceTypeValue, RoomLevel, SanityFile, SanityImage } from '@/types'

/** Window event the residence buttons send to open a unit in the floor plan viewer (detail: unit id). */
export const SELECT_UNIT_EVENT = 'pg-bro:select-unit'

/** One unit's floor plan and rooms, as plain data for the (client) plan viewer. */
export type PlanUnit = {
  id: string
  /** Tab label, e.g. "1N". */
  label: string
  /** e.g. "Unit 1N" or "1842 N. Howe St." */
  title: string
  /** e.g. "Duplex Residence · 3 bed · 3.5 bath · two levels" */
  sub: string
  statusType: ListingStatusType
  statusLabel: string
  /** The unit's own page, when it has one and isn't the current page. */
  href: string | null
  levels: {
    /** Null for rooms whose level the source does not give: no level heading. */
    level: RoomLevel | null
    rooms: { key: string; name: string; dims: string; features: string | null }[]
  }[]
  plan: { src: string; zoomSrc: string; alt: string; width: number | null; height: number | null } | null
  pdf: { href: string; meta: string } | null
}

type PlanSource = {
  _id: string
  unitNumber?: string | null
  statusType: ListingStatusType
  beds?: string | null
  baths?: string | null
  levels?: RoomLevel[] | null
  residenceType?: ResidenceTypeValue | null
  rooms?: PublicRoom[] | null
  floorplanImage?: SanityImage | null
  floorplanFile?: SanityFile | null
}

const LEVEL_WORDS = ['', 'one level', 'two levels', 'three levels', 'four levels']

/** "Duplex Residence · 3 bed · 3.5 bath · two levels" (parts without data are left out). */
export function unitSubline(unit: PlanSource): string {
  const levels =
    unit.levels ?? unit.rooms?.map((room) => room.level).filter((level): level is RoomLevel => Boolean(level)) ?? null
  const type = unit.unitNumber
    ? residenceType({ unitNumber: unit.unitNumber, levels, residenceType: unit.residenceType })
    : null
  const levelCount = interiorLevels(levels).length
  return [
    type ? `${type} Residence` : null,
    unit.beds ? `${unit.beds} bed` : null,
    unit.baths ? `${unit.baths} bath` : null,
    levelCount > 0 ? LEVEL_WORDS[levelCount] ?? `${levelCount} levels` : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** True when there is something to show in the plan viewer (rooms, a plan image or a plan file). */
export function hasPlanContent(unit: PlanSource): boolean {
  return Boolean((unit.rooms?.length ?? 0) > 0 || unit.floorplanImage?.asset || unit.floorplanFile?.asset)
}

export function toPlanUnit(unit: PlanSource, options: { label: string; title: string; href: string | null }): PlanUnit {
  const image = unit.floorplanImage?.asset ? unit.floorplanImage : null
  const file = unit.floorplanFile?.asset ?? null
  const fileIsImage = Boolean(file?.mimeType?.startsWith('image/'))
  const dimensions = image?.asset.metadata?.dimensions
  if (image && !dimensions) throw new Error(`Floor plan image ${image.asset._id} has no dimensions`)

  const plan = image
    ? {
        src: image.asset.url,
        zoomSrc: sanityImageUrl(image.asset.url, 2400),
        alt: image.alt || `${options.title} floor plan`,
        width: dimensions?.width ?? null,
        height: dimensions?.height ?? null,
      }
    : file && fileIsImage
      ? { src: file.url, zoomSrc: file.url, alt: `${options.title} floor plan`, width: null, height: null }
      : null

  return {
    id: unit._id,
    label: options.label,
    title: options.title,
    sub: unitSubline(unit),
    statusType: unit.statusType,
    statusLabel: STATUS_LABEL[unit.statusType],
    href: options.href,
    levels: groupRoomsByLevel(unit.rooms ?? []).map((group) => ({
      level: group.level,
      rooms: group.rooms.map((room) => ({
        key: room._key,
        name: room.name,
        dims: room.dimensionsRaw,
        features: room.features || null,
      })),
    })),
    plan,
    pdf:
      file && !fileIsImage
        ? { href: file.url, meta: ['PDF', file.size ? formatFileSize(file.size) : null].filter(Boolean).join(' · ') }
        : null,
  }
}
