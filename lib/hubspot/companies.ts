/**
 * The developer company of a Development: the Project's associated Company (v4 `0-970 → 0-2`).
 * The Primary association (type 1299) wins; else the single associated company; several companies with
 * none Primary throws. Read-only (GET).
 */

import { hubspotGet } from './http'
import { ASSOCIATION_TYPE_IDS, COMPANY_OBJECT_TYPE_ID, COMPANY_SCOPES, DEVELOPMENT_OBJECT } from './object-types'
import { expectArray, expectId, expectNumber, expectObject, expectPropertyBag, HubSpotResponseShapeError, nextAfter } from './parse'

/**
 * HubSpot companies that mark a Development as a Halcyon project (`development.isHalcyonProject`).
 * Both exist in portal 46095216 and the user will de-duplicate them later (decision 2026-12-13), so both count:
 * 56131073799 "Halcyon Development", 57601024908 "Halcyon Development Group".
 */
export const HALCYON_COMPANY_IDS: readonly string[] = ['56131073799', '57601024908']

export function isHalcyonCompany(companyId: string): boolean {
  return HALCYON_COMPANY_IDS.includes(companyId)
}

export type DevelopmentCompany = {
  id: string
  name: string
  /** True when the association carries the Primary label (type 1299). */
  primary: boolean
}

export type CompanyAssociation = { companyId: string; typeIds: number[] }

/** Pure: the developer company id among a Project's company associations, or null when there is none. */
export function pickDevelopmentCompany(projectId: string, associations: CompanyAssociation[]): { companyId: string; primary: boolean } | null {
  if (associations.length === 0) return null
  const primary = associations.filter((association) => association.typeIds.includes(ASSOCIATION_TYPE_IDS.developmentToCompanyPrimary))
  if (primary.length > 1) {
    throw new Error(
      `Development ${projectId} has ${primary.length} Primary companies (${primary.map((a) => a.companyId).join(', ')}). ` +
        'Keep one Primary company on the Project in HubSpot.'
    )
  }
  if (primary.length === 1) return { companyId: primary[0].companyId, primary: true }
  if (associations.length === 1) return { companyId: associations[0].companyId, primary: false }
  throw new Error(
    `Development ${projectId} has ${associations.length} companies (${associations.map((a) => a.companyId).join(', ')}) ` +
      'and none is marked Primary. Mark the developer as the Primary company on the Project in HubSpot.'
  )
}

async function listCompanyAssociations(projectId: string): Promise<CompanyAssociation[]> {
  const associations: CompanyAssociation[] = []
  let after: string | null = null
  do {
    const params = new URLSearchParams({ limit: '500' })
    if (after) params.set('after', after)
    const path = `/crm/v4/objects/${DEVELOPMENT_OBJECT.objectTypeId}/${projectId}/associations/${COMPANY_OBJECT_TYPE_ID}?${params.toString()}`
    const response = await hubspotGet(path, { scopes: COMPANY_SCOPES })
    for (const [index, raw] of expectArray(response.results, `GET ${path} results`).entries()) {
      const context = `GET ${path} results[${index}]`
      const result = expectObject(raw, context)
      const typeIds = expectArray(result.associationTypes, `${context} associationTypes`).map((type, typeIndex) =>
        expectNumber(expectObject(type, `${context} associationTypes[${typeIndex}]`), 'typeId', `${context} associationTypes[${typeIndex}]`)
      )
      associations.push({ companyId: expectId(result, 'toObjectId', context), typeIds })
    }
    after = nextAfter(response, `GET ${path}`)
  } while (after)
  return associations
}

async function fetchCompanyName(companyId: string): Promise<string> {
  const path = `/crm/v3/objects/${COMPANY_OBJECT_TYPE_ID}/${companyId}?properties=name`
  const response = await hubspotGet(path, { scopes: COMPANY_SCOPES })
  const properties = expectPropertyBag(response.properties, `GET ${path} properties`)
  const name = properties.name?.trim()
  if (!name) throw new HubSpotResponseShapeError(`GET ${path}`, `company ${companyId} has no name; set the Company name in HubSpot`)
  return name
}

/** The Project's developer company, or null when the Project has no associated company. */
export async function resolveDevelopmentCompany(projectId: string): Promise<DevelopmentCompany | null> {
  const picked = pickDevelopmentCompany(projectId, await listCompanyAssociations(projectId))
  if (!picked) return null
  return { id: picked.companyId, name: await fetchCompanyName(picked.companyId), primary: picked.primary }
}
