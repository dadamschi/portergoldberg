/**
 * Prints the HubSpot property-definition payloads for the custom properties on Listings (0-420) and
 * Developments (Projects, 0-970) in the design the user approved on 2026-12-13, so nothing is created
 * without a yes. Built-in properties the design reuses, and values it computes, are listed but never created.
 *
 * Usage (run from the repo root):
 *   npx tsx scripts/hubspot-listing-properties.ts                       # print all payloads, no HubSpot calls
 *   npx tsx scripts/hubspot-listing-properties.ts --object listings     # one object only
 *   npx tsx scripts/hubspot-listing-properties.ts --object all --check  # + mark which already exist (GET only)
 *
 *   # WRITES TO HUBSPOT. Only after the user explicitly approves the printed payloads:
 *   npx tsx scripts/hubspot-listing-properties.ts --object listings --apply --confirm-portal 46095216
 *
 * --apply creates the missing property groups, then the missing properties, for ONE object, and stops
 * at the first error. Existing properties are never modified. Untested until approved and run.
 *
 * Required env (.env.local): HUBSPOT_API_KEY
 */

import { config } from 'dotenv'
import { HUBSPOT_CLIENT_ID } from '../lib/constants'
import { HUBSPOT_API_BASE, hubspotGet } from '../lib/hubspot/http'
import {
  buildPropertyCreatePayload,
  buildPropertyGroupPayload,
  BUILT_IN_PROPERTIES_REUSED,
  COMPUTED_NOT_STORED,
  customPropertySetsFor,
  type PropertyCreatePayload,
  type PropertyGroupCreatePayload,
} from '../lib/hubspot/listing-properties'
import { DEVELOPMENT_OBJECT, LISTING_OBJECT, type PipelineObject } from '../lib/hubspot/object-types'
import { expectArray, expectObject, expectString } from '../lib/hubspot/parse'
import { getPropertyDefinitionNames } from '../lib/hubspot/records'

config({ path: '.env.local' })

/** Schema write scopes for --apply. Projects: HubSpot docs. Listings: HubSpot's per-object pattern (unverified). */
const SCHEMA_WRITE_SCOPE: Record<PipelineObject['kind'], string> = {
  listing: 'crm.schemas.listings.write',
  development: 'crm.schemas.projects.write',
}

type Args = { objects: PipelineObject[]; check: boolean; apply: boolean }

