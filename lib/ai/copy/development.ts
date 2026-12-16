/**
 * Development (building) copy: headline, architecture narrative, finish packages and base SEO. Every unit
 * page shows this copy through `parentDevelopment->`, so units never repeat it.
 *
 * Fill only (decision 2026-12-16): the model writes only the fields whose HubSpot Website Copy field is empty
 * (`missing`); filled fields go in as read-only <kept_copy>. Only the missing fields come back.
 */

import type { FilePart } from 'ai'
import { cachedModelCall, type AiCache } from '../cache'
import type { CopyFieldKey } from '../copy-fields'
import { AiError, COPY_MODEL, generateStructured, type UsageLedger } from '../gateway'
import type { AttachmentFile } from '../inputs'
import { prepareForModel } from '../media'
import { DevelopmentCopy } from '../schemas'
import {
  cleanLine,
  cleanParagraphs,
  COPY_RULES,
  dataBlock,
  factLines,
  fillBlocks,
  fillLimitProblems,
  headlineCase,
  headlineProblems,
  HEADLINE_WORDS,
  keptHashes,
  seoWarnings,
  volatileFactWarnings,
  type KeptField,
} from './prompts'
import { askWithOneRetry } from './retry'
import { unitMixPromptLines, type UnitMix } from './unit-mix'

/** v5: fill only; kept Website Copy is read-only context, and the key holds its hashes and the fields to write. */
export const DEVELOPMENT_COPY_PROMPT_VERSION = 'development-copy-v5'
const COPY_TIMEOUT_MS = 90_000

export type DevelopmentFacts = {
  /** The building address, which is also its name on the website (HubSpot Project Name). */
  address: string
  neighborhood: string | null
  city: string
  projectType: string | null
  totalUnits: number
  /** YYYY-MM-DD */
  estimatedDelivery: string | null
  sharedAmenities: string[]
  finishHighlights: string[]
  /** The agent's brief (HubSpot Description). */
  brief: string | null
  /** Ranges over the drafted units (`unitMixOf`), not per-unit rows: one unit's small change keeps the same key. */
  unitMix: UnitMix
}

export type DevelopmentCopyField = keyof DevelopmentCopy

/** Model field → Website Copy registry key. */
export const DEVELOPMENT_COPY_KEYS: Readonly<Record<DevelopmentCopyField, CopyFieldKey>> = {
  headline: 'headline',
  architectureNarrative: 'buildingDescription',
  finishPackages: 'finishes',
  seoTitle: 'seoTitle',
  seoDescription: 'seoDescription',
}

export const DEVELOPMENT_COPY_FIELDS: readonly DevelopmentCopyField[] = ['headline', 'architectureNarrative', 'finishPackages', 'seoTitle', 'seoDescription']

const INSTRUCTIONS = `${COPY_RULES}

Task: copy for a multi-unit building page. Each unit has its own page that shows this building copy, so write about the building as a whole: architecture, construction, shared amenities, finishes common to all residences, the setting.
- The building is known by its street address. Refer to it by that address (or "the building"); never invent a name for it.
- headline: one marketing headline for the top of the page, ${HEADLINE_WORDS.min} to ${HEADLINE_WORDS.max} words, title case, no ending punctuation, in the spirit of "An Exclusive Collection On One Of Lincoln Park's Most Coveted Streets". Use only facts from the data (location, setting, scale, construction); no price, status or invented name, and do not quote the street address.
- <residences> gives ranges across the residences. Describe the mix in general terms; do not name or describe individual units (each has its own page).
- architectureNarrative: two or three paragraphs.
- finishPackages: group the finish items from <finish_highlights> and attached spec sheets by room or area (e.g. Kitchen, Primary Bath, Throughout). Use each room or area once. Reword items lightly for consistency, but add nothing.
- seoTitle and seoDescription for the building page.`

export type DevelopmentFill = { kept: KeptField[]; missing: DevelopmentCopyField[] }

export function developmentPromptText(facts: DevelopmentFacts, revisionNotes: string | null, fill: DevelopmentFill): string {
  const blocks = [
    dataBlock(
      'building_facts',
      factLines([
        ['building address', facts.address],
        ['neighborhood', facts.neighborhood],
        ['city', facts.city],
        ['project type', facts.projectType],
        ['residences', facts.totalUnits],
        ['estimated delivery', facts.estimatedDelivery],
      ])
    ),
    dataBlock('residences', factLines(unitMixPromptLines(facts.unitMix)) || 'none listed'),
    dataBlock('shared_amenities', facts.sharedAmenities.join('\n') || 'none listed'),
    dataBlock('finish_highlights', facts.finishHighlights.join('\n') || 'none listed'),
  ]
  if (facts.brief) blocks.push(dataBlock('agent_brief', facts.brief))
  blocks.push(...fillBlocks(revisionNotes, fill.kept, fill.missing))
  return blocks.join('\n\n')
}

export type DevelopmentCopyResult = { fills: Partial<DevelopmentCopy>; warnings: string[] }

/**
 * Cache-key inputs: facts, notes, spec sheets, the kept fields' hashes and the sorted fields to write. A change to
 * any kept field or to which fields are empty is a new key, so a cached answer can never land on other copy.
 * `fingerprint.ts` mirrors the HubSpot facts side of this key ("Building description").
 */
