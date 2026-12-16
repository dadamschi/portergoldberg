/**
 * A HubSpotSource backed by a local bundle fixture (scripts/pipeline/fixtures/*.json), for full state-machine
 * runs against staging without HubSpot records. Overrides stand in for an agent's edits in HubSpot:
 * `status` sets the driver's website_status, `changedAt` its change time (the idempotency key), and `sets`
 * change single properties (`910000011.hs_price=1995000`, `910000013.listing_status=off_market`,
 * `910000011.web_seo_title=Unit 1N at 1658 N. Burling`; Website Copy values cannot contain line breaks here).
 */

import type { CopyBag } from '../../lib/ai/copy-fields'
import type { BuildInput } from '../../lib/ai/inputs'
import type { ListingBundle } from '../../lib/hubspot/bundle'
import {
  BUILDING_PROPERTIES,
  DEVELOPMENT_COPY_PROPERTIES,
  LISTING_COPY_PROPERTIES,
  NATIVE_DEVELOPMENT_PROPERTIES,
  NATIVE_LISTING_PROPERTIES,
  SHARED_SYNC_PROPERTIES,
  UNIT_PROPERTIES,
  isWebsiteStatus,
  readTextValue,
  type ReadSpec,
  type WebsiteStatus,
} from '../../lib/hubspot/listing-properties'
import { DEVELOPMENT_OBJECT, LISTING_OBJECT } from '../../lib/hubspot/object-types'
import type { DevelopmentRecord, ListingRecord } from '../../lib/hubspot/records'
import { ACTION_STATUSES, CHECKED_STATUSES, driverKey, type DriverRef, type HubSpotSource } from '../../lib/listing-sync/source'
import type { Fixture } from './fixture'

export type PropertySet = { recordId: string; property: string; raw: string }

export type FixtureOverrides = { status: WebsiteStatus | null; changedAt: string | null; sets: PropertySet[] }

export function parsePropertySet(arg: string): PropertySet {
  const match = /^(\d+)\.([a-z0-9_]+)=(.*)$/.exec(arg)
  if (!match) throw new Error(`--set "${arg}" must look like <recordId>.<property>=<value>`)
  return { recordId: match[1], property: match[2], raw: match[3] }
}

function parseValue(spec: ReadSpec, raw: string, where: string): string | number | boolean | null {
  if (raw === '') return null
  switch (spec.type) {
    case 'number': {
      const value = Number(raw)
      if (!Number.isFinite(value)) throw new Error(`${where} must be a number`)
      return value
    }
    case 'enumeration':
      if (!spec.options.some((option) => option.value === raw)) throw new Error(`${where} must be one of ${spec.options.map((option) => option.value).join(', ')}`)
      return raw
    case 'datetime':
      if (Number.isNaN(Date.parse(raw))) throw new Error(`${where} must be a date`)
      return raw
    case 'string':
      if (spec.fieldType === 'file') throw new Error(`${where}: file properties cannot be set from the command line`)
      return readTextValue(spec, raw)
    case 'bool':
      if (raw === 'true') return true
      if (raw === 'false') return false
      throw new Error(`${where} must be true or false`)
  }
}

/** Sets one property on a record's group, validated against the catalog (same shapes as lib/hubspot reads). */
function applySet(record: ListingRecord | DevelopmentRecord, set: PropertySet): void {
  const where = `--set ${set.recordId}.${set.property}`
  const groups: [Record<string, string | number | boolean | string[] | null>, Record<string, ReadSpec>][] =
    record.kind === 'listing'
      ? [
          [record.native, NATIVE_LISTING_PROPERTIES],
          [record.sync, SHARED_SYNC_PROPERTIES],
          [record.unit, UNIT_PROPERTIES],
          [record.copy, LISTING_COPY_PROPERTIES],
        ]
      : [
          [record.native, NATIVE_DEVELOPMENT_PROPERTIES],
          [record.sync, SHARED_SYNC_PROPERTIES],
          [record.building, BUILDING_PROPERTIES],
          [record.copy, DEVELOPMENT_COPY_PROPERTIES],
        ]
  for (const [values, specs] of groups) {
    const spec = specs[set.property]
    if (spec) {
      values[set.property] = parseValue(spec, set.raw, where)
      return
    }
  }
  throw new Error(`${where}: unknown property for a ${record.kind}`)
}

