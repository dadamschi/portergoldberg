/**
 * Sanity client for pipeline reads and writes. Unlike lib/client.ts there is no dataset default and no
 * optional token: a missing value throws. Perspective is `raw` so drafts and published docs are both
 * visible, which the draft writer needs.
 */

import { createClient, type SanityClient } from '@sanity/client'

export const PIPELINE_API_VERSION = '2026-02-01'

export function createPipelineClient(dataset: string): SanityClient {
  const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID
  if (!projectId) throw new Error('NEXT_PUBLIC_SANITY_PROJECT_ID is not set')
  const token = process.env.SANITY_API_WRITE_TOKEN
  if (!token) throw new Error('SANITY_API_WRITE_TOKEN is not set: the listings pipeline needs a write token')
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(dataset)) throw new Error(`Invalid Sanity dataset name "${dataset}"`)
  return createClient({
    projectId,
    dataset,
    apiVersion: PIPELINE_API_VERSION,
    useCdn: false,
    token,
    perspective: 'raw',
  })
}
