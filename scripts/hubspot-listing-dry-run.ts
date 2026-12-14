/**
 * Read-only dry run of the HubSpot side of the listings pipeline (Phase 2).
 *
 * Resolves a Listing or Development into its bundle (parent Development + child units, or a
 * standalone listing), shows which website properties are defined / empty / missing, and prints
 * the file manifest (File properties floor_plan/brochure first, then Note attachments) with each file's
 * classification and source. Never writes to HubSpot or Sanity.
 *
 * Usage (run from the repo root):
 *   npx tsx scripts/hubspot-listing-dry-run.ts --object 0-420 --id 566805651052
 *   npx tsx scripts/hubspot-listing-dry-run.ts --object 0-970 --id <developmentId>
 *   npx tsx scripts/hubspot-listing-dry-run.ts --object 0-420 --id <id> --download --out /tmp/hubspot-files
 *   npx tsx scripts/hubspot-listing-dry-run.ts --object 0-420 --status generate_ai_draft
 *   npx tsx scripts/hubspot-listing-dry-run.ts --object 0-970 --list
 *
 * --download fetches classified attachments through signed URLs into --out (required, must be
 * outside the repo, files are never overwritten). Add --include-unclassified to also download files
 * the classifier could not place; those are often legal documents, so handle them with care.
 *
 * Required env (.env.local): HUBSPOT_API_KEY
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import path from 'path'
import { config } from 'dotenv'
import {
  collectBundleAttachments,
  downloadAttachment,
  listingsWithoutFloorplan,
  type AttachmentManifestEntry,
} from '../lib/hubspot/attachments'
import {
  computeDevelopmentUnitCounts,
  listingPublishEligibility,
  resolveBundle,
  type ListingBundle,
} from '../lib/hubspot/bundle'
import {
  BUILDING_PROPERTIES,
  BUILT_IN_PROPERTIES_REUSED,
  isWebsiteStatus,
  SHARED_SYNC_PROPERTIES,
  UNIT_PROPERTIES,
  WEBSITE_STATUS_OPTIONS,
  type WebsiteStatus,
} from '../lib/hubspot/listing-properties'
import { resolvePipelineObject, type PipelineObject } from '../lib/hubspot/object-types'
import {
  listDevelopments,
  listListings,
  searchDevelopmentsByWebsiteStatus,
  searchListingsByWebsiteStatus,
  type ListingRecord,
  type PipelineRecord,
} from '../lib/hubspot/records'

config({ path: '.env.local' })

type Args = {
  object: PipelineObject
  id: string | null
  status: WebsiteStatus | null
  list: boolean
  download: boolean
  includeUnclassified: boolean
  out: string | null
}

const SWITCHES = new Set(['--list', '--download', '--include-unclassified'])
const KNOWN_FLAGS = new Set(['--object', '--id', '--status', '--out', ...SWITCHES])

function parseArgs(argv: string[]): Args {
  const values = new Map<string, string>()
  const switches = new Set<string>()
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (!KNOWN_FLAGS.has(flag)) throw new Error(`Unknown argument "${flag}". See the usage block at the top of this file.`)
    if (SWITCHES.has(flag)) {
      switches.add(flag)
      continue
    }
    const value = argv[i + 1]
    if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value`)
    values.set(flag, value)
    i++
  }

  const objectArg = values.get('--object')
  if (!objectArg) throw new Error('--object is required (0-420 for a listing, 0-970 for a development)')
  const id = values.get('--id') ?? null
  const statusArg = values.get('--status') ?? null
  const list = switches.has('--list')
  if ([id !== null, statusArg !== null, list].filter(Boolean).length !== 1) {
    throw new Error('Pass exactly one of --id <recordId>, --status <value> or --list')
  }
  if (statusArg !== null && !isWebsiteStatus(statusArg)) {
    throw new Error(`--status must be one of: ${WEBSITE_STATUS_OPTIONS.map((option) => option.value).join(', ')}`)
  }

  const download = switches.has('--download')
  const out = values.get('--out') ?? null
  if (download && !out) throw new Error('--download requires --out <dir> (outside the repo)')
  if (!download && out) throw new Error('--out only applies with --download')
  if (download && !id) throw new Error('--download works with --id, not --status')
  if (switches.has('--include-unclassified') && !download) throw new Error('--include-unclassified only applies with --download')

  return {
    object: resolvePipelineObject(objectArg),
    id,
    status: statusArg !== null && isWebsiteStatus(statusArg) ? statusArg : null,
    list,
    download,
    includeUnclassified: switches.has('--include-unclassified'),
    out,
  }
}

function assertRunFromRepoRoot(): string {
  const root = process.cwd()
  const packagePath = path.join(root, 'package.json')
  if (!existsSync(packagePath)) throw new Error('Run this script from the repo root (no package.json in cwd)')
  const pkg: unknown = JSON.parse(readFileSync(packagePath, 'utf8'))
  if (typeof pkg !== 'object' || pkg === null || !('name' in pkg) || pkg.name !== 'portergoldberg') {
    throw new Error('Run this script from the portergoldberg repo root')
  }
  return root
}

function resolveOutDir(out: string, repoRoot: string): string {
  const dir = path.resolve(out)
  const relative = path.relative(repoRoot, dir)
  if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
    throw new Error(`--out ${dir} is inside the repo; choose a directory outside ${repoRoot}`)
  }
  return dir
}

// ---------------------------------------------------------------------------------------------
// Printing
// ---------------------------------------------------------------------------------------------

type DisplayValue = string | number | boolean | string[] | null

function fmt(value: DisplayValue): string {
  if (value === null) return '(empty)'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (Array.isArray(value)) return `file(s) ${value.join(';')}`
  return typeof value === 'number' ? String(value) : JSON.stringify(value.length > 80 ? `${value.slice(0, 77)}...` : value)
}

function recordLine(record: PipelineRecord): string {
  const label = record.kind === 'listing' ? 'Listing' : 'Development'
  return `${label} ${record.id} ${fmt(record.native.hs_name)}  ${record.appUrl}`
}

function printProperties(record: PipelineRecord, indent: string): void {
  const native = Object.entries(record.native)
    .filter(([, value]) => value !== null)
    .map(([name, value]) => `${name}=${fmt(value)}`)
  console.log(`${indent}native (non-empty): ${native.length > 0 ? native.join(', ') : '(none)'}`)

  const section3: Record<string, DisplayValue> =
    record.kind === 'listing' ? { ...record.sync, ...record.unit } : { ...record.sync, ...record.building }
  const expected = Object.keys(
    record.kind === 'listing'
      ? { ...SHARED_SYNC_PROPERTIES, ...UNIT_PROPERTIES }
      : { ...SHARED_SYNC_PROPERTIES, ...BUILDING_PROPERTIES }
  )
  const missing = expected.filter((name) => record.missingDefinitions.includes(name))
  const withValue = expected.filter((name) => !missing.includes(name) && section3[name] !== null)
  const empty = expected.filter((name) => !missing.includes(name) && section3[name] === null)
  console.log(
    `${indent}custom with value (${withValue.length}): ${withValue.map((name) => `${name}=${fmt(section3[name])}`).join(', ') || '-'}`
  )
  console.log(`${indent}custom defined but empty (${empty.length}): ${empty.join(', ') || '-'}`)
  console.log(`${indent}custom MISSING definition in HubSpot (${missing.length}): ${missing.join(', ') || '-'}`)
  const nativeValues = new Map<string, DisplayValue>(Object.entries(record.native))
  const reused = BUILT_IN_PROPERTIES_REUSED.filter((entry) => entry.object === record.kind).map(
    (entry) => `${entry.usedFor}<-${entry.builtInName}=${fmt(nativeValues.get(entry.builtInName) ?? null)}`
  )
  console.log(`${indent}built-ins reused: ${reused.join(', ')}`)
  const nativeMissing = record.missingDefinitions.filter((name) => !expected.includes(name))
  if (nativeMissing.length > 0) console.log(`${indent}native MISSING definition: ${nativeMissing.join(', ')}`)
}

function eligibilityText(listing: ListingRecord): string {
  const result = listingPublishEligibility(listing)
  return result.eligible ? 'eligible' : `excluded (${result.reason})`
}

function printBundle(bundle: ListingBundle): void {
  if (bundle.kind === 'standalone') {
    console.log('Bundle: standalone listing (no parent Development association)')
    console.log(`└─ ${recordLine(bundle.listing)}`)
    printProperties(bundle.listing, '     ')
    console.log(`     publish: ${eligibilityText(bundle.listing)}`)
    if (bundle.linkedListingIds.length > 0) {
      console.log(
        `     linked Listings (Listing↔Listing type 949, not used to build the bundle): ${bundle.linkedListingIds.join(', ')}`
      )
    }
    return
  }
  const counts = computeDevelopmentUnitCounts(bundle)
  console.log(`Bundle: Development with ${bundle.units.length} unit(s)`)
  console.log(`└─ ${recordLine(bundle.development)}`)
  printProperties(bundle.development, '     ')
  const noStatus = counts.unitsWithoutListingStatus
  console.log(
    `     computed: total_units=${counts.totalUnits}, units_available=${counts.unitsAvailable}` +
      (noStatus.length > 0 ? `, units without listing_status: ${noStatus.join(', ')}` : '')
  )
  bundle.units.forEach((unit, index) => {
    const branch = index === bundle.units.length - 1 ? '└─' : '├─'
    const requested = unit.id === bundle.requested.id ? '  <- requested' : ''
    console.log(`   ${branch} unit ${fmt(unit.unit.unit_number)} ${recordLine(unit)}${requested}`)
    printProperties(unit, '        ')
    console.log(`        publish: ${eligibilityText(unit)}`)
  })
}

function printManifest(entries: AttachmentManifestEntry[]): void {
  console.log(`\nAttachment manifest: ${entries.length} unique file(s)`)
  if (entries.length === 0) {
    console.log('  (no File property values or Note attachments on any record in the bundle)')
    return
  }
  for (const entry of entries) {
    const { file, classification } = entry
    const signal = classification.assetClass === 'unclassified' ? '' : ` via ${classification.signal}`
    console.log(
      `  - ${entry.fileId}  ${classification.assetClass.toUpperCase()}${signal}  website: ${classification.websiteUse}  ` +
        `${JSON.stringify(file.name)}.${file.extension ?? '?'}  ${file.size} B  ${entry.mimeType ?? 'unknown mime'}  ` +
        `[${file.hubspotType}, ${file.access}]`
    )
    console.log(`      reason: ${classification.reason}`)
    for (const source of entry.sources) {
      const record = `${source.recordKind} ${source.recordId} ${fmt(source.recordName)}`
      console.log(
        source.source === 'property'
          ? `      source: ${record} / property ${source.property}`
          : `      source: ${record} / note ${source.noteId} (${source.noteAttachmentCount} file(s) on note)`
      )
    }
  }
  const counts = new Map<string, number>()
  for (const entry of entries) counts.set(entry.classification.assetClass, (counts.get(entry.classification.assetClass) ?? 0) + 1)
  console.log(`  totals: ${[...counts].map(([assetClass, count]) => `${assetClass}=${count}`).join(', ')}`)
}

function printFloorplanCoverage(bundle: ListingBundle, entries: AttachmentManifestEntry[]): void {
  if (bundle.kind === 'development' && bundle.units.length === 0) {
    console.log('Floor plans: the Development has no associated unit Listings yet')
    return
  }
  const missing = listingsWithoutFloorplan(bundle, entries)
  console.log(
    missing.length === 0
      ? 'Floor plans: every listing in the bundle has one'
      : `Floor plans MISSING for listing(s): ${missing.join(', ')}`
  )
}

function safeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80)
}

async function downloadAll(entries: AttachmentManifestEntry[], outDir: string, includeUnclassified: boolean): Promise<void> {
  const selected = entries.filter((entry) => includeUnclassified || entry.classification.assetClass !== 'unclassified')
  const skipped = entries.length - selected.length
  console.log(`\nDownloading ${selected.length} file(s) to ${outDir}${skipped > 0 ? ` (${skipped} unclassified skipped)` : ''}`)
  mkdirSync(outDir, { recursive: true })
  for (const entry of selected) {
    const downloaded = await downloadAttachment(entry.file)
    const fileName = `${entry.fileId}-${safeFileName(entry.file.name)}${entry.file.extension ? `.${entry.file.extension}` : ''}`
    const target = path.join(outDir, fileName)
    writeFileSync(target, downloaded.bytes, { flag: 'wx' })
    console.log(`  ✓ ${target}  ${downloaded.bytes.byteLength} B  ${downloaded.contentType}`)
  }
  const manifestPath = path.join(outDir, `manifest-${Date.now()}.json`)
  writeFileSync(manifestPath, `${JSON.stringify(entries, null, 2)}\n`, { flag: 'wx' })
  console.log(`  manifest: ${manifestPath}`)
}

async function runStatus(object: PipelineObject, status: WebsiteStatus): Promise<void> {
  const records: PipelineRecord[] =
    object.kind === 'listing' ? await searchListingsByWebsiteStatus(status) : await searchDevelopmentsByWebsiteStatus(status)
  console.log(`${records.length} ${object.label} record(s) with website_status=${status}`)
  for (const record of records) console.log(`  - ${recordLine(record)}`)
}

async function runList(object: PipelineObject): Promise<void> {
  const records: PipelineRecord[] = object.kind === 'listing' ? await listListings() : await listDevelopments()
  console.log(`${records.length} ${object.label} record(s)`)
  for (const record of records) {
    const status = record.missingDefinitions.includes('website_status') ? 'website_status not defined' : `website_status=${fmt(record.sync.website_status)}`
    console.log(`  - ${recordLine(record)}  (${status})`)
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  const repoRoot = assertRunFromRepoRoot()
  const outDir = args.out ? resolveOutDir(args.out, repoRoot) : null

  console.log(`HubSpot listing dry run (read-only) ${new Date().toISOString()}`)
  if (args.status) {
    await runStatus(args.object, args.status)
    return
  }
  if (args.list) {
    await runList(args.object)
    return
  }
  if (!args.id) throw new Error('--id is required')
  console.log(`Target: ${args.object.label} ${args.object.objectTypeId} / ${args.id}\n`)

  const bundle = await resolveBundle({ objectType: args.object.objectTypeId, recordId: args.id })
  printBundle(bundle)
  const entries = await collectBundleAttachments(bundle)
  printManifest(entries)
  printFloorplanCoverage(bundle, entries)
  if (outDir) await downloadAll(entries, outDir, args.includeUnclassified)
  console.log('\nDone. No HubSpot or Sanity data was changed.')
}

main().catch((error: unknown) => {
  console.error(`\n✗ ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
