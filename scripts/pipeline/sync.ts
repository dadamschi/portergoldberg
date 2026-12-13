/**
 * Runs the HubSpot → Sanity listing sync (lib/listing-sync) from the command line.
 *
 *   One record:  npx tsx scripts/pipeline/sync.ts --record <id> --object <0-970|0-420> --dataset staging --hubspot print --slack print
 *   Full scan:   npx tsx scripts/pipeline/sync.ts --scan --dataset staging --hubspot print --slack print
 *   Fixture:     npx tsx scripts/pipeline/sync.ts --fixture scripts/pipeline/fixtures/1658-burling-test.json --files <dir> \
 *                  --dataset staging --hubspot print --slack print --status generate_ai_draft --changed-at 2026-12-13T20:00:00Z
 *
 * Options:
 *   --dataset <name>             required; "production" is refused.
 *   --hubspot print|write        required. write needs --allow-records (the user-approved record ids) and live HubSpot.
 *   --allow-records <ids>        comma-separated HubSpot record ids the run may write (write mode only).
 *   --slack print|send           required. send needs SLACK_WEBHOOK_URL.
 *   --site-url <url>             base URL for preview/live links (else PIPELINE_SITE_URL; one is required).
 *   --dry-run                    Sanity dryRun (nothing saved, no locks or state); HubSpot/Slack are forced to print.
 *   --status <website_status>    fixture: the driver's website_status (what an agent would set).
 *   --changed-at <iso>           fixture: when that status was set (part of the idempotency key).
 *   --set <id>.<property>=<v>    fixture: change one HubSpot property (repeatable), e.g. 910000011.hs_price=1995000.
 *   --simulate-crash-after <step>  stop like a crashed process after a step (no Sync Error, lock left).
 *   --lock-stale-after <seconds> lifetime of the locks this run takes (default maxDuration + 60 s); after it,
 *                                another run may take a crashed run's lock over.
 *   --max-duration <seconds>     default 800 (no new bundle after 60%).
 *   --report <file.json>         write the run report (outside the repo).
 *
 * Env: .env.local (HUBSPOT_API_KEY, NEXT_PUBLIC_SANITY_PROJECT_ID, SANITY_API_WRITE_TOKEN) and
 * .env.development.local (VERCEL_OIDC_TOKEN from `vercel env pull`, or AI_GATEWAY_API_KEY) for AI calls.
 */

import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { config } from 'dotenv'
import { isWebsiteStatus, type WebsiteStatus } from '../../lib/hubspot/listing-properties'
import { createHubSpotWriter, parseRecordAllowlist, type HubSpotWriteMode } from '../../lib/listing-sync/hubspot-writer'
import { createSlackSink, type SlackMode } from '../../lib/listing-sync/notify'
import { parseSiteUrl } from '../../lib/listing-sync/payloads'
import { runListingSync, SimulatedCrashError, type RunReport, type RunTarget } from '../../lib/listing-sync/run'
import { createLiveHubSpotSource, type HubSpotSource } from '../../lib/listing-sync/source'
import { isStepName, type StepName } from '../../lib/listing-sync/transitions'
import { loadFixture } from './fixture'
import { createFixtureSource, parsePropertySet, type PropertySet } from './sync-fixture-source'

config({ path: '.env.local', quiet: true })
config({ path: '.env.development.local', quiet: true })

type Source = { kind: 'record'; recordId: string; objectType: string } | { kind: 'scan' } | { kind: 'fixture'; fixture: string; files: string }

type Args = {
  source: Source
  dataset: string
  hubspot: HubSpotWriteMode
  allowRecords: string | null
  slack: SlackMode
  siteUrl: string
  dryRun: boolean
  status: WebsiteStatus | null
  changedAt: string | null
  sets: PropertySet[]
  simulateCrashAfter: StepName | null
  lockStaleAfterMs: number | null
  maxDurationMs: number
  report: string | null
}

