/**
 * Moves Sanity "clientPage" documents to private dotted IDs.
 *
 * The production dataset is public: documents with a root-path _id (e.g. a random uuid) are
 * returned to anonymous API queries. Documents whose _id contains a dot (`clientPage.<id>`) are
 * only returned to authenticated requests. Client pages hold internal data, so they must use
 * dotted IDs. Slugs and content are unchanged, so /client/<slug> keeps working (the site reads
 * with SANITY_API_READ_TOKEN).
 *
 * For each legacy doc `<id>` / `drafts.<id>` this creates `clientPage.<id>` /
 * `drafts.clientPage.<id>` with identical content, verifies every copy, then deletes the
 * originals in one transaction. Aborts if any document references a legacy ID.
 * Re-running is safe: already-migrated docs are skipped, and existing copies are verified.
 *
 * Usage:
 *   npx tsx scripts/migrate-client-pages-to-private-ids.ts                     # dry run
 *   npx tsx scripts/migrate-client-pages-to-private-ids.ts --apply --backup <file.json>
 *
 * Required env vars (.env.local): NEXT_PUBLIC_SANITY_PROJECT_ID, NEXT_PUBLIC_SANITY_DATASET,
 * SANITY_API_WRITE_TOKEN
 */

import { chmodSync, existsSync, writeFileSync } from 'fs'
import { createClient, type SanityDocument } from '@sanity/client'
import { config } from 'dotenv'

config({ path: '.env.local' })

const PRIVATE_PREFIX = 'clientPage.'
const DRAFT_PREFIX = 'drafts.'
/** System fields that Sanity sets itself and that may differ between original and copy. */
const SYSTEM_FIELDS = new Set(['_id', '_rev', '_updatedAt', '_createdAt'])

type Plan = { from: SanityDocument; toId: string }

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required`)
  return value
}

function parseArgs(argv: string[]): { apply: boolean; backupPath: string | null } {
  const apply = argv.includes('--apply')
  const backupIndex = argv.indexOf('--backup')
  const backupPath = backupIndex === -1 ? null : argv[backupIndex + 1] ?? null
  if (backupIndex !== -1 && !backupPath) throw new Error('--backup needs a file path')
  if (apply && !backupPath) throw new Error('--apply requires --backup <file.json>')
  return { apply, backupPath }
}

function isPrivateId(id: string): boolean {
  const baseId = id.startsWith(DRAFT_PREFIX) ? id.slice(DRAFT_PREFIX.length) : id
  return baseId.startsWith(PRIVATE_PREFIX)
}

function privateIdFor(id: string): string {
  if (id.startsWith('versions.')) {
    throw new Error(`Release version ${id} found; publish or discard it in Studio, then re-run`)
  }
  const isDraft = id.startsWith(DRAFT_PREFIX)
  const baseId = isDraft ? id.slice(DRAFT_PREFIX.length) : id
  if (baseId.includes('.')) throw new Error(`Unexpected dotted legacy ID ${id}`)
  return isDraft ? `${DRAFT_PREFIX}${PRIVATE_PREFIX}${baseId}` : `${PRIVATE_PREFIX}${baseId}`
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function contentOf(doc: SanityDocument): Record<string, unknown> {
  return Object.fromEntries(Object.entries(doc).filter(([key]) => !SYSTEM_FIELDS.has(key)))
}

async function main() {
  const { apply, backupPath } = parseArgs(process.argv.slice(2))
  const client = createClient({
    projectId: requireEnv('NEXT_PUBLIC_SANITY_PROJECT_ID'),
    dataset: requireEnv('NEXT_PUBLIC_SANITY_DATASET'),
    apiVersion: '2026-02-01',
    useCdn: false,
    token: requireEnv('SANITY_API_WRITE_TOKEN'),
    perspective: 'raw',
  })

  const all = await client.fetch<SanityDocument[]>(`*[_type == "clientPage"]`)
  const legacy = all.filter((doc) => !isPrivateId(doc._id))
  console.log(`clientPage docs: ${all.length} total, ${all.length - legacy.length} already private, ${legacy.length} to migrate`)
  if (legacy.length === 0) {
    console.log('Nothing to do.')
    return
  }

  const plans: Plan[] = legacy.map((from) => ({ from, toId: privateIdFor(from._id) }))
  for (const { from, toId } of plans) {
    const slug = (from.slug as { current?: string } | undefined)?.current ?? '(no slug)'
    console.log(`  ${from._id} -> ${toId}  slug=${slug}`)
  }

  const legacyIds = plans.map((p) => p.from._id)
  const referencing = await client.fetch<Array<{ _id: string; _type: string }>>(
    `*[references($ids)]{_id, _type}`,
    { ids: legacyIds }
  )
  if (referencing.length > 0) {
    throw new Error(
      `Aborting: ${referencing.length} document(s) reference legacy client page IDs: ` +
        referencing.map((r) => `${r._type}:${r._id}`).join(', ')
    )
  }
  console.log('No documents reference the legacy IDs.')

  if (!apply) {
    console.log('\nDry run only. Re-run with --apply --backup <file.json> to migrate.')
    return
  }

  if (!backupPath) throw new Error('unreachable: --apply without --backup')
  if (existsSync(backupPath)) throw new Error(`Backup file ${backupPath} already exists; choose a new path`)
  writeFileSync(backupPath, JSON.stringify(legacy, null, 2), { mode: 0o600 })
  chmodSync(backupPath, 0o600)
  console.log(`Backed up ${legacy.length} doc(s) to ${backupPath} (mode 600)`)

  // 1. Create the private copies (skip ones a previous run already created).
  const existing = await client.fetch<SanityDocument[]>(`*[_id in $ids]`, { ids: plans.map((p) => p.toId) })
  const existingIds = new Set(existing.map((doc) => doc._id))
  const createTx = client.transaction()
  let creates = 0
  for (const { from, toId } of plans) {
    if (existingIds.has(toId)) continue
    createTx.create({ ...contentOf(from), _id: toId, _type: from._type })
    creates++
  }
  if (creates > 0) {
    await createTx.commit({ visibility: 'sync' })
  }
  console.log(`Created ${creates} private cop${creates === 1 ? 'y' : 'ies'} (${plans.length - creates} already existed)`)

  // 2. Verify every copy matches its original exactly.
  const copies = await client.fetch<SanityDocument[]>(`*[_id in $ids]`, { ids: plans.map((p) => p.toId) })
  const copiesById = new Map(copies.map((doc) => [doc._id, doc]))
  for (const { from, toId } of plans) {
    const copy = copiesById.get(toId)
    if (!copy) throw new Error(`Copy ${toId} not found after create; originals left untouched`)
    if (stableStringify(contentOf(copy)) !== stableStringify(contentOf(from))) {
      throw new Error(`Copy ${toId} differs from ${from._id}; originals left untouched`)
    }
  }
  console.log(`Verified ${plans.length} cop${plans.length === 1 ? 'y' : 'ies'} match the originals`)

  // 3. Delete the originals in one transaction.
  const deleteTx = client.transaction()
  for (const id of legacyIds) deleteTx.delete(id)
  await deleteTx.commit({ visibility: 'sync' })
  console.log(`Deleted ${legacyIds.length} original(s). Done.`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
