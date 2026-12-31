/**
 * Re-imports a developer's brochure PDF into Sanity drafts for the property pages at /inventory/<slug>.
 * Same code path as the internal tool at /client/property-import (lib/brochure/import.ts); use the tool to
 * set up a new property, then either one to re-import.
 *
 *   npx tsx tools/import-brochure.ts --brochure <pdf> [--renderings <pdf>] --slug <slug> \
 *     [--dataset staging|production] [--dry-run] [--fresh] [--address-changed]
 *
 * The property's settings (default unit status, Halcyon flag, copy corrections) are read from Sanity
 * (`propertyImport.<slug>`). Default dataset: staging. Production also needs PROPERTY_IMPORT_ALLOW_PRODUCTION=true.
 */
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { config as loadEnv } from 'dotenv'
import { ImportProblemsError, runBrochureImport, type PdfInput } from '@/lib/brochure/import'
import { parseDataset, sanityClient } from '@/lib/brochure/sanity'
import { importSettingsOf, loadSettings } from '@/lib/brochure/settings'

const USAGE =
  'Usage: npx tsx tools/import-brochure.ts --brochure <pdf> [--renderings <pdf>] --slug <slug> ' +
  '[--dataset staging|production] [--dry-run] [--fresh] [--address-changed]'

function parseCli() {
  const { values } = parseArgs({
    options: {
      brochure: { type: 'string' },
      renderings: { type: 'string' },
      slug: { type: 'string' },
      dataset: { type: 'string', default: 'staging' },
      'dry-run': { type: 'boolean', default: false },
      fresh: { type: 'boolean', default: false },
      // The brochure's address is for a different building on purpose (the import stops otherwise).
      'address-changed': { type: 'boolean', default: false },
    },
    strict: true,
  })
  if (!values.brochure || !values.slug) throw new Error(USAGE)
  return {
    brochure: path.resolve(values.brochure),
    renderings: values.renderings ? path.resolve(values.renderings) : null,
    slug: values.slug,
    dataset: parseDataset(values.dataset),
    dryRun: values['dry-run'],
    fresh: values.fresh,
    allowAddressChange: values['address-changed'],
  }
}

async function pdfInput(file: string): Promise<PdfInput> {
  return { fileName: path.basename(file), bytes: await readFile(file) }
}

async function main() {
  const args = parseCli()
  // Same precedence as Next: .env.development.local, then .env.local (process env wins over both).
  loadEnv({ path: ['.env.development.local', '.env.local'], quiet: true })
  const settings = await loadSettings(sanityClient(args.dataset), args.slug)
  if (!settings) throw new Error(`No import settings for "${args.slug}" in ${args.dataset}. Set the property up at /client/property-import first.`)

  console.log(`Brochure import: ${args.slug} → Sanity ${args.dataset}${args.dryRun ? ' (dry run, nothing is written)' : ''}`)
  const report = await runBrochureImport({
    dataset: args.dataset,
    settings: importSettingsOf(settings),
    mode: 'update',
    brochure: await pdfInput(args.brochure),
    renderings: args.renderings ? await pdfInput(args.renderings) : null,
    dryRun: args.dryRun,
    fresh: args.fresh,
    allowAddressChange: args.allowAddressChange,
    onProgress: (message) => console.log(`\n== ${message}`),
  })

  console.log('')
  for (const pdf of report.pdfs) console.log(`${pdf.fileName}: ${pdf.pages} pages, ${pdf.images} images, sha256 ${pdf.sha256.slice(0, 12)}`)
  console.log(report.reusedAnswer ? 'Reused the saved AI answer (no model call). --fresh asks again.' : `${report.model}${report.costUsd === null ? '' : `: $${report.costUsd.toFixed(4)}`}`)
  if (report.hyphensRestored > 0) console.log(`Restored line-break hyphens in ${report.hyphensRestored} string(s)`)
  for (const count of report.corrections) console.log(`Correction "${count.from}" → "${count.to}": ${count.replaced} replaced, ${count.skipped} left as is`)
  for (const warning of report.warnings) console.warn(`Warning: ${warning}`)
  for (const change of report.changes) {
    console.log(`${change.status.padEnd(9)} ${change.id} (${change.label})`)
    for (const field of change.fields) console.log(`            ${field}`)
  }
  for (const stale of report.staleUnits) {
    console.log(`stale     ${stale.id}: ${stale.live ? 'still on the website, left alone (take it off in the tool)' : stale.draftDeleted ? 'draft deleted' : 'left alone'}`)
  }
  console.log(`Assets: ${report.assetsUploaded} uploaded, ${report.assetsReused} already in the dataset`)
  if (report.outcome === 'dry-run') console.log('Dry run: nothing was written.')
  else if (report.outcome === 'unchanged') console.log('No changes: the drafts already match this brochure.')
  else console.log('Drafts written. Nothing was published.')
  console.log(`Review and publish: /client/property-import/${report.slug}`)
}

main().catch((error: unknown) => {
  if (error instanceof ImportProblemsError) console.error(`\n${error.message}\nIf the PDF is right and the AI misread it, run again with --fresh.`)
  else console.error(`\n${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
