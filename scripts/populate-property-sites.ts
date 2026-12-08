/**
 * Populate listing property websites (/properties/[slug]).
 *
 * Additive only: every write is a setIfMissing, so existing field values are never changed.
 * Writes go to the published documents (the Content Lake API does not create drafts).
 *
 * - 1658 N. Burling: full content from scripts/property-sites/1658-n-burling.json
 *   (image assets are already uploaded to the production dataset).
 * - 2481 N. Milwaukee and 1604 N. Hermitage: enabled with listing data already in Sanity only.
 * - A brochure flip book is linked when a flipbook document `flipbook-<slug>-brochure` exists.
 *
 * Usage:
 *   npx tsx scripts/populate-property-sites.ts --dry-run
 *   npx tsx scripts/populate-property-sites.ts            (requires SANITY_API_WRITE_TOKEN)
 */

import { readFileSync } from 'fs'
import { join } from 'path'
import { config } from 'dotenv'
import { createClient } from '@sanity/client'

config({ path: '.env.local' })

type PropertySiteSeed = {
  listingId: string
  slug: string
  /** JSON file in scripts/property-sites with the full propertySite object, or inline content */
  contentFile?: string
  content?: Record<string, unknown>
}

const SEEDS: PropertySiteSeed[] = [
  {
    listingId: '8f1e3b6d-27fc-4c9d-aaab-c6ebc1b5f2b2',
    slug: '1658-n-burling',
    contentFile: '1658-n-burling.json',
  },
  {
    listingId: '2e502f7b-7c72-4076-896c-97eb85138bbc',
    slug: '2481-n-milwaukee',
    content: { enabled: true, showDeveloperGallery: true },
  },
  {
    listingId: 'ff832c32-94d4-4e08-b16c-186d8d089244',
    slug: '1604-n-hermitage',
    content: { enabled: true, showDeveloperGallery: true },
  },
]

const dryRun = process.argv.includes('--dry-run')

const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID
if (!projectId) throw new Error('NEXT_PUBLIC_SANITY_PROJECT_ID is not set')
const token = process.env.SANITY_API_WRITE_TOKEN
if (!dryRun && !token) throw new Error('SANITY_API_WRITE_TOKEN is not set (use --dry-run to preview)')

const client = createClient({
  projectId,
  dataset: process.env.NEXT_PUBLIC_SANITY_DATASET || 'production',
  apiVersion: '2026-02-01',
  useCdn: false,
  token,
})

function loadContent(seed: PropertySiteSeed): Record<string, unknown> {
  if (seed.content) return seed.content
  if (!seed.contentFile) throw new Error(`Seed ${seed.slug} has no content`)
  const raw: unknown = JSON.parse(readFileSync(join(__dirname, 'property-sites', seed.contentFile), 'utf8'))
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error(`${seed.contentFile} must contain a JSON object`)
  }
  return raw as Record<string, unknown>
}

async function main() {
  for (const seed of SEEDS) {
    const listing = await client.fetch<{ _id: string; address: string; hasDraft: boolean } | null>(
      `*[_id == $id][0]{ _id, address, "hasDraft": defined(*[_id == "drafts." + $id][0]._id) }`,
      { id: seed.listingId }
    )
    if (!listing) throw new Error(`Listing ${seed.listingId} (${seed.slug}) not found`)
    if (listing.hasDraft) {
      throw new Error(`${listing.address} has an unpublished draft. Publish or discard it in Studio first.`)
    }

    const content = loadContent(seed)
    const brochureId = `flipbook-${seed.slug}-brochure`
    const brochureExists = await client.fetch<boolean>(`defined(*[_type == "flipbook" && _id == $id][0]._id)`, {
      id: brochureId,
    })

    const patch = client
      .patch(seed.listingId)
      .setIfMissing({ slug: { _type: 'slug', current: seed.slug } })
      .setIfMissing({ propertySite: content })
    if (brochureExists) {
      patch.setIfMissing({ 'propertySite.brochure': { _type: 'reference', _ref: brochureId } })
    }

    console.log(`${listing.address}: slug ${seed.slug}, ${Object.keys(content).length} fields, brochure ${brochureExists ? brochureId : 'none'}`)
    if (dryRun) continue
    await patch.commit({ autoGenerateArrayKeys: true })
    console.log(`  patched ${seed.listingId}`)
  }
}

main().catch((error: unknown) => {
  console.error(error)
  process.exit(1)
})