function cloneBundle(bundle: ListingBundle): ListingBundle {
  return structuredClone(bundle)
}

export function createFixtureSource(fixture: Fixture, overrides: FixtureOverrides): HubSpotSource {
  const bundle = cloneBundle(fixture.input.bundle)
  const driverRecord = bundle.kind === 'development' ? bundle.development : bundle.listing
  const driver: DriverRef =
    bundle.kind === 'development'
      ? { objectTypeId: DEVELOPMENT_OBJECT.objectTypeId, id: bundle.development.id }
      : { objectTypeId: LISTING_OBJECT.objectTypeId, id: bundle.listing.id }
  const records: (ListingRecord | DevelopmentRecord)[] = bundle.kind === 'development' ? [bundle.development, ...bundle.units] : [bundle.listing]
  if (overrides.status !== null) driverRecord.sync.website_status = overrides.status
  for (const set of overrides.sets) {
    const record = records.find((candidate) => candidate.id === set.recordId)
    if (!record) throw new Error(`--set: record ${set.recordId} is not in the fixture`)
    applySet(record, set)
  }
  const changedAt = overrides.changedAt ?? driverRecord.updatedAt
  if (Number.isNaN(Date.parse(changedAt))) throw new Error(`--changed-at "${changedAt}" is not a date`)
  const input: BuildInput = { bundle, attachments: fixture.input.attachments }

  const assertDriver = (ref: DriverRef) => {
    if (driverKey(ref) !== driverKey(driver)) throw new Error(`The fixture source only knows ${driverKey(driver)}, not ${driverKey(ref)}`)
  }
  return {
    label: `fixture ${driverKey(driver)} (no HubSpot reads)`,
    async findWork({ modifiedSince }) {
      const status = driverRecord.sync.website_status
      if (status === null || !isWebsiteStatus(status)) return { items: [], ignored: [] }
      if ((ACTION_STATUSES as readonly string[]).includes(status)) return { items: [{ driver, reason: 'action', status, via: 'fixture' }], ignored: [] }
      // The fixture has no change history: a Draft Ready / Published driver counts as changed in every window.
      if (modifiedSince !== null && (CHECKED_STATUSES as readonly string[]).includes(status)) {
        return { items: [{ driver, reason: 'changed', status, via: 'fixture' }], ignored: [] }
      }
      return { items: [], ignored: [] }
    },
    async listCheckDrivers() {
      const status = driverRecord.sync.website_status
      return status !== null && (CHECKED_STATUSES as readonly string[]).includes(status) ? [driver] : []
    },
    async resolveDriver(target) {
      if (!records.some((record) => record.id === target.recordId)) throw new Error(`Record ${target.recordId} is not in the fixture`)
      return driver
    },
    async loadBundle(ref) {
      assertDriver(ref)
      return bundle
    },
    async loadInput(loaded) {
      if (loaded !== bundle) throw new Error('loadInput got a bundle the fixture source did not load')
      return input
    },
    async statusChange(ref) {
      assertDriver(ref)
      return { value: driverRecord.sync.website_status, changedAt }
    },
    async readCopy(refs) {
      const bags = new Map<string, CopyBag>()
      for (const ref of refs) {
        const record = records.find((candidate) => candidate.objectTypeId === ref.objectTypeId && candidate.id === ref.id)
        if (!record) throw new Error(`Record ${driverKey(ref)} is not in the fixture`)
        bags.set(driverKey(ref), record.copy)
      }
      return bags
    },
  }
}
