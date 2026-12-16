/**
 * Builds Sanity drafts for one HubSpot bundle with lib/ai (Phase 3). HubSpot is only read.
 *
 * Live HubSpot record:
 *   npx tsx scripts/pipeline/build-draft.ts --record <id> --object <0-420|0-970> --dataset staging [--dry-run]
 * Local fixture (no test Development exists in HubSpot yet):
 *   npx tsx scripts/pipeline/build-draft.ts --fixture scripts/pipeline/fixtures/1658-burling-test.json \
 *     --files <dir with the fixture files> --dataset staging [--dry-run]
 *
 * Options:
 *   --dataset <name>       required. Anything but "staging" also needs --allow-production.
 *   --dry-run              Sanity dryRun:true; uploads and AI-cache writes are reported, not performed.
 *   --cache-dir <dir>      also cache AI answers in local files (outside the repo), read before the Sanity cache.
 *   --report <file.json>   write the full BuildResult (outside the repo).
 *
 * Env: .env.local (HUBSPOT_API_KEY, NEXT_PUBLIC_SANITY_PROJECT_ID, SANITY_API_WRITE_TOKEN) and
 * .env.development.local (VERCEL_OIDC_TOKEN from `vercel env pull`) or AI_GATEWAY_API_KEY.
 */

import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { config } from 'dotenv'
import { createFileAiCache, createLayeredAiCache, createSanityAiCache, type AiCache } from '../../lib/ai/cache'
import { AiError } from '../../lib/ai/gateway'
import { loadHubSpotInput, PipelineInputError, type BuildInput } from '../../lib/ai/inputs'
import { buildDrafts, type BuildResult } from '../../lib/ai/property-builder'
import { createPipelineClient } from '../../lib/ai/sanity-client'
import { trackedCopyEntries } from '../../lib/listing-sync/copy-sync'
import { driverDocId } from '../../lib/listing-sync/source'
import { readCopyLedger } from '../../lib/listing-sync/state'
import { loadFixture } from './fixture'

config({ path: '.env.local', quiet: true })
config({ path: '.env.development.local', quiet: true })

type Source = { kind: 'record'; recordId: string; objectType: string } | { kind: 'fixture'; fixture: string; files: string }

type Args = {
  source: Source
  dataset: string
  dryRun: boolean
  cacheDir: string | null
  report: string | null
}

const SWITCHES = new Set(['--dry-run', '--allow-production'])
const VALUE_FLAGS = new Set(['--record', '--object', '--fixture', '--files', '--dataset', '--cache-dir', '--report'])

/** List prices for google/gemini-2.5-flash (USD per million tokens), used only when the Gateway reports no cost. */
const LIST_PRICE_PER_M = { input: 0.3, output: 2.5 }

function outsideRepo(dir: string, flag: string): string {
  const resolved = path.resolve(dir)
  const relative = path.relative(process.cwd(), resolved)
  if (!relative.startsWith('..') && !path.isAbsolute(relative)) throw new Error(`${flag} ${resolved} must be outside the repo`)
  return resolved
}

