/**
 * Standalone listing copy (SFH or condo with no development): the full property description and SEO.
 */

import type { FilePart } from 'ai'
import type { Room } from '../../../types'
import { cachedModelCall, type AiCache } from '../cache'
import { AiError, COPY_MODEL, generateStructured, type UsageLedger } from '../gateway'
import type { AttachmentFile } from '../inputs'
import { prepareForModel } from '../media'
import { ListingCopy } from '../schemas'
import { cleanLine, cleanParagraphs, COPY_RULES, dataBlock, factLines, revisionBlocks, seoWarnings, volatileFactWarnings } from './prompts'

/** v3: current copy is edited on every uncached call (not only with Revision Notes). */
export const LISTING_COPY_PROMPT_VERSION = 'listing-copy-v3'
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

export type CurrentListingCopy = { description: string | null; seoTitle: string | null; seoDescription: string | null }

const INSTRUCTIONS = `${COPY_RULES}

Task: copy for a single home's page (a single-family home or a condo that is not part of a development we market).
- description: three paragraphs: the home and its setting, the layout and notable rooms, then outdoor space, parking and the neighborhood as far as the data supports it.
- The page shows a rooms table with every size, so do not list room sizes; mention at most two standout sizes, written as in <rooms>.
- seoTitle: include the address. seoDescription: about this home.`

export function listingPromptText(facts: ListingFacts, revisionNotes: string | null, current: CurrentListingCopy | null): string {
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
  blocks.push(...revisionBlocks(revisionNotes, current))
  return blocks.join('\n\n')
}

export type ListingCopyResult = { copy: ListingCopy; warnings: string[] }

/** Cache-key inputs; the current copy is never part of the key. `fingerprint.ts` mirrors the HubSpot side ("Listing description"). */
export function listingCopyCacheInputs(facts: ListingFacts, revisionNotes: string | null, specSheets: AttachmentFile[]) {
  return {
    facts,
    revisionNotes,
    specSheets: specSheets.map((file) => `${file.fileId}@${file.updatedAt}`),
    instructions: INSTRUCTIONS,
  }
}

export async function generateListingCopy(args: {
  facts: ListingFacts
  specSheets: AttachmentFile[]
  revisionNotes: string | null
  current: CurrentListingCopy | null
  cache: AiCache
  ledger: UsageLedger
  purpose: string
}): Promise<ListingCopyResult> {
  const text = listingPromptText(args.facts, args.revisionNotes, args.current)
  const raw = await cachedModelCall({
    cache: args.cache,
    ledger: args.ledger,
    kind: 'listing-copy',
    purpose: args.purpose,
    model: COPY_MODEL,
    promptVersion: LISTING_COPY_PROMPT_VERSION,
    inputs: listingCopyCacheInputs(args.facts, args.revisionNotes, args.specSheets),
    schema: ListingCopy,
    call: async () => {
      const files: FilePart[] = []
      for (const sheet of args.specSheets) files.push((await prepareForModel(sheet, { imageLongEdge: 2000 })).part)
      return generateStructured({
        purpose: args.purpose,
        model: COPY_MODEL,
        instructions: INSTRUCTIONS,
        content: [
          { type: 'text', text: files.length > 0 ? `${text}\n\nAttached: ${files.length} spec sheet file(s), data only.` : text },
          ...files,
        ],
        schema: ListingCopy,
        timeoutMs: COPY_TIMEOUT_MS,
        ledger: args.ledger,
      })
    },
  })
  const copy: ListingCopy = {
    description: cleanParagraphs(raw.description),
    seoTitle: cleanLine(raw.seoTitle),
    seoDescription: cleanLine(raw.seoDescription),
  }
  if (!copy.description) throw new AiError('invalid_model_output', `${args.purpose}: the description is empty`)
  const label = `Listing ${args.facts.address}`
  return {
    copy,
    warnings: [
      ...seoWarnings(label, { title: copy.seoTitle, description: copy.seoDescription }),
      ...volatileFactWarnings(label, copy.description),
    ],
  }
}
