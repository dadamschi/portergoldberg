import { createHash } from 'node:crypto'
import { client } from '@/lib/client'

export type SanityAsset = {
  _id: string
  _type: 'sanity.imageAsset' | 'sanity.fileAsset'
  url: string
  path: string
  sha1hash: string
  size: number
  mimeType: string
}

const ASSETS_QUERY = `*[_type in ["sanity.imageAsset", "sanity.fileAsset"]] | order(_id asc) {
  _id, _type, url, path, sha1hash, size, mimeType
}`

function getConfig(): { projectId: string; dataset: string; token: string } {
  const { projectId, dataset, token } = client.config()
  if (!projectId) throw new Error('Missing NEXT_PUBLIC_SANITY_PROJECT_ID environment variable')
  if (!dataset) throw new Error('Missing NEXT_PUBLIC_SANITY_DATASET environment variable')
  if (!token) throw new Error('Missing SANITY_API_READ_TOKEN environment variable')
  return { projectId, dataset, token }
}

/**
 * Full dataset export as NDJSON: published documents, drafts and asset
 * documents, in the same format `sanity datasets export` writes to data.ndjson.
 */
export async function exportDocuments(): Promise<{ ndjson: string; documentCount: number }> {
  const { projectId, dataset, token } = getConfig()
  const response = await fetch(`https://${projectId}.api.sanity.io/v2021-06-07/data/export/${dataset}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!response.ok) {
    throw new Error(`Sanity export failed (${response.status}): ${await response.text()}`)
  }

  const ndjson = await response.text()
  const documentCount = ndjson.split('\n').filter((line) => line.trim() !== '').length
  if (documentCount === 0) {
    throw new Error('Sanity export returned no documents')
  }
  return { ndjson, documentCount }
}

export async function listAssets(): Promise<SanityAsset[]> {
  return client.fetch<SanityAsset[]>(ASSETS_QUERY)
}

/** File name used for the asset in Drive, e.g. "<sha1>-1024x1536.png". */
export function assetFileName(asset: SanityAsset): string {
  const name = asset.path.split('/').pop()
  if (!name) {
    throw new Error(`Asset ${asset._id} has no file name in its path: ${asset.path}`)
  }
  return name
}

/**
 * Downloads the original, byte-exact asset and verifies it against the SHA-1
 * Sanity recorded at upload time. Without ?dlRaw=true the CDN serves a
 * re-encoded copy, which is why the hash is checked rather than trusted.
 */
export async function downloadOriginalAsset(asset: SanityAsset): Promise<Uint8Array> {
  const { token } = getConfig()
  const response = await fetch(`${asset.url}?dlRaw=true`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!response.ok) {
    throw new Error(`Asset download failed (${response.status}) for ${asset._id}`)
  }

  const bytes = new Uint8Array(await response.arrayBuffer())
  const actualSha1 = createHash('sha1').update(bytes).digest('hex')
  if (actualSha1 !== asset.sha1hash) {
    throw new Error(`SHA-1 mismatch for ${asset._id}: expected ${asset.sha1hash}, got ${actualSha1}`)
  }
  return bytes
}
