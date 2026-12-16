/**
 * Website Copy history: prints the private `pipelineCopy.<driverDocId>` backup for one driver (what the pipeline last
 * saw or wrote per document and field, and the last values). Read-only by default.
 *
 *   npx tsx scripts/pipeline/copy-history.ts --record <id> --object <0-970|0-420> --dataset staging
 *   npx tsx scripts/pipeline/copy-history.ts --record <id> --object 0-970 --dataset staging \
 *     --restore <documentId>:<field> --version <n>              # prints the HubSpot write only
 *   ... --restore <documentId>:<field> --version <n> --apply --allow-records <hubspot id>
 *
 * Options:
 *   --record, --object      the driver: a Project (0-970) or a standalone Listing (0-420).
 *   --dataset <name>        required. Anything but "staging" also needs --allow-production (reading only; this
 *                           script never writes to Sanity).
 *   --restore <key>         a history key as printed (e.g. development-hs-123:headline).
 *   --version <n>           which value of that key's history (1 = the oldest kept), as printed.
 *   --apply                 actually write the value into the HubSpot Website Copy property (the next sync mirrors
 *                           it into Sanity). Needs --allow-records with the target record id (user approval).
 *
 * Env: .env.local (HUBSPOT_API_KEY for --apply, NEXT_PUBLIC_SANITY_PROJECT_ID, SANITY_API_WRITE_TOKEN).
 */

import { config } from 'dotenv'
import { copyFieldDef, parseCopyField, type CopyFieldKey, type CopyRecordKind } from '../../lib/ai/copy-fields'
import { createPipelineClient } from '../../lib/ai/sanity-client'
import { DEVELOPMENT_OBJECT, LISTING_OBJECT } from '../../lib/hubspot/object-types'
import { createHubSpotWriter, parseRecordAllowlist } from '../../lib/listing-sync/hubspot-writer'
import { driverDocId } from '../../lib/listing-sync/source'
import { copyLedgerId, readCopyLedger } from '../../lib/listing-sync/state'

config({ path: '.env.local', quiet: true })

const SWITCHES = new Set(['--apply', '--allow-production'])
const VALUE_FLAGS = new Set(['--record', '--object', '--dataset', '--restore', '--version', '--allow-records'])
const FIELD_KEYS: readonly CopyFieldKey[] = ['headline', 'buildingDescription', 'finishes', 'description', 'seoTitle', 'seoDescription']

type Restore = { key: string; version: number; apply: boolean; allowRecords: string | null }
type Args = { objectTypeId: '0-970' | '0-420'; recordId: string; dataset: string; restore: Restore | null }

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
  const recordId = values.get('--record')
  if (!recordId || !/^\d+$/.test(recordId)) throw new Error('--record <numeric HubSpot id> is required')
  const objectTypeId = values.get('--object')
  if (objectTypeId !== DEVELOPMENT_OBJECT.objectTypeId && objectTypeId !== LISTING_OBJECT.objectTypeId) throw new Error('--object must be 0-970 or 0-420')
  const dataset = values.get('--dataset')
  if (!dataset) throw new Error('--dataset is required (use staging)')
  if (dataset !== 'staging' && !switches.has('--allow-production')) throw new Error(`Reading dataset "${dataset}" needs --allow-production`)

  const key = values.get('--restore')
  const apply = switches.has('--apply')
  const allowRecords = values.get('--allow-records') ?? null
  if (key === undefined) {
    if (values.has('--version') || apply || allowRecords !== null) throw new Error('--version, --apply and --allow-records only apply with --restore')
    return { objectTypeId, recordId, dataset, restore: null }
  }
  const version = Number(values.get('--version'))
  if (!Number.isInteger(version) || version < 1) throw new Error('--restore needs --version <n> (1 or more, as printed)')
  if (apply && allowRecords === null) throw new Error('--apply needs --allow-records <the approved HubSpot record id>')
  if (!apply && allowRecords !== null) throw new Error('--allow-records only applies with --apply')
  return { objectTypeId, recordId, dataset, restore: { key, version, apply, allowRecords } }
}

/** `development-hs-123:headline` → the HubSpot record and field it belongs to. */
function restoreTarget(key: string): { record: CopyRecordKind; objectTypeId: '0-970' | '0-420'; hubspotId: string; field: CopyFieldKey } {
  const match = /^(development|listing)-hs-(\d+):([A-Za-z]+)$/.exec(key)
  if (!match) throw new Error(`--restore "${key}" is not a key of the form <development|listing>-hs-<id>:<field>`)
  const field = FIELD_KEYS.find((candidate) => candidate === match[3])
  if (!field) throw new Error(`--restore "${key}": "${match[3]}" is not a Website Copy field`)
  const record: CopyRecordKind = match[1] === 'development' ? 'development' : 'listing'
  return { record, objectTypeId: record === 'development' ? DEVELOPMENT_OBJECT.objectTypeId : LISTING_OBJECT.objectTypeId, hubspotId: match[2], field }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  const client = createPipelineClient(args.dataset)
  const docId = driverDocId({ objectTypeId: args.objectTypeId, id: args.recordId })
  const ledger = await readCopyLedger(client, docId)
  const keys = [...new Set([...Object.keys(ledger.entries), ...Object.keys(ledger.history)])].sort()
  console.log(`${copyLedgerId(docId)} (dataset ${args.dataset}): ${keys.length} field(s)`)
  for (const key of keys) {
    const entry = ledger.entries[key]
    console.log(`\n${key}  ${entry ? `last ${entry.source} at ${entry.at} (hash ${entry.hash})` : '(no entry)'}`)
    for (const [index, item] of (ledger.history[key] ?? []).entries()) {
      console.log(`  [${index + 1}] ${item.at} ${item.source} (run ${item.runId})`)
      for (const line of item.value.split('\n')) console.log(`      ${line}`)
    }
  }
  if (args.restore === null) return

  const restore = args.restore
  const history = ledger.history[restore.key]
  if (!history) throw new Error(`No history for "${restore.key}" in ${copyLedgerId(docId)}`)
  const item = history[restore.version - 1]
  if (!item) throw new Error(`"${restore.key}" has ${history.length} value(s); --version ${restore.version} does not exist`)
  const target = restoreTarget(restore.key)
  const def = copyFieldDef(target.record, target.field)
  const parsed = parseCopyField(def, item.value)
  if (parsed === null || !parsed.ok) throw new Error(`The stored value no longer passes the ${def.label} checks: ${parsed === null ? 'empty' : parsed.problems.join('; ')}`)

  const writer = createHubSpotWriter({
    mode: restore.apply ? 'write' : 'print',
    allow: restore.apply && restore.allowRecords !== null ? parseRecordAllowlist(restore.allowRecords) : null,
    log: (line) => console.log(line),
  })
  console.log(`\nRestore ${def.label} on ${target.objectTypeId}/${target.hubspotId} to [${restore.version}] (${item.at}, ${item.source}):`)
  await writer.update([{ objectTypeId: target.objectTypeId, id: target.hubspotId, properties: { [def.property]: item.value } }], 'Website Copy restore')
  console.log(restore.apply ? 'Written to HubSpot. The next sync mirrors it into Sanity.' : 'Printed only. Add --apply --allow-records <id> to write it (needs approval).')
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