const SWITCHES = new Set(['--dry-run', '--scan'])
const VALUE_FLAGS = new Set([
  '--record', '--object', '--fixture', '--files', '--dataset', '--hubspot', '--allow-records', '--slack', '--site-url',
  '--status', '--changed-at', '--set', '--simulate-crash-after', '--lock-stale-after', '--max-duration', '--report',
])

function outsideRepo(file: string, flag: string): string {
  const resolved = path.resolve(file)
  const relative = path.relative(process.cwd(), resolved)
  if (!relative.startsWith('..') && !path.isAbsolute(relative)) throw new Error(`${flag} ${resolved} must be outside the repo`)
  return resolved
}

function positiveNumber(raw: string, flag: string): number {
  const value = Number(raw)
  if (!Number.isFinite(value) || value < 0) throw new Error(`${flag} must be a number of seconds`)
  return value
}

function parseArgs(argv: string[]): Args {
  const values = new Map<string, string>()
  const sets: PropertySet[] = []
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
    if (flag === '--set') sets.push(parsePropertySet(value))
    else values.set(flag, value)
    i++
  }

  const dataset = values.get('--dataset')
  if (!dataset) throw new Error('--dataset is required (use staging)')
  if (dataset === 'production') throw new Error('The sync CLI refuses the production dataset')

  const chosen = [values.has('--record'), switches.has('--scan'), values.has('--fixture')].filter(Boolean).length
  if (chosen !== 1) throw new Error('Pass exactly one of --record <id>, --scan or --fixture <path>')
  let source: Source
  const record = values.get('--record')
  const fixture = values.get('--fixture')
  if (record !== undefined) {
    const objectType = values.get('--object')
    if (!objectType) throw new Error('--record needs --object <0-970|0-420>')
    source = { kind: 'record', recordId: record, objectType }
  } else if (fixture !== undefined) {
    const files = values.get('--files')
    if (!files) throw new Error('--fixture needs --files <dir with the downloaded fixture files>')
    source = { kind: 'fixture', fixture, files: outsideRepo(files, '--files') }
  } else {
    source = { kind: 'scan' }
  }
  const fixtureOnly = ['--status', '--changed-at']
  if (source.kind !== 'fixture') {
    for (const flag of fixtureOnly) if (values.has(flag)) throw new Error(`${flag} only applies with --fixture`)
    if (sets.length > 0) throw new Error('--set only applies with --fixture')
  }

  const hubspot = values.get('--hubspot')
  if (hubspot !== 'print' && hubspot !== 'write') throw new Error('--hubspot print|write is required')
  const slack = values.get('--slack')
  if (slack !== 'print' && slack !== 'send') throw new Error('--slack print|send is required')
  const allowRecords = values.get('--allow-records') ?? null
  const dryRun = switches.has('--dry-run')
  if (hubspot === 'write') {
    if (source.kind === 'fixture') throw new Error('--hubspot write is refused with --fixture (fixture ids are not HubSpot records)')
    if (dryRun) throw new Error('--hubspot write is refused with --dry-run')
    if (!allowRecords) throw new Error('--hubspot write needs --allow-records <approved record ids>')
    if (allowRecords.trim() === 'all') throw new Error('--allow-records all is refused from the CLI: list the approved record ids')
  } else if (allowRecords) {
    throw new Error('--allow-records only applies with --hubspot write')
  }

  const status = values.get('--status') ?? null
  if (status !== null && !isWebsiteStatus(status)) throw new Error(`--status "${status}" is not a website_status option`)
  const crash = values.get('--simulate-crash-after') ?? null
  if (crash !== null && !isStepName(crash)) throw new Error(`--simulate-crash-after "${crash}" is not a step name`)
  const lockStale = values.get('--lock-stale-after')
  const maxDuration = values.get('--max-duration')
  const report = values.get('--report')
  return {
    source,
    dataset,
    hubspot,
    allowRecords,
    slack,
    siteUrl: parseSiteUrl(values.get('--site-url') ?? process.env.PIPELINE_SITE_URL),
    dryRun,
    status,
    changedAt: values.get('--changed-at') ?? null,
    sets,
    simulateCrashAfter: crash,
    lockStaleAfterMs: lockStale === undefined ? null : positiveNumber(lockStale, '--lock-stale-after') * 1000,
    maxDurationMs: (maxDuration === undefined ? 800 : positiveNumber(maxDuration, '--max-duration')) * 1000,
    report: report ? outsideRepo(report, '--report') : null,
  }
}

