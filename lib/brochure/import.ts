/**
 * The brochure import, shared by the CLI (tools/import-brochure.ts) and the internal tool
 * (/client/property-import):
 *
 * 1. Read the PDFs: text per page and every embedded JPEG (pdf.ts).
 * 2. One AI Gateway call copies the brochure into fixed fields (extraction.ts). The answer is kept on the
 *    property's settings doc, keyed by the PDFs' hashes, so importing the same PDFs again makes no model call.
 * 3. Every copied string is checked against the PDF text and the structure is validated (verify.ts). Any
 *    problem stops the import before anything is written.
 * 4. Copy corrections from the settings are applied (corrections.ts).
 * 5. Drafts are written for the development and each unit, with images and the brochure PDF as assets,
 *    together with the settings doc (sanity.ts). Nothing is published.
 */
import { createHash } from 'node:crypto'
import { UsageLedger } from '@/lib/ai/gateway'
import { applyCorrections, type CorrectionCount } from './corrections'
import { EXTRACTION_MODEL, extractBrochure, extractionSchema, type BrochureExtraction } from './extraction'
import { normalizeExtraction } from './normalize'
import { readPdf, type PdfDocument } from './pdf'
import {
  developmentId,
  listingAgents,
  planDocuments,
  sanityClient,
  unitId,
  writePlan,
  type Dataset,
  type DocChange,
  type WriteResult,
} from './sanity'
import { loadSettings, settingsDoc, type ExtractionCache, type ImportSettings } from './settings'
import { structureProblems, unverifiedStrings } from './verify'

/** Bump when the prompt or extraction schema changes, so saved answers are not reused. */
export const EXTRACTION_VERSION = 'v3'

/** Fields that hold ids, emails or enum values, never copy: corrections must not touch them. */
const NOT_COPY = new Set([
  'heroImageId',
  'floorPlanImageId',
  'mapImageId',
  'imageId',
  'email',
  'phone',
  'unitNumbers',
  'unitNumber',
  'type',
  'projectType',
])

/** The import found problems in the AI answer or the PDFs. Nothing was written. */
export class ImportProblemsError extends Error {
  readonly problems: string[]
  constructor(summary: string, problems: string[]) {
    super(`${summary}\n- ${problems.join('\n- ')}`)
    this.name = 'ImportProblemsError'
    this.problems = problems
  }
}

export type PdfInput = { fileName: string; bytes: Buffer }

export type ImportInput = {
  dataset: Dataset
  settings: ImportSettings
  /** `new`: the slug must not be in use yet. `update`: the property must already exist. */
  mode: 'new' | 'update'
  brochure: PdfInput
  renderings: PdfInput | null
  dryRun: boolean
  /** Ask the model again even when an answer for these PDFs is saved. */
  fresh: boolean
  onProgress: (message: string) => void
}

export type ImportReport = {
  slug: string
  dataset: Dataset
  developmentId: string
  address: string
  units: { id: string; unitNumber: string }[]
  outcome: 'written' | 'unchanged' | 'dry-run'
  reusedAnswer: boolean
  model: string
  costUsd: number | null
  pdfs: { fileName: string; pages: number; images: number; sha256: string }[]
  hyphensRestored: number
  corrections: CorrectionCount[]
  warnings: string[]
  changes: DocChange[]
  settingsChanged: boolean
  staleUnits: WriteResult['staleUnits']
  assetsUploaded: number
  assetsReused: number
}

function cacheKey(brochure: PdfDocument, renderings: PdfDocument | null): string {
  return createHash('sha256')
    .update([EXTRACTION_VERSION, EXTRACTION_MODEL, brochure.sha256, renderings?.sha256 ?? 'none'].join('|'))
    .digest('hex')
}

