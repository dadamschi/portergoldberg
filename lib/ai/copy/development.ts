/**
 * Development (building) copy: headline, architecture narrative, finish packages and base SEO. Every unit
 * page shows this copy through `parentDevelopment->`, so units never repeat it.
 */

import type { FilePart } from 'ai'
import { cachedModelCall, type AiCache } from '../cache'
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
  headlineCase,
  headlineProblems,
  HEADLINE_WORDS,
  seoWarnings,
  volatileFactWarnings,
} from './prompts'
import { askWithOneRetry } from './retry'

export const DEVELOPMENT_COPY_PROMPT_VERSION = 'development-copy-v3'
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
  unitMix: { unitNumber: string; beds: string | null; baths: string | null; sqft: string | null; levels: number | null }[]
}

export type CurrentDevelopmentCopy = {
  headline: string | null
  architectureNarrative: string | null
  finishPackages: { title: string; items: string[] }[]
  seoTitle: string | null
  seoDescription: string | null
}

const INSTRUCTIONS = `${COPY_RULES}

Task: copy for a multi-unit building page. Each unit has its own page that shows this building copy, so write about the building as a whole: architecture, construction, shared amenities, finishes common to all residences, the setting.
- The building is known by its street address. Refer to it by that address (or "the building"); never invent a name for it.
- headline: one marketing headline for the top of the page, ${HEADLINE_WORDS.min} to ${HEADLINE_WORDS.max} words, title case, no ending punctuation, in the spirit of "An Exclusive Collection On One Of Lincoln Park's Most Coveted Streets". Use only facts from the data (location, setting, scale, construction); no price, status or invented name, and do not quote the street address.
- architectureNarrative: two or three paragraphs.
- finishPackages: group the finish items from <finish_highlights> and attached spec sheets by room or area (e.g. Kitchen, Primary Bath, Throughout). Reword items lightly for consistency, but add nothing. Return an empty list when there is no finish data.
- seoTitle and seoDescription for the building page.`

function unitMixLines(facts: DevelopmentFacts): string {
  return facts.unitMix
    .map((unit) =>
      factLines([
        ['unit', unit.unitNumber],
        ['beds', unit.beds],
        ['baths', unit.baths],
        ['size', unit.sqft],
        ['interior levels', unit.levels],
      ]).replace(/\n/g, ', ')
    )
    .join('\n')
}

export function developmentPromptText(facts: DevelopmentFacts, revisionNotes: string | null, current: CurrentDevelopmentCopy | null): string {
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
    dataBlock('residences', unitMixLines(facts) || 'none listed'),
    dataBlock('shared_amenities', facts.sharedAmenities.join('\n') || 'none listed'),
    dataBlock('finish_highlights', facts.finishHighlights.join('\n') || 'none listed'),
  ]
  if (facts.brief) blocks.push(dataBlock('agent_brief', facts.brief))
  if (revisionNotes) {
    blocks.push(dataBlock('revision_notes', revisionNotes))
    if (current) blocks.push(dataBlock('current_copy', JSON.stringify(current, null, 2)))
  }
  return blocks.join('\n\n')
}

export type DevelopmentCopyResult = { copy: DevelopmentCopy; warnings: string[] }

function headlineLimitProblems(headline: string): string[] {
  return headlineProblems(headlineCase(headline)).map((problem) => `${problem}: "${headline}"`)
}

/** Throws on a headline outside the approved limits (cache hits; fresh answers go through askWithOneRetry). */
function assertHeadline(purpose: string, headline: string): void {
  const problems = headlineLimitProblems(headline)
  if (problems.length > 0) throw new AiError('invalid_model_output', `${purpose}: ${problems.join('; ')}`)
}

export async function generateDevelopmentCopy(args: {
  facts: DevelopmentFacts
  specSheets: AttachmentFile[]
  revisionNotes: string | null
  current: CurrentDevelopmentCopy | null
  cache: AiCache
  ledger: UsageLedger
  purpose: string
}): Promise<DevelopmentCopyResult> {
  const { facts } = args
  const text = developmentPromptText(facts, args.revisionNotes, args.current)
  const raw = await cachedModelCall({
    cache: args.cache,
    ledger: args.ledger,
    kind: 'development-copy',
    purpose: args.purpose,
    model: COPY_MODEL,
    promptVersion: DEVELOPMENT_COPY_PROMPT_VERSION,
    // The current copy is context for a revision, not part of the key: same facts + same notes → same copy.
    inputs: {
      facts,
      revisionNotes: args.revisionNotes,
      specSheets: args.specSheets.map((file) => `${file.fileId}@${file.updatedAt}`),
      instructions: INSTRUCTIONS,
    },
    schema: DevelopmentCopy,
    call: async () => {
      const files: FilePart[] = []
      for (const sheet of args.specSheets) files.push((await prepareForModel(sheet, { imageLongEdge: 2000 })).part)
      // An out-of-limits headline is asked again once; a second bad one throws and is never cached.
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
        problems: (output) => headlineLimitProblems(output.headline),
      })
    },
  })
  assertHeadline(args.purpose, raw.headline)

  const hasFinishData = facts.finishHighlights.length > 0 || args.specSheets.length > 0
  const finishPackages = raw.finishPackages
    .map((pkg) => ({ title: cleanLine(pkg.title), items: pkg.items.map(cleanLine).filter((item) => item.length > 0) }))
    .filter((pkg) => pkg.title.length > 0 && pkg.items.length > 0)
  if (!hasFinishData && finishPackages.length > 0) {
    throw new AiError(
      'invented_facts',
      `${args.purpose}: the model returned finish packages, but HubSpot has no finish highlights or spec sheets for ${facts.address}`
    )
  }
  const copy: DevelopmentCopy = {
    headline: headlineCase(raw.headline),
    architectureNarrative: cleanParagraphs(raw.architectureNarrative),
    finishPackages,
    seoTitle: cleanLine(raw.seoTitle),
    seoDescription: cleanLine(raw.seoDescription),
  }
  if (!copy.architectureNarrative) {
    throw new AiError('invalid_model_output', `${args.purpose}: the architecture narrative is empty`)
  }
  const label = `Development ${facts.address}`
  return {
    copy,
    warnings: [
      ...seoWarnings(label, { title: copy.seoTitle, description: copy.seoDescription }),
      ...volatileFactWarnings(label, copy.architectureNarrative),
      ...volatileFactWarnings(`${label} headline`, copy.headline),
    ],
  }
}
