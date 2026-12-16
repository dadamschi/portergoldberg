/**
 * Unit copy for a development unit: a short description of this unit only, plus unit SEO. The building
 * copy is passed in so the model can avoid repeating it (unit pages show it from the development).
 *
 * Cache key (decision 2026-12-13, "stop the cascade"): this unit's facts and rooms, its Revision Notes, the
 * building address and neighborhood, the instructions and the prompt version. The building copy (narrative,
 * shared amenities, finish package titles) is in the prompt as "do not repeat" context but NOT in the key, so a
 * change to the building copy or to another unit never rewrites this unit's approved description.
 * Trade-off: after the building copy changes, a cached unit description is not re-checked against the new
 * building text. The repeated-phrase warning still runs on every build (cached or not) and names the unit.
 *
 * Fill only (decision 2026-12-16): only the unit's empty Website Copy fields are written; filled ones are
 * read-only <kept_copy>, and their hashes and the fields to write are in the key.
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
  fillBlocks,
  fillLimitProblems,
  keptHashes,
  repeatedPhrases,
  seoWarnings,
  volatileFactWarnings,
  type KeptField,
} from './prompts'
import { askWithOneRetry } from './retry'

/** v5: fill only; keyed on the unit, the building address/neighborhood, kept-copy hashes and the fields to write. */
export const UNIT_COPY_PROMPT_VERSION = 'unit-copy-v5'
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

export type UnitCopyField = keyof UnitCopy
export const UNIT_COPY_FIELDS: readonly UnitCopyField[] = ['description', 'seoTitle', 'seoDescription']
export type UnitFill = { kept: KeptField[]; missing: UnitCopyField[] }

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
  fill: UnitFill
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
  blocks.push(...fillBlocks(revisionNotes, fill.kept, fill.missing))
  return blocks.join('\n\n')
}

export type UnitCopyResult = { fills: Partial<UnitCopy>; warnings: string[] }

/**
 * Cache-key inputs: the unit, its notes, the building's address and neighborhood, the unit's kept-copy hashes and
 * the sorted fields to write. Never the building copy (see the file comment). `fingerprint.ts` mirrors the HubSpot
 * facts side ("Unit #… description").
 */
export function unitCopyCacheInputs(facts: UnitFacts, development: DevelopmentContext, revisionNotes: string | null, fill: UnitFill) {
  return {
    facts,
    building: { address: development.address, neighborhood: development.neighborhood },
    revisionNotes,
    kept: keptHashes(fill.kept),
    missing: [...fill.missing].sort(),
    instructions: INSTRUCTIONS,
  }
}

/** The missing fields of a unit or listing answer (same shape), cleaned, plus what breaks a limit. */
export function cleanTextFills(raw: UnitCopy, missing: readonly UnitCopyField[]): { fills: Partial<UnitCopy>; problems: string[] } {
  const fills: Partial<UnitCopy> = {}
  const problems: string[] = []
  for (const field of missing) {
    const text = field === 'description' ? cleanParagraphs(raw[field]) : cleanLine(raw[field])
    problems.push(...fillLimitProblems('listing', field, { kind: 'text', text }))
    fills[field] = text
  }
  return { fills, problems }
}

export async function generateUnitCopy(args: {
  facts: UnitFacts
  development: DevelopmentContext
  revisionNotes: string | null
  fill: UnitFill
  cache: AiCache
  ledger: UsageLedger
  purpose: string
}): Promise<UnitCopyResult> {
  const { fill } = args
  if (fill.missing.length === 0) throw new Error(`${args.purpose}: no empty Website Copy fields to fill (the caller skips the model call)`)
  const text = unitPromptText(args.facts, args.development, args.revisionNotes, fill)
  const raw = await cachedModelCall({
    cache: args.cache,
    ledger: args.ledger,
    kind: 'unit-copy',
    purpose: args.purpose,
    model: COPY_MODEL,
    promptVersion: UNIT_COPY_PROMPT_VERSION,
    inputs: unitCopyCacheInputs(args.facts, args.development, args.revisionNotes, fill),
    schema: UnitCopy,
    call: () =>
      askWithOneRetry({
        purpose: args.purpose,
        content: [{ type: 'text', text }],
        ask: (content) =>
          generateStructured({
            purpose: args.purpose,
            model: COPY_MODEL,
            instructions: INSTRUCTIONS,
            content,
            schema: UnitCopy,
            timeoutMs: COPY_TIMEOUT_MS,
            ledger: args.ledger,
          }),
        problems: (output) => cleanTextFills(output, fill.missing).problems,
      }),
  })
  const { fills, problems } = cleanTextFills(raw, fill.missing)
  if (problems.length > 0) throw new AiError('invalid_model_output', `${args.purpose}: ${problems.join('; ')}`)
  const label = `Unit ${args.facts.unitNumber}`
  const warnings = seoWarnings(label, { title: fills.seoTitle, description: fills.seoDescription })
  if (fills.description !== undefined) {
    warnings.push(...volatileFactWarnings(label, fills.description))
    const repeats = repeatedPhrases(fills.description, args.development.architectureNarrative)
    if (repeats.length > 0) warnings.push(`${label}: the description repeats building copy ("${repeats[0]}…"); edit it in HubSpot if needed.`)
  }
  return { fills, warnings }
}
