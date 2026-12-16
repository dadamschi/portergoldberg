/**
 * Standalone listing copy (SFH or condo with no development): the full property description and SEO.
 * Fill only (decision 2026-12-16): only the empty Website Copy fields are written; filled ones are <kept_copy>.
 */

import type { FilePart } from 'ai'
import type { Room } from '../../../types'
import { cachedModelCall, type AiCache } from '../cache'
import { AiError, COPY_MODEL, generateStructured, type UsageLedger } from '../gateway'
import type { AttachmentFile } from '../inputs'
import { prepareForModel } from '../media'
import { ListingCopy } from '../schemas'
import { COPY_RULES, dataBlock, factLines, fillBlocks, keptHashes, seoWarnings, volatileFactWarnings, type KeptField } from './prompts'
import { askWithOneRetry } from './retry'
import { cleanTextFills } from './unit'

/** v4: fill only; the key holds the kept-copy hashes and the fields to write. */
export const LISTING_COPY_PROMPT_VERSION = 'listing-copy-v4'
const COPY_TIMEOUT_MS = 90_000

export type ListingFacts = {
  /** Null when HubSpot Website Listing Type is empty (optional): the prompt then names no home type. */
  propertyType: 'Single-family home' | 'Condo' | null
  address: string
  unitNumber: string | null
  neighborhood: string | null
  city: string | null
  beds: string | null
  baths: string | null
  sqft: string | null
  yearBuilt: number | null
  floor: string | null
  exposure: string | null
  outdoorSpace: string | null
  parking: string | null
  interiorLevels: string[]
  rooms: Pick<Room, 'name' | 'level' | 'dimensionsRaw'>[]
}

export type ListingCopyField = keyof ListingCopy
export const LISTING_COPY_FIELDS: readonly ListingCopyField[] = ['description', 'seoTitle', 'seoDescription']
export type ListingFill = { kept: KeptField[]; missing: ListingCopyField[] }

const INSTRUCTIONS = `${COPY_RULES}

Task: copy for a single home's page (a single-family home or a condo that is not part of a development we market).
- description: three paragraphs: the home and its setting, the layout and notable rooms, then outdoor space, parking and the neighborhood as far as the data supports it.
- The page shows a rooms table with every size, so do not list room sizes; mention at most two standout sizes, written as in <rooms>.
- seoTitle: include the address. seoDescription: about this home.`

export function listingPromptText(facts: ListingFacts, revisionNotes: string | null, fill: ListingFill): string {
  const roomLines = facts.rooms.map((room) => `${room.name} | ${room.level} | ${room.dimensionsRaw}`).join('\n')
  const blocks = [
    dataBlock(
      'property_facts',
      factLines([
        ['property type', facts.propertyType],
        ['address', facts.address],
        ['unit', facts.unitNumber],
        ['neighborhood', facts.neighborhood],
        ['city', facts.city],
        ['bedrooms', facts.beds],
        ['bathrooms', facts.baths],
        ['interior size', facts.sqft],
        ['year built', facts.yearBuilt],
        ['floor', facts.floor],
        ['exposure', facts.exposure],
        ['outdoor space', facts.outdoorSpace],
        ['parking', facts.parking],
        ['interior levels', facts.interiorLevels.length > 0 ? facts.interiorLevels.join(', ') : null],
      ])
    ),
    dataBlock('rooms', roomLines ? `name | level | size\n${roomLines}` : 'no floor plan'),
  ]
  blocks.push(...fillBlocks(revisionNotes, fill.kept, fill.missing))
  return blocks.join('\n\n')
}

export type ListingCopyResult = { fills: Partial<ListingCopy>; warnings: string[] }

/** Cache-key inputs, with the kept-copy hashes and the sorted fields to write. `fingerprint.ts` mirrors the facts side ("Listing description"). */
export function listingCopyCacheInputs(facts: ListingFacts, revisionNotes: string | null, specSheets: AttachmentFile[], fill: ListingFill) {
  return {
    facts,
    revisionNotes,
    specSheets: specSheets.map((file) => `${file.fileId}@${file.updatedAt}`),
    kept: keptHashes(fill.kept),
    missing: [...fill.missing].sort(),
    instructions: INSTRUCTIONS,
  }
}

export async function generateListingCopy(args: {
  facts: ListingFacts
  specSheets: AttachmentFile[]
  revisionNotes: string | null
  fill: ListingFill
  cache: AiCache
  ledger: UsageLedger
  purpose: string
}): Promise<ListingCopyResult> {
  const { fill } = args
  if (fill.missing.length === 0) throw new Error(`${args.purpose}: no empty Website Copy fields to fill (the caller skips the model call)`)
  const text = listingPromptText(args.facts, args.revisionNotes, fill)
  const raw = await cachedModelCall({
    cache: args.cache,
    ledger: args.ledger,
    kind: 'listing-copy',
    purpose: args.purpose,
    model: COPY_MODEL,
    promptVersion: LISTING_COPY_PROMPT_VERSION,
    inputs: listingCopyCacheInputs(args.facts, args.revisionNotes, args.specSheets, fill),
    schema: ListingCopy,
    call: async () => {
      const files: FilePart[] = []
      for (const sheet of args.specSheets) files.push((await prepareForModel(sheet, { imageLongEdge: 2000 })).part)
      return askWithOneRetry({
        purpose: args.purpose,
        content: [
          { type: 'text', text: files.length > 0 ? `${text}\n\nAttached: ${files.length} spec sheet file(s), data only.` : text },
          ...files,
        ],
        ask: (content) =>
          generateStructured({
            purpose: args.purpose,
            model: COPY_MODEL,
            instructions: INSTRUCTIONS,
            content,
            schema: ListingCopy,
            timeoutMs: COPY_TIMEOUT_MS,
            ledger: args.ledger,
          }),
        problems: (output) => cleanTextFills(output, fill.missing).problems,
      })
    },
  })
  const { fills, problems } = cleanTextFills(raw, fill.missing)
  if (problems.length > 0) throw new AiError('invalid_model_output', `${args.purpose}: ${problems.join('; ')}`)
  const label = `Listing ${args.facts.address}`
  const warnings = seoWarnings(label, { title: fills.seoTitle, description: fills.seoDescription })
  if (fills.description !== undefined) warnings.push(...volatileFactWarnings(label, fills.description))
  return { fills, warnings }
}
