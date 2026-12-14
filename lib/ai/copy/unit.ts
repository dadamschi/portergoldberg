/**
 * Unit copy for a development unit: a short description of this unit only, plus unit SEO. The building
 * copy is passed in so the model can avoid repeating it (unit pages show it from the development).
 *
 * Cache key (decision 2026-12-13, "stop the cascade"): this unit's facts and rooms, its Revision Notes, the
 * building address and neighborhood, the instructions and the prompt version. The building copy (narrative,
 * shared amenities, finish package titles) is in the prompt as "do not repeat" context but NOT in the key, so a
 * change to the building copy or to another unit never rewrites this unit's approved description.
 * Trade-off: after the building copy changes, a cached unit description is not re-checked against the new
 * building text. The repeated-phrase warning still runs on every build (cached or not) and names the unit, and
 * the agent can add Revision Notes on that unit to get it rewritten.
 */

import type { Room } from '../../../types'
import { cachedModelCall, type AiCache } from '../cache'
import { AiError, COPY_MODEL, generateStructured, type UsageLedger } from '../gateway'
import { UnitCopy } from '../schemas'
import {
  cleanLine,
  cleanParagraphs,
  COPY_RULES,
  dataBlock,
  factLines,
  repeatedPhrases,
  revisionBlocks,
  seoWarnings,
  volatileFactWarnings,
} from './prompts'

/** v4: keyed on the unit and the building address/neighborhood only; current copy is edited on every uncached call. */
export const UNIT_COPY_PROMPT_VERSION = 'unit-copy-v4'
const COPY_TIMEOUT_MS = 90_000

export type UnitFacts = {
  unitNumber: string
  beds: string | null
  baths: string | null
  sqft: string | null
  floor: string | null
  exposure: string | null
  outdoorSpace: string | null
  parking: string | null
  interiorLevels: string[]
  rooms: Pick<Room, 'name' | 'level' | 'dimensionsRaw'>[]
}

export type DevelopmentContext = {
  /** The building address, which is also its name on the website. */
  address: string
  neighborhood: string | null
  architectureNarrative: string
  sharedAmenities: string[]
  finishPackageTitles: string[]
}

export type CurrentUnitCopy = { description: string | null; seoTitle: string | null; seoDescription: string | null }

const INSTRUCTIONS = `${COPY_RULES}

Task: copy for one residence inside a multi-unit building. The unit page already shows the building copy from <building_copy> (narrative, shared amenities, finishes), so do not repeat or paraphrase it. Write only about this residence: its layout across levels, notable rooms and their sizes, light and exposure, private outdoor space and parking.
- The building is known by its street address; never invent a name for it.
- description: one or two short paragraphs. You may mention the building address once.
- The page shows a rooms table with every size, so do not list room sizes; mention at most two standout sizes, written as in <rooms>.
- Describe outdoor spaces only as the data does (do not move a detail such as "covered" from one space to another).
- seoTitle: include the unit number and the building address.
- seoDescription: about this unit.`

export function unitPromptText(
  facts: UnitFacts,
  development: DevelopmentContext,
  revisionNotes: string | null,
  current: CurrentUnitCopy | null
): string {
  const roomLines = facts.rooms.map((room) => `${room.name} | ${room.level} | ${room.dimensionsRaw}`).join('\n')
  const blocks = [
    dataBlock(
      'unit_facts',
      factLines([
        ['unit', facts.unitNumber],
        ['building address', development.address],
        ['neighborhood', development.neighborhood],
        ['bedrooms', facts.beds],
        ['bathrooms', facts.baths],
        ['interior size', facts.sqft],
        ['floor', facts.floor],
        ['exposure', facts.exposure],
        ['outdoor space', facts.outdoorSpace],
        ['parking', facts.parking],
        ['interior levels', facts.interiorLevels.length > 0 ? facts.interiorLevels.join(', ') : null],
      ])
    ),
    dataBlock('rooms', roomLines ? `name | level | size\n${roomLines}` : 'no floor plan'),
    dataBlock(
      'building_copy',
      [
        development.architectureNarrative,
        development.sharedAmenities.length > 0 ? `Shared amenities: ${development.sharedAmenities.join('; ')}` : '',
        development.finishPackageTitles.length > 0 ? `Finish packages: ${development.finishPackageTitles.join('; ')}` : '',
      ]
        .filter((part) => part.length > 0)
        .join('\n\n')
    ),
  ]
  blocks.push(...revisionBlocks(revisionNotes, current))
  return blocks.join('\n\n')
}

export type UnitCopyResult = { copy: UnitCopy; warnings: string[] }

/**
 * Cache-key inputs: the unit, its notes and the building's address and neighborhood. Never the building copy
 * (see the file comment) and never the current copy. `fingerprint.ts` mirrors the HubSpot side ("Unit #… description").
 */
export function unitCopyCacheInputs(facts: UnitFacts, development: DevelopmentContext, revisionNotes: string | null) {
  return {
    facts,
    building: { address: development.address, neighborhood: development.neighborhood },
    revisionNotes,
    instructions: INSTRUCTIONS,
  }
}

export async function generateUnitCopy(args: {
  facts: UnitFacts
  development: DevelopmentContext
  revisionNotes: string | null
  current: CurrentUnitCopy | null
  cache: AiCache
  ledger: UsageLedger
  purpose: string
}): Promise<UnitCopyResult> {
  const text = unitPromptText(args.facts, args.development, args.revisionNotes, args.current)
  const raw = await cachedModelCall({
    cache: args.cache,
    ledger: args.ledger,
    kind: 'unit-copy',
    purpose: args.purpose,
    model: COPY_MODEL,
    promptVersion: UNIT_COPY_PROMPT_VERSION,
    inputs: unitCopyCacheInputs(args.facts, args.development, args.revisionNotes),
    schema: UnitCopy,
    call: () =>
      generateStructured({
        purpose: args.purpose,
        model: COPY_MODEL,
        instructions: INSTRUCTIONS,
        content: [{ type: 'text', text }],
        schema: UnitCopy,
        timeoutMs: COPY_TIMEOUT_MS,
        ledger: args.ledger,
      }),
  })
  const copy: UnitCopy = {
    description: cleanParagraphs(raw.description),
    seoTitle: cleanLine(raw.seoTitle),
    seoDescription: cleanLine(raw.seoDescription),
  }
  if (!copy.description) throw new AiError('invalid_model_output', `${args.purpose}: the unit description is empty`)
  const label = `Unit ${args.facts.unitNumber}`
  const repeats = repeatedPhrases(copy.description, args.development.architectureNarrative)
  return {
    copy,
    warnings: [
      ...seoWarnings(label, { title: copy.seoTitle, description: copy.seoDescription }),
      ...volatileFactWarnings(label, copy.description),
      ...(repeats.length > 0
        ? [`${label}: the description repeats building copy ("${repeats[0]}…"); regenerate with revision notes if needed.`]
        : []),
    ],
  }
}
