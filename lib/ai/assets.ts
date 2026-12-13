/**
 * Sanity asset uploads for HubSpot attachments, deduplicated on the asset `source`:
 * `{ name: 'hubspot', id: '<fileId>@<updatedAtMs>' }`. A hit skips the download entirely; a changed file
 * (new updatedAt) uploads a new asset. Only `websiteUse === 'upload'` files (floor plans, photos,
 * brochures) are uploaded: Sanity assets are public. Signed URLs are never stored or logged.
 */

import type { SanityClient } from '@sanity/client'
import { fileLabel, type AttachmentFile } from './inputs'

export type SanityAssetKind = 'image' | 'file'

export type EnsuredAsset = {
  fileId: string
  sourceId: string
  kind: SanityAssetKind
  /** Null only in dry-run mode for a file that would be uploaded. */
  assetId: string | null
  /** Public CDN URL of the asset; null when assetId is null. */
  url: string | null
  status: 'reused' | 'uploaded' | 'would_upload'
}

export function hubspotSourceId(file: Pick<AttachmentFile, 'fileId' | 'updatedAt'>): string {
  const ms = Date.parse(file.updatedAt)
  if (Number.isNaN(ms)) throw new Error(`HubSpot file ${file.fileId} has an invalid updatedAt "${file.updatedAt}"`)
  return `${file.fileId}@${ms}`
}

const ASSET_TYPES: Record<SanityAssetKind, string> = {
  image: 'sanity.imageAsset',
  file: 'sanity.fileAsset',
}

type FoundAsset = { _id: string; _type: string; url: string }

export async function findHubSpotAsset(client: SanityClient, sourceId: string): Promise<FoundAsset | null> {
  const found = await client.fetch<FoundAsset[]>(
    `*[_type in ["sanity.imageAsset", "sanity.fileAsset"] && source.name == "hubspot" && source.id == $sourceId]{_id, _type, url}`,
    { sourceId }
  )
  if (found.length > 1) {
    throw new Error(`Sanity has ${found.length} assets for HubSpot source ${sourceId}: ${found.map((a) => a._id).join(', ')}`)
  }
  return found[0] ?? null
}

function filenameFor(file: AttachmentFile): string {
  const extension = file.extension?.toLowerCase()
  if (!extension) return file.name
  return file.name.toLowerCase().endsWith(`.${extension}`) ? file.name : `${file.name}.${extension}`
}

export async function ensureSanityAsset(
  client: SanityClient,
  file: AttachmentFile,
  kind: SanityAssetKind,
  options: { dryRun: boolean }
): Promise<EnsuredAsset> {
  if (file.classification.websiteUse !== 'upload') {
    throw new Error(`Refusing to upload ${fileLabel(file)}: its class (${file.classification.assetClass}) is not a website asset`)
  }
  if (!file.mimeType) throw new Error(`Refusing to upload ${fileLabel(file)}: unknown file type`)
  const sourceId = hubspotSourceId(file)
  const existing = await findHubSpotAsset(client, sourceId)
  if (existing) {
    if (existing._type !== ASSET_TYPES[kind]) {
      throw new Error(`HubSpot source ${sourceId} is already a ${existing._type} (${existing._id}); expected ${ASSET_TYPES[kind]}`)
    }
    return { fileId: file.fileId, sourceId, kind, assetId: existing._id, url: existing.url, status: 'reused' }
  }
  if (options.dryRun) return { fileId: file.fileId, sourceId, kind, assetId: null, url: null, status: 'would_upload' }

  const bytes = await file.load()
  const uploaded = await client.assets.upload(kind, Buffer.from(bytes), {
    filename: filenameFor(file),
    contentType: file.mimeType,
    source: { name: 'hubspot', id: sourceId },
  })
  return { fileId: file.fileId, sourceId, kind, assetId: uploaded._id, url: uploaded.url, status: 'uploaded' }
}

/** Prefix of file-asset URLs in this project/dataset: a brochureUrl starting with it was set by the pipeline. */
export function sanityFileUrlPrefix(client: SanityClient): string {
  const { projectId, dataset } = client.config()
  if (!projectId || !dataset) throw new Error('Sanity client has no projectId or dataset')
  return `https://cdn.sanity.io/files/${projectId}/${dataset}/`
}

// ---------------------------------------------------------------------------------------------
// Field values
// ---------------------------------------------------------------------------------------------

export type ImageValue = { _type: 'image'; asset: { _type: 'reference'; _ref: string }; alt?: string }
export type GalleryImageValue = ImageValue & { _key: string; caption: string }
export type FileValue = { _type: 'file'; asset: { _type: 'reference'; _ref: string } }

export function imageValue(assetId: string, alt: string | null): ImageValue {
  return { _type: 'image', asset: { _type: 'reference', _ref: assetId }, ...(alt ? { alt } : {}) }
}

export function galleryImageValue(fileId: string, assetId: string, alt: string, caption: string): GalleryImageValue {
  return { _key: `hs-${fileId}`, ...imageValue(assetId, alt), caption }
}

export function fileValue(assetId: string): FileValue {
  return { _type: 'file', asset: { _type: 'reference', _ref: assetId } }
}
