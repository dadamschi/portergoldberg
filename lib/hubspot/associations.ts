/**
 * CRM v4 association reads with cursor pagination.
 */

import { hubspotAssociationBatchRead, hubspotGet } from './http'
import type { ScopeHint } from './object-types'
import { expectArray, expectId, expectObject, expectString, nextAfter } from './parse'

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

/** Inputs per v4 association batch read (HubSpot's limit). */
const ASSOCIATION_BATCH_SIZE = 1000
const NO_ASSOCIATIONS = 'crm.associations.NO_ASSOCIATIONS_FOUND'

/**
 * Associated `toObjectType` ids for many records, one request per 1,000 ids. Every input id is in the map: an
 * empty list means no association. Any other per-id error, an unasked id or a paged result throws.
 */
export async function batchAssociatedIds(
  fromObjectType: string,
  fromIds: readonly string[],
  toObjectType: string,
  scopes?: ScopeHint
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>()
  const unique = [...new Set(fromIds)]
  for (let start = 0; start < unique.length; start += ASSOCIATION_BATCH_SIZE) {
    const chunk = unique.slice(start, start + ASSOCIATION_BATCH_SIZE)
    const asked = new Set(chunk)
    const context = `association batch read ${fromObjectType} → ${toObjectType}`
    const response = await hubspotAssociationBatchRead(fromObjectType, toObjectType, chunk, { scopes })
    const answered = new Map<string, string[]>()
    for (const [index, raw] of expectArray(response.results, `${context} results`).entries()) {
      const where = `${context} results[${index}]`
      const result = expectObject(raw, where)
      if (result.paging !== undefined) throw new Error(`${where} is paged: more associations than one batch read returns`)
      const from = expectId(expectObject(result.from, `${where}.from`), 'id', `${where}.from`)
      const to = expectArray(result.to, `${where}.to`).map((item, i) =>
        expectId(expectObject(item, `${where}.to[${i}]`), 'toObjectId', `${where}.to[${i}]`)
      )
      answered.set(from, [...new Set(to)])
    }
    const errors = response.errors === undefined ? [] : expectArray(response.errors, `${context} errors`)
    for (const [index, raw] of errors.entries()) {
      const where = `${context} errors[${index}]`
      const error = expectObject(raw, where)
      const subCategory = expectString(error, 'subCategory', where)
      if (subCategory !== NO_ASSOCIATIONS) throw new Error(`HubSpot ${context}: ${expectString(error, 'message', where)} (${subCategory})`)
      const ids = expectArray(expectObject(error.context, `${where}.context`).fromObjectId, `${where}.context.fromObjectId`)
      for (const id of ids) {
        if (typeof id !== 'string' || !/^\d+$/.test(id)) throw new Error(`${where}.context.fromObjectId has "${String(id)}"`)
        answered.set(id, [])
      }
    }
    for (const id of answered.keys()) {
      if (!asked.has(id)) throw new Error(`HubSpot ${context} answered for record ${id}, which was not asked`)
    }
    for (const id of chunk) {
      const to = answered.get(id)
      if (to === undefined) throw new Error(`HubSpot ${context} did not answer for record ${id}`)
      out.set(id, to)
    }
  }
  return out
}