function printReport(report: RunReport): void {
  console.log(`\n=== run ${report.runId} · ${report.ok ? 'OK' : 'FAILED'} · dataset ${report.dataset}${report.dryRun ? ' · DRY RUN' : ''}`)
  for (const bundle of report.bundles) {
    console.log(`${bundle.outcome.padEnd(16)} ${bundle.driver.padEnd(22)} ${bundle.transition ?? '-'}  ${bundle.name ?? ''}`)
    if (bundle.detail) console.log(`${' '.repeat(17)}${bundle.detail}`)
    if (bundle.stepsRun.length > 0) console.log(`${' '.repeat(17)}ran: ${bundle.stepsRun.join(', ')}`)
    if (bundle.stepsSkipped.length > 0) console.log(`${' '.repeat(17)}already done: ${bundle.stepsSkipped.join(', ')}`)
  }
  for (const line of report.ignored) console.log(`ignored: ${line}`)
  if (report.stoppedEarly) console.log('stopped early: time budget')
  console.log(`watermark: ${report.watermark.previous ?? '-'} → ${report.watermark.next ?? '(unchanged)'}`)
  console.log(`HubSpot requests: ${report.hubspotRequests} · Slack messages: ${report.slackMessages}`)
  for (const error of report.errors) console.log(`ERROR: ${error}`)
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  const log = (line: string) => console.log(line)
  let source: HubSpotSource
  let target: RunTarget
  if (args.source.kind === 'fixture') {
    const fixture = await loadFixture(args.source.fixture, args.source.files)
    source = createFixtureSource(fixture, { status: args.status, changedAt: args.changedAt, sets: args.sets })
    // Record mode: a fixture run never moves the dataset's incremental scan watermark.
    const bundle = fixture.input.bundle
    target =
      bundle.kind === 'development'
        ? { kind: 'record', objectType: bundle.development.objectTypeId, recordId: bundle.development.id }
        : { kind: 'record', objectType: bundle.listing.objectTypeId, recordId: bundle.listing.id }
  } else {
    source = createLiveHubSpotSource()
    target = args.source.kind === 'record' ? { kind: 'record', recordId: args.source.recordId, objectType: args.source.objectType } : { kind: 'scan' }
  }
  const hubspotMode: HubSpotWriteMode = args.dryRun ? 'print' : args.hubspot
  const report = await runListingSync(
    {
      target,
      dataset: args.dataset,
      dryRun: args.dryRun,
      siteUrl: args.siteUrl,
      maxDurationMs: args.maxDurationMs,
      ...(args.lockStaleAfterMs !== null ? { lockStaleAfterMs: args.lockStaleAfterMs } : {}),
      ...(args.simulateCrashAfter !== null ? { simulateCrashAfter: args.simulateCrashAfter } : {}),
    },
    {
      source,
      writer: createHubSpotWriter({ mode: hubspotMode, allow: hubspotMode === 'write' && args.allowRecords ? parseRecordAllowlist(args.allowRecords) : null, log }),
      slack: createSlackSink(args.dryRun ? 'print' : args.slack, log),
      revalidator: null,
      log,
    }
  )
  printReport(report)
  if (args.report) {
    await writeFile(args.report, JSON.stringify(report, null, 2))
    console.log(`report: ${args.report}`)
  }
  process.exit(report.ok ? 0 : 1)
}

main().catch((error: unknown) => {
  if (error instanceof SimulatedCrashError) {
    console.error(`\nSIMULATED CRASH: ${error.message}. The lock and the finished steps stay in Sanity; rerun to finish the tail.`)
    process.exit(3)
  }
  console.error('\nFAILED:', error instanceof Error ? (error.stack ?? error.message) : error)
  process.exit(1)
})
