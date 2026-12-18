/**
 * One-off: moves the old per-property JSON configs (tools/properties/<slug>.json, removed from the repo) into
 * Sanity import settings docs (`propertyImport.<slug>`). Pass the JSON files; dry run by default.
 *
 *   npx tsx tools/migrate-property-settings.ts --dataset staging [--apply] <config.json>...
 */
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { config as loadEnv } from 'dotenv'
import { z } from 'zod'
import { parseDataset, sanityClient } from '@/lib/brochure/sanity'
import { importSettingsSchema, settingsDoc, settingsId } from '@/lib/brochure/settings'

const legacySchema = z
  .object({
    slug: z.string(),
    unitStatus: z.string(),
    isHalcyonProject: z.boolean(),
    corrections: z.array(z.object({ from: z.string(), to: z.string(), skipWhenFollowedBy: z.array(z.string()), reason: z.string() }).strict()),
  })
  .strict()

async function main() {
  const { values, positionals } = parseArgs({
    options: { dataset: { type: 'string' }, apply: { type: 'boolean', default: false } },
    allowPositionals: true,
    strict: true,
  })
  if (positionals.length === 0) throw new Error('Pass one or more tools/properties/<slug>.json files')
  loadEnv({ path: ['.env.development.local', '.env.local'], quiet: true })
  const dataset = parseDataset(values.dataset)
  const client = sanityClient(dataset)

  for (const file of positionals) {
    const legacy = legacySchema.parse(JSON.parse(await readFile(file, 'utf8')))
    // Skip suffixes are now matched after any spaces, so " Group" becomes "Group".
    const settings = importSettingsSchema.parse({
      ...legacy,
      corrections: legacy.corrections.map((c) => ({ ...c, skipWhenFollowedBy: c.skipWhenFollowedBy.map((s) => s.trim()) })),
    })
    const existing = await client.getDocument(settingsId(settings.slug))
    if (existing) {
      console.log(`${settingsId(settings.slug)} already exists in ${dataset}; left alone.`)
      continue
    }
    const doc = settingsDoc(settings, undefined, [])
    console.log(`${values.apply ? 'Creating' : 'Would create'} ${doc._id} in ${dataset}:`, JSON.stringify(doc, null, 2))
    if (values.apply) await client.create(doc)
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