function parseArgs(argv: string[]): Args {
  const values = new Map<string, string>()
  const switches = new Set<string>()
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (SWITCHES.has(flag)) {
      switches.add(flag)
      continue
    }
    if (!VALUE_FLAGS.has(flag)) throw new Error(`Unknown argument "${flag}". See the usage block at the top of this file.`)
    const value = argv[i + 1]
    if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value`)
    values.set(flag, value)
    i++
  }

  const dataset = values.get('--dataset')
  if (!dataset) throw new Error('--dataset is required (use staging)')
  if (dataset !== 'staging' && !switches.has('--allow-production')) {
    throw new Error(`Refusing to write to dataset "${dataset}": only "staging" is allowed without --allow-production`)
  }

  const record = values.get('--record')
  const fixture = values.get('--fixture')
  if ((record === undefined) === (fixture === undefined)) throw new Error('Pass exactly one of --record <id> or --fixture <path>')
  let source: Source
  if (record !== undefined) {
    const objectType = values.get('--object')
    if (!objectType) throw new Error('--record needs --object <0-420|0-970>')
    if (values.has('--files')) throw new Error('--files only applies with --fixture')
    source = { kind: 'record', recordId: record, objectType }
  } else {
    const files = values.get('--files')
    if (!files) throw new Error('--fixture needs --files <dir with the downloaded fixture files>')
    if (values.has('--object')) throw new Error('--object only applies with --record')
    source = { kind: 'fixture', fixture: fixture ?? '', files: outsideRepo(files, '--files') }
  }

  const cacheDir = values.get('--cache-dir')
  const report = values.get('--report')
  return {
    source,
    dataset,
    dryRun: switches.has('--dry-run'),
    cacheDir: cacheDir ? outsideRepo(cacheDir, '--cache-dir') : null,
    report: report ? outsideRepo(report, '--report') : null,
  }
}

function printResult(result: BuildResult): void {
  console.log(`\n=== ${result.dryRun ? 'DRY RUN' : 'WRITTEN'} · dataset ${result.dataset} · transaction ${result.transactionId}`)
  for (const doc of result.documents) {
    const unit = doc.unitNumber ? ` unit ${doc.unitNumber}` : ''
    const pending = doc.pendingFields.length > 0 ? ` pending(dry-run): ${doc.pendingFields.join(',')}` : ''
    console.log(
      `${doc.mode.padEnd(6)} ${doc.draftId.padEnd(34)} ${doc.role}${unit} slug=${doc.slug} rooms=${doc.rooms} ` +
        `levels=${doc.interiorLevels.length}${doc.revisionNotesSha ? ` notes=${doc.revisionNotesSha}` : ''}${pending}`
    )
    for (const change of doc.correctionsApplied) console.log(`       corrected ${change.room}: ${change.from} → ${change.to}`)
  }
  for (const unit of result.skippedUnits) console.log(`skipped unit ${unit.unitNumber ?? unit.hubspotId}: ${unit.reason}`)

  const byStatus = new Map<string, number>()
  for (const asset of result.assets) byStatus.set(asset.status, (byStatus.get(asset.status) ?? 0) + 1)
  console.log(`\nassets: ${[...byStatus].map(([status, count]) => `${count} ${status}`).join(', ') || 'none'}`)
  for (const asset of result.assets) console.log(`  ${asset.status.padEnd(12)} ${asset.sourceId.padEnd(28)} ${asset.assetId ?? '-'}`)

  console.log(`\nwarnings (${result.warnings.length}):`)
  for (const warning of result.warnings) console.log(`  [${warning.recordId}] ${warning.message}`)

  const totals = result.usage.totals
  const estimate = (totals.inputTokens * LIST_PRICE_PER_M.input + totals.outputTokens * LIST_PRICE_PER_M.output) / 1_000_000
  console.log(
    `\nusage: ${totals.modelCalls} model calls, ${totals.cachedAnswers} cached answers, ` +
      `${totals.inputTokens} input + ${totals.outputTokens} output tokens; ` +
      `gateway cost $${totals.costUsd.toFixed(4)}${totals.callsWithoutCost > 0 ? ` (${totals.callsWithoutCost} calls without a reported cost)` : ''}; ` +
      `list-price estimate $${estimate.toFixed(4)}`
  )
  for (const call of result.usage.calls) {
    console.log(
      `  ${call.cached ? 'cache' : 'model'} ${call.purpose.padEnd(32)} ${call.inputTokens ?? '-'} in / ${call.outputTokens ?? '-'} out` +
        `${call.costUsd !== null ? ` $${call.costUsd.toFixed(5)}` : ''}${call.cached ? '' : ` ${(call.durationMs / 1000).toFixed(1)}s`}` +
        (call.waitedMs > 0 ? ` (waited ${(call.waitedMs / 1000).toFixed(0)}s for the rate limit)` : '')
    )
  }
  console.log(`cache: ${result.cache.label}${result.cache.skippedWrites > 0 ? ` (${result.cache.skippedWrites} writes skipped: dry run)` : ''}`)

  for (const [recordId, notes] of Object.entries(result.notesByRecord)) {
    console.log(`\n--- ai_sync_notes for HubSpot record ${recordId} (${notes.length} chars) ---\n${notes}`)
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  let input: BuildInput
  if (args.source.kind === 'record') {
    console.log(`Reading HubSpot ${args.source.objectType} ${args.source.recordId} (read-only)…`)
    input = await loadHubSpotInput({ objectType: args.source.objectType, recordId: args.source.recordId })
  } else {
    console.log(`Loading fixture ${args.source.fixture} (files from ${args.source.files})…`)
    input = (await loadFixture(args.source.fixture, args.source.files)).input
  }
  const bundle = input.bundle
  console.log(
    bundle.kind === 'development'
      ? `Bundle: development ${bundle.development.id} "${bundle.development.native.hs_name}" with ${bundle.units.length} units, ${input.attachments.length} attachments`
      : `Bundle: standalone listing ${bundle.listing.id} "${bundle.listing.native.hs_name}", ${input.attachments.length} attachments`
  )

  const client = createPipelineClient(args.dataset)
  const sanityCache = createSanityAiCache(client, { dryRun: args.dryRun })
  const cache: AiCache = args.cacheDir ? createLayeredAiCache([createFileAiCache(args.cacheDir), sanityCache]) : sanityCache

  // The sync's Website Copy ledger for this driver: untracked empty HubSpot fields adopt the website text.
  const driver = bundle.kind === 'development' ? bundle.development : bundle.listing
  const copyEntries = trackedCopyEntries(await readCopyLedger(client, driverDocId({ objectTypeId: driver.objectTypeId, id: driver.id })))
  const result = await buildDrafts(input, {
    dataset: args.dataset,
    dryRun: args.dryRun,
    cache,
    log: (line) => console.log(`  · ${line}`),
    copyEntries,
  })
  printResult(result)
  if (args.report) {
    await writeFile(args.report, JSON.stringify(result, null, 2))
    console.log(`\nreport: ${args.report}`)
  }
}

main().catch((error: unknown) => {
  if (error instanceof PipelineInputError) {
    console.error(`\nNOT READY: ${error.message}`)
    process.exit(2)
  }
  if (error instanceof AiError) {
    console.error(`\nAI ERROR [${error.code}]: ${error.message}`)
    process.exit(3)
  }
  console.error('\nFAILED:', error instanceof Error ? (error.stack ?? error.message) : error)
  process.exit(1)
})