export function developmentCopyCacheInputs(facts: DevelopmentFacts, revisionNotes: string | null, specSheets: AttachmentFile[], fill: DevelopmentFill) {
  return {
    facts,
    revisionNotes,
    specSheets: specSheets.map((file) => `${file.fileId}@${file.updatedAt}`),
    kept: keptHashes(fill.kept),
    missing: [...fill.missing].sort(),
    instructions: INSTRUCTIONS,
  }
}

/** Finish groups as the model returned them, cleaned: headings without list dashes, one group per heading. */
export function cleanFinishPackages(raw: DevelopmentCopy['finishPackages']): DevelopmentCopy['finishPackages'] {
  const groups = new Map<string, { title: string; items: string[] }>()
  for (const pkg of raw) {
    const title = cleanLine(pkg.title.replace(/^[\s\-–—•*]+/, ''))
    const items = pkg.items.map((item) => cleanLine(item.replace(/^[\s\-–—•*]+/, ''))).filter((item) => item.length > 0)
    if (title.length === 0 || items.length === 0) continue
    const key = title.toLowerCase()
    const known = groups.get(key)
    if (known) known.items.push(...items)
    else groups.set(key, { title, items })
  }
  return [...groups.values()]
}

/** The missing fields from an answer, cleaned, plus what breaks a limit. Other fields in the answer are dropped. */
function cleanFills(raw: DevelopmentCopy, missing: readonly DevelopmentCopyField[]): { fills: Partial<DevelopmentCopy>; problems: string[] } {
  const fills: Partial<DevelopmentCopy> = {}
  const problems: string[] = []
  for (const field of missing) {
    switch (field) {
      case 'headline': {
        const headline = headlineCase(raw.headline)
        problems.push(...headlineProblems(headline).map((problem) => `${problem}: "${raw.headline}"`))
        problems.push(...fillLimitProblems('development', 'headline', { kind: 'text', text: headline }))
        fills.headline = headline
        break
      }
      case 'architectureNarrative': {
        const text = cleanParagraphs(raw.architectureNarrative)
        problems.push(...fillLimitProblems('development', 'buildingDescription', { kind: 'text', text }))
        fills.architectureNarrative = text
        break
      }
      case 'finishPackages': {
        const groups = cleanFinishPackages(raw.finishPackages)
        problems.push(...(groups.length === 0 ? ['finishPackages is empty'] : fillLimitProblems('development', 'finishes', { kind: 'finishes', groups })))
        fills.finishPackages = groups
        break
      }
      case 'seoTitle':
      case 'seoDescription': {
        const text = cleanLine(raw[field])
        problems.push(...fillLimitProblems('development', field, { kind: 'text', text }))
        fills[field] = text
        break
      }
    }
  }
  return { fills, problems }
}

export async function generateDevelopmentCopy(args: {
  facts: DevelopmentFacts
  specSheets: AttachmentFile[]
  revisionNotes: string | null
  fill: DevelopmentFill
  cache: AiCache
  ledger: UsageLedger
  purpose: string
}): Promise<DevelopmentCopyResult> {
  const { facts, fill } = args
  if (fill.missing.length === 0) throw new Error(`${args.purpose}: no empty Website Copy fields to fill (the caller skips the model call)`)
  const hasFinishData = facts.finishHighlights.length > 0 || args.specSheets.length > 0
  if (fill.missing.includes('finishPackages') && !hasFinishData) {
    throw new Error(`${args.purpose}: finishes asked for, but HubSpot has no finish highlights or spec sheets for ${facts.address}`)
  }
  const text = developmentPromptText(facts, args.revisionNotes, fill)
  const raw = await cachedModelCall({
    cache: args.cache,
    ledger: args.ledger,
    kind: 'development-copy',
    purpose: args.purpose,
    model: COPY_MODEL,
    promptVersion: DEVELOPMENT_COPY_PROMPT_VERSION,
    inputs: developmentCopyCacheInputs(facts, args.revisionNotes, args.specSheets, fill),
    schema: DevelopmentCopy,
    call: async () => {
      const files: FilePart[] = []
      for (const sheet of args.specSheets) files.push((await prepareForModel(sheet, { imageLongEdge: 2000 })).part)
      // An out-of-limits answer is asked again once; a second bad one throws and is never cached.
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
            schema: DevelopmentCopy,
            timeoutMs: COPY_TIMEOUT_MS,
            ledger: args.ledger,
          }),
        problems: (output) => cleanFills(output, fill.missing).problems,
      })
    },
  })
  // Cache hits are checked again: an answer cached under older rules never reaches HubSpot.
  const { fills, problems } = cleanFills(raw, fill.missing)
  if (problems.length > 0) throw new AiError('invalid_model_output', `${args.purpose}: ${problems.join('; ')}`)

  const label = `Development ${facts.address}`
  const warnings: string[] = []
  warnings.push(...seoWarnings(label, { title: fills.seoTitle, description: fills.seoDescription }))
  if (fills.architectureNarrative !== undefined) warnings.push(...volatileFactWarnings(label, fills.architectureNarrative))
  if (fills.headline !== undefined) warnings.push(...volatileFactWarnings(`${label} headline`, fills.headline))
  return { fills, warnings }
}
