/**
 * Imports a developer's brochure PDF into Sanity drafts for the property pages at /inventory/<slug>.
 *
 *   npx tsx tools/import-brochure.ts --brochure <pdf> [--renderings <pdf>] --slug <slug> \
 *     [--dataset staging|production] [--dry-run] [--fresh]
 *
 * 1. poppler reads the PDFs: text per page, page renders, embedded images (tools/brochure/pdf.ts).
 * 2. One AI Gateway call copies the brochure into fixed fields (tools/brochure/extraction.ts). The answer is
 *    cached by PDF hash, so a re-run of the same PDFs makes no model call (--fresh asks again).
 * 3. Every copied string is checked against the PDF text and the structure is validated; any problem stops
 *    the import (tools/brochure/verify.ts).
 * 4. Copy corrections from tools/properties/<slug>.json are applied (tools/brochure/corrections.ts).
 * 5. Drafts are written for the development and each unit, with images and the brochure PDF as assets
 *    (tools/brochure/sanity.ts). Nothing is published. A summary lists every changed field.
 *
 * Default dataset: staging. Production also needs --confirm-production.
 */
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { config as loadEnv } from 'dotenv'
import { UsageLedger } from '@/lib/ai/gateway'
import { loadPropertyConfig } from './brochure/config'
import { applyCorrections } from './brochure/corrections'
import { EXTRACTION_MODEL, extractBrochure, extractionSchema, type BrochureExtraction } from './brochure/extraction'
import { normalizeExtraction } from './brochure/normalize'
import { readPdf, type PdfDocument } from './brochure/pdf'
import { developmentId, listingAgents, planDocuments, sanityClient, writePlan, type Dataset } from './brochure/sanity'
import { structureProblems, unverifiedStrings } from './brochure/verify'

const USAGE =
  'Usage: npx tsx tools/import-brochure.ts --brochure <pdf> [--renderings <pdf>] --slug <slug> ' +
  '[--dataset staging|production] [--dry-run] [--fresh] [--confirm-production]'

/** Bump when the prompt or extraction schema changes, so cached answers are not reused. */
const EXTRACTION_VERSION = 'v2'

const CACHE_DIR = path.join(process.cwd(), 'node_modules', '.cache', 'brochure-import')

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

function parseCli() {
  const { values } = parseArgs({
    options: {
      brochure: { type: 'string' },
      renderings: { type: 'string' },
      slug: { type: 'string' },
      dataset: { type: 'string', default: 'staging' },
      'dry-run': { type: 'boolean', default: false },
      fresh: { type: 'boolean', default: false },
      'confirm-production': { type: 'boolean', default: false },
    },
    strict: true,
  })
  if (!values.brochure || !values.slug) throw new Error(USAGE)
  if (values.dataset !== 'staging' && values.dataset !== 'production') {
    throw new Error(`--dataset must be staging or production\n${USAGE}`)
  }
  const dataset: Dataset = values.dataset
  if (dataset === 'production' && !values['dry-run'] && !values['confirm-production']) {
    throw new Error('Writing to production needs --confirm-production (and the user’s approval). Try --dataset staging first.')
  }
  return {
    brochure: path.resolve(values.brochure),
    renderings: values.renderings ? path.resolve(values.renderings) : null,
    slug: values.slug,
    dataset,
    dryRun: values['dry-run'],
    fresh: values.fresh,
  }
}

async function readCache(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8')
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null
    throw error
  }
}

async function cachedExtraction(
  brochure: PdfDocument,
  renderings: PdfDocument | null,
  fresh: boolean,
  ledger: UsageLedger
): Promise<{ data: BrochureExtraction; cached: boolean }> {
  const cacheKey = createHash('sha256')
    .update([EXTRACTION_VERSION, EXTRACTION_MODEL, brochure.sha256, renderings?.sha256 ?? 'none'].join('|'))
    .digest('hex')
  const file = path.join(CACHE_DIR, `${cacheKey}.json`)
  if (!fresh) {
    const cached = await readCache(file)
    if (cached !== null) return { data: extractionSchema.parse(JSON.parse(cached)), cached: true }
  }
  const data = await extractBrochure(brochure, renderings, ledger)
  await mkdir(CACHE_DIR, { recursive: true })
  await writeFile(file, JSON.stringify(data, null, 2))
  return { data, cached: false }
}

function section(title: string) {
  console.log(`\n== ${title}`)
}