export async function runBrochureImport(input: ImportInput): Promise<ImportReport> {
  const { settings, onProgress } = input
  const client = sanityClient(input.dataset)
  const slug = settings.slug
  const devId = developmentId(slug)

  const stored = await loadSettings(client, slug)
  if (input.mode === 'new' && stored) throw new Error(`A property with the web address "${slug}" is already set up. Open it from the list instead.`)
  if (input.mode === 'update' && !stored) throw new Error(`No property "${slug}" is set up for import yet.`)
  const clash = await client.fetch<string[]>(
    `*[_type == "development" && slug.current == $slug && !(_id in [$id, "drafts." + $id])]._id`,
    { slug, id: devId }
  )
  if (clash.length > 0) throw new Error(`Another development already uses the web address "${slug}" (${clash.join(', ')}). Pick a different one.`)

  onProgress('Reading the PDFs')
  const brochure = await readPdf(input.brochure.bytes, input.brochure.fileName, 'b')
  const renderings = input.renderings ? await readPdf(input.renderings.bytes, input.renderings.fileName, 'r') : null
  const docs = renderings ? [brochure, renderings] : [brochure]
  const images = docs.flatMap((doc) => doc.images)

  const key = cacheKey(brochure, renderings)
  const ledger = new UsageLedger()
  let answer: BrochureExtraction
  let cache: ExtractionCache
  const reusedAnswer = !input.fresh && stored?.extractionCache?.key === key
  if (reusedAnswer && stored?.extractionCache) {
    onProgress('Reusing the saved AI answer for these PDFs')
    cache = stored.extractionCache
    answer = extractionSchema.parse(JSON.parse(cache.json))
  } else {
    onProgress(`Reading the brochure with AI (${EXTRACTION_MODEL}); this takes a minute or two`)
    answer = await extractBrochure(brochure, renderings, ledger)
    cache = { key, model: EXTRACTION_MODEL, json: JSON.stringify(answer), createdAt: new Date().toISOString() }
  }
  const totals = ledger.totals()

  onProgress('Checking every copied word against the PDF')
  const { data: raw, hyphensRestored } = normalizeExtraction(answer, docs)
  const problems = [...unverifiedStrings(raw, docs), ...structureProblems(raw, images)]
  if (problems.length > 0) {
    throw new ImportProblemsError(`The import found ${problems.length} problem(s), so nothing was saved:`, problems)
  }
  const { value: data, counts } = applyCorrections<BrochureExtraction>(raw, settings.corrections, NOT_COPY)

  onProgress('Matching agents and images')
  const { refs, warnings } = await listingAgents(client, data)
  for (const count of counts) {
    if (count.replaced === 0) warnings.push(`Correction "${count.from}" → "${count.to}" did not match anything. Is it still needed?`)
  }
  const plan = planDocuments({ data, settings, floorPlans: stored?.floorPlans ?? [], brochure, images, agentRefs: refs })

  onProgress(input.dryRun ? 'Comparing with Sanity (dry run)' : 'Saving drafts to Sanity')
  const result = await writePlan(client, plan, {
    dryRun: input.dryRun,
    // A new property has no replaced floor plans yet.
    settings: settingsDoc(settings, cache, stored?.floorPlans ?? []),
    importInfo: { fileName: brochure.fileName, sha256: brochure.sha256, model: cache.model, importedAt: new Date().toISOString() },
  })
  const docsUnchanged =
    result.changes.every((change) => change.status === 'unchanged') && result.staleUnits.every((stale) => stale.action !== 'delete draft')

  return {
    slug,
    dataset: input.dataset,
    developmentId: devId,
    address: data.building.address,
    units: data.units.map((unit) => ({ id: unitId(slug, unit.unitNumber), unitNumber: unit.unitNumber })),
    outcome: input.dryRun ? 'dry-run' : docsUnchanged ? 'unchanged' : 'written',
    reusedAnswer,
    model: cache.model,
    costUsd: reusedAnswer || totals.callsWithoutCost > 0 ? null : totals.costUsd,
    pdfs: docs.map((doc) => ({ fileName: doc.fileName, pages: doc.pages.length, images: doc.images.length, sha256: doc.sha256 })),
    hyphensRestored,
    corrections: counts,
    warnings,
    changes: result.changes,
    settingsChanged: result.settingsChanged,
    staleUnits: result.staleUnits,
    assetsUploaded: input.dryRun || docsUnchanged ? 0 : result.assetsToUpload.length,
    assetsReused: result.assetsReused,
  }
}
