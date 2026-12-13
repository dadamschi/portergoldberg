/**
 * Read-only look at pipeline documents in a dataset: drafts/published developments and listings with
 * HubSpot ids, their slugs, and HubSpot-sourced assets.
 *
 *   npx tsx scripts/pipeline/inspect-staging.ts --dataset staging [--id <documentId>]
 */

import { config } from 'dotenv'
import { createPipelineClient } from '../../lib/ai/sanity-client'

config({ path: '.env.local', quiet: true })

async function main(): Promise<void> {
  const argv = process.argv.slice(2)
  const datasetIndex = argv.indexOf('--dataset')
  const dataset = datasetIndex >= 0 ? argv[datasetIndex + 1] : undefined
  if (!dataset) throw new Error('--dataset is required')
  const idIndex = argv.indexOf('--id')
  const client = createPipelineClient(dataset)
  if (idIndex >= 0) {
    const id = argv[idIndex + 1]
    const doc = await client.fetch(`*[_id == $id][0]`, { id })
    console.log(JSON.stringify(doc, null, 2))
    return
  }
  const docs = await client.fetch<{ _id: string; _type: string; slug: string | null; hubspotId: string | null; parent: string | null }[]>(
    `*[_type in ["development", "listing"]] | order(_id){_id, _type, "slug": slug.current, hubspotId, "parent": parentDevelopment._ref}`
  )
  for (const doc of docs) {
    console.log(`${doc._type.padEnd(12)} ${doc._id.padEnd(40)} slug=${doc.slug ?? '-'} hubspotId=${doc.hubspotId ?? '-'}${doc.parent ? ` parent=${doc.parent}` : ''}`)
  }
  const assets = await client.fetch<{ _id: string; sourceId: string }[]>(
    `*[_type in ["sanity.imageAsset", "sanity.fileAsset"] && source.name == "hubspot"] | order(source.id){_id, "sourceId": source.id}`
  )
  console.log(`\n${assets.length} HubSpot-sourced assets`)
  for (const asset of assets) console.log(`  ${asset.sourceId.padEnd(28)} ${asset._id}`)
  const cacheCount = await client.fetch<number>(`count(*[_type == "aiCache"])`)
  console.log(`${cacheCount} aiCache docs`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