async function main() {
  const args = parseCli()
  // Same precedence as Next: .env.development.local, then .env.local (process env wins over both).
  loadEnv({ path: ['.env.development.local', '.env.local'], quiet: true })
  const { config, file: configFile } = await loadPropertyConfig(args.slug)
  const client = sanityClient(args.dataset)

  console.log(`Brochure import: ${args.slug} → Sanity ${args.dataset}${args.dryRun ? ' (dry run, nothing is written)' : ''}`)
  console.log(`Config: ${path.relative(process.cwd(), configFile)}`)

  const workDir = await mkdtemp(path.join(os.tmpdir(), 'brochure-import-'))
  try {
    section('Reading PDFs')
    const brochure = await readPdf(args.brochure, 'b', workDir)
    const renderings = args.renderings ? await readPdf(args.renderings, 'r', workDir) : null
    for (const doc of [brochure, renderings]) {
      if (doc) console.log(`${doc.fileName}: ${doc.pages.length} pages, ${doc.images.length} images, sha256 ${doc.sha256.slice(0, 12)}`)
    }
    const docs = renderings ? [brochure, renderings] : [brochure]
    const images = docs.flatMap((doc) => doc.images)

    section('Extracting')
    const ledger = new UsageLedger()
    const { data: answer, cached } = await cachedExtraction(brochure, renderings, args.fresh, ledger)
    if (cached) {
      console.log(`Reused the cached answer for these PDFs (no model call). --fresh asks ${EXTRACTION_MODEL} again.`)
    } else {
      const totals = ledger.totals()
      console.log(
        `${EXTRACTION_MODEL}: ${totals.inputTokens} input + ${totals.outputTokens} output tokens` +
          (totals.callsWithoutCost === 0 ? `, $${totals.costUsd.toFixed(4)}` : '')
      )
    }

    const { data: raw, hyphensRestored } = normalizeExtraction(answer, docs)
    if (hyphensRestored > 0) console.log(`Restored line-break hyphens in ${hyphensRestored} string(s) (e.g. three-bedroom)`)

    section('Verifying')
    const problems = [...unverifiedStrings(raw, docs), ...structureProblems(raw, images)]
    if (problems.length > 0) {
      throw new Error(
        `The extraction failed ${problems.length} check(s); nothing was written:\n- ${problems.join('\n- ')}\n` +
          'If the PDF is right and the model misread it, run again with --fresh.'
      )
    }
    console.log(`Every copied string is in the PDF text; ${raw.units.length} units, ${raw.gallery.length} gallery images.`)

    const { value: data, counts } = applyCorrections<BrochureExtraction>(raw, config.corrections, NOT_COPY)
    for (const count of counts) {
      console.log(`Correction "${count.from}" → "${count.to}": ${count.replaced} replaced, ${count.skipped} left as is`)
      if (count.replaced === 0) console.warn(`  Warning: "${count.from}" was not found. Is this correction still needed?`)
    }

    section('Mapping')
    const { refs, warnings } = await listingAgents(client, data)
    for (const warning of warnings) console.warn(`Warning: ${warning}`)
    const plan = planDocuments({ data, config, brochure, images, agentRefs: refs })
    console.log('Not in the brochure, left empty: price, square footage, estimated delivery date, MLS number, HOA, taxes.')
    console.log(`Unit status (from the config, not the PDF): ${config.unitStatus}`)

    section(args.dryRun ? 'Changes (dry run)' : 'Writing drafts')
    const result = await writePlan(client, plan, {
      dryRun: args.dryRun,
      importInfo: {
        fileName: brochure.fileName,
        sha256: brochure.sha256,
        model: EXTRACTION_MODEL,
        importedAt: new Date().toISOString(),
      },
    })
    for (const change of result.changes) {
      console.log(`${change.status.padEnd(9)} ${change.id} (${change.label})`)
      if (change.status === 'changed') for (const field of change.fields) console.log(`            ${field}`)
    }
    for (const stale of result.staleUnits) console.log(`stale     ${stale.id}: ${stale.action}`)
    console.log(`Assets: ${result.assetsToUpload.length} to upload, ${result.assetsReused} already in the dataset`)

    const unchanged =
      result.changes.every((change) => change.status === 'unchanged') &&
      result.staleUnits.every((stale) => stale.action !== 'delete draft')
    section('Done')
    if (args.dryRun) console.log('Dry run: nothing was written.')
    else if (unchanged) console.log('No changes: the drafts already match this brochure.')
    else console.log('Drafts written. Nothing was published.')
    console.log(`Preview (internal-tools login): /client/preview/${developmentId(args.slug)}`)
    console.log(`Publish after review: Studio > Developments > ${data.building.address}, then each unit.`)
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}

main().catch((error: unknown) => {
  console.error(`\n${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
