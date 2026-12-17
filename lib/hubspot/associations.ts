/**
 * CRM v4 association reads with cursor pagination.
 */

import { hubspotGet } from './http'
import type { ScopeHint } from './object-types'
import { expectArray, expectId, expectObject, nextAfter } from './parse'

const ASSOCIATIONS_PAGE_SIZE = 500

/**
 * IDs of every record of `toObjectType` associated with the given record, across all pages,
 * deduplicated in first-seen order.
 */
export async function listAssociatedIds(
  fromObjectType: string,
  fromId: string,
  toObjectType: string,
  scopes?: ScopeHint
): Promise<string[]> {
  const ids: string[] = []
  const seen = new Set<string>()
  let after: string | null = null
  do {
    const params = new URLSearchParams({ limit: String(ASSOCIATIONS_PAGE_SIZE) })
    if (after) params.set('after', after)
    const path = `/crm/v4/objects/${fromObjectType}/${fromId}/associations/${toObjectType}?${params.toString()}`
    const response = await hubspotGet(path, { scopes })
    for (const [index, raw] of expectArray(response.results, `GET ${path} results`).entries()) {
      const id = expectId(expectObject(raw, `GET ${path} results[${index}]`), 'toObjectId', `GET ${path} results[${index}]`)
      if (!seen.has(id)) {
        seen.add(id)
        ids.push(id)
      }
    }
    after = nextAfter(response, `GET ${path}`)
  } while (after)
  return ids
}
