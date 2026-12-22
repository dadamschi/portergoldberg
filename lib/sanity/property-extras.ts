import { PROPERTY_EXTRAS_QUERY } from '@/lib/queries'
import type { PropertyExtras } from '@/types'
import { getRequestClient } from './fetch-client'

/**
 * Agents and Halcyon content for a property page, read with the same client as the page itself
 * (drafts in preview). `excludeId` is the page's development (published id), left out of its own carousel.
 */
export async function getPropertyExtras(currentPath: string, excludeId: string): Promise<PropertyExtras> {
  const sanity = await getRequestClient(currentPath)
  return sanity.fetch<PropertyExtras>(PROPERTY_EXTRAS_QUERY, { excludeId })
}