function parseArgs(argv: string[]): Args {
  let objectArg = 'all'
  let check = false
  let apply = false
  let confirmPortal: string | null = null
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (flag === '--check') check = true
    else if (flag === '--apply') apply = true
    else if (flag === '--object' || flag === '--confirm-portal') {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value`)
      if (flag === '--object') objectArg = value
      else confirmPortal = value
      i++
    } else {
      throw new Error(`Unknown argument "${flag}". See the usage block at the top of this file.`)
    }
  }

  const objects: PipelineObject[] =
    objectArg === 'all'
      ? [LISTING_OBJECT, DEVELOPMENT_OBJECT]
      : objectArg === 'listings'
        ? [LISTING_OBJECT]
        : objectArg === 'developments'
          ? [DEVELOPMENT_OBJECT]
          : []
  if (objects.length === 0) throw new Error('--object must be listings, developments or all')

  if (apply) {
    if (objects.length !== 1) throw new Error('--apply needs --object listings or --object developments (one at a time)')
    if (confirmPortal !== HUBSPOT_CLIENT_ID) {
      throw new Error(`--apply needs --confirm-portal ${HUBSPOT_CLIENT_ID} to confirm the target HubSpot portal`)
    }
  } else if (confirmPortal !== null) {
    throw new Error('--confirm-portal only applies with --apply')
  }
  return { objects, check: check || apply, apply }
}

type Plan = {
  object: PipelineObject
  groups: PropertyGroupCreatePayload[]
  properties: PropertyCreatePayload[]
  existing: ReadonlySet<string> | null
}

function buildPlan(object: PipelineObject, existing: ReadonlySet<string> | null): Plan {
  const sets = customPropertySetsFor(object)
  return {
    object,
    groups: sets.map((set) => buildPropertyGroupPayload(set.group)),
    properties: sets.flatMap((set) =>
      Object.entries(set.specs).map(([name, spec]) => buildPropertyCreatePayload(name, spec, set.group.name))
    ),
    existing,
  }
}

function printPlan(plan: Plan): void {
  const { object, existing } = plan
  console.log(`\n=== ${object.label} (${object.objectTypeId}) ===`)

  console.log(`\nProperty groups -> POST ${HUBSPOT_API_BASE}/crm/v3/properties/${object.objectTypeId}/groups`)
  for (const group of plan.groups) console.log(`  ${JSON.stringify(group)}`)

  console.log(`\nCustom properties -> POST ${HUBSPOT_API_BASE}/crm/v3/properties/${object.objectTypeId}`)
  for (const payload of plan.properties) {
    const state = existing ? (existing.has(payload.name) ? '[exists] ' : '[missing] ') : ''
    const options = payload.options ? `  options: ${payload.options.map((o) => `${o.value}="${o.label}"`).join(' | ')}` : ''
    const unique = payload.hasUniqueValue ? '  unique' : ''
    console.log(`\n  ${state}[${payload.groupName}] ${payload.name}  "${payload.label}"  ${payload.type}/${payload.fieldType}${unique}${options}`)
    console.log(`    ${JSON.stringify(payload)}`)
  }

  console.log('\nBuilt-in properties reused (NOT created):')
  for (const entry of BUILT_IN_PROPERTIES_REUSED.filter((candidate) => candidate.object === object.kind)) {
    console.log(`  ${entry.builtInName} ("${entry.builtInLabel}") -> ${entry.usedFor}`)
  }
  const computed = COMPUTED_NOT_STORED.filter((entry) => entry.object === object.kind)
  if (computed.length > 0) {
    console.log('\nComputed from associated Listings (NOT stored):')
    for (const entry of computed) console.log(`  ${entry.name} = ${entry.computedFrom}`)
  }
}

// ---------------------------------------------------------------------------------------------
// --apply (writes). Kept in this script so lib/hubspot/ stays read-only.
// ---------------------------------------------------------------------------------------------

async function hubspotCreate(path: string, body: PropertyGroupCreatePayload | PropertyCreatePayload, scope: string): Promise<void> {
  const token = process.env.HUBSPOT_API_KEY
  if (!token) throw new Error('HUBSPOT_API_KEY is not set')
  const response = await fetch(`${HUBSPOT_API_BASE}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    const text = await response.text()
    const scopeHint = response.status === 403 ? ` The token needs the "${scope}" scope.` : ''
    throw new Error(`POST ${path} for "${body.name}" failed with ${response.status}: ${text.slice(0, 500)}.${scopeHint}`)
  }
}

async function existingGroupNames(object: PipelineObject): Promise<ReadonlySet<string>> {
  const path = `/crm/v3/properties/${object.objectTypeId}/groups`
  const response = await hubspotGet(path, { scopes: object.scopes })
  const names = new Set<string>()
  for (const [index, raw] of expectArray(response.results, `GET ${path} results`).entries()) {
    names.add(expectString(expectObject(raw, `GET ${path} results[${index}]`), 'name', `GET ${path} results[${index}]`))
  }
  return names
}

async function apply(plan: Plan): Promise<void> {
  if (!plan.existing) throw new Error('apply needs the existing property list')
  const scope = SCHEMA_WRITE_SCOPE[plan.object.kind]
  const groups = await existingGroupNames(plan.object)
  console.log(`\nApplying to ${plan.object.label} (${plan.object.objectTypeId}) in portal ${HUBSPOT_CLIENT_ID}`)
  for (const group of plan.groups) {
    if (groups.has(group.name)) {
      console.log(`  group ${group.name}: exists, skipped`)
      continue
    }
    await hubspotCreate(`/crm/v3/properties/${plan.object.objectTypeId}/groups`, group, scope)
    console.log(`  group ${group.name}: created`)
  }
  for (const property of plan.properties) {
    if (plan.existing.has(property.name)) {
      console.log(`  property ${property.name}: exists, skipped (not modified)`)
      continue
    }
    await hubspotCreate(`/crm/v3/properties/${plan.object.objectTypeId}`, property, scope)
    console.log(`  property ${property.name}: created`)
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  console.log(
    args.apply
      ? 'HubSpot website properties: APPLY MODE (writes to HubSpot)'
      : `HubSpot website properties: print only${args.check ? ' + existence check (GET only)' : ' (no HubSpot calls)'}`
  )
  for (const object of args.objects) {
    const existing = args.check ? await getPropertyDefinitionNames(object) : null
    const plan = buildPlan(object, existing)
    printPlan(plan)
    if (args.apply) await apply(plan)
  }
  if (!args.apply) console.log('\nNothing was sent to HubSpot. Run --apply only after the user approves these payloads.')
}

main().catch((error: unknown) => {
  console.error(`\n✗ ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
