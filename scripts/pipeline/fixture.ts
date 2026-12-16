/**
 * Loads a local bundle fixture (scripts/pipeline/fixtures/*.json) into the same BuildInput the live
 * HubSpot path produces: A2 record shapes, A2's classifier on each file, and local file loaders.
 * Fixture files live outside the repo (download them with fetch-fixture-files.ts).
 */

import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import type { AttachmentFile, BuildInput } from '../../lib/ai/inputs'
import type { DevelopmentBundle, StandaloneBundle } from '../../lib/hubspot/bundle'
import type { DevelopmentCompany } from '../../lib/hubspot/companies'
import { classifyAttachment, mimeTypeForExtension } from '../../lib/hubspot/classify'
import {
  BUILDING_PROPERTIES,
  DEVELOPMENT_COPY_PROPERTIES,
  LISTING_COPY_PROPERTIES,
  NATIVE_DEVELOPMENT_PROPERTIES,
  NATIVE_LISTING_PROPERTIES,
  SHARED_SYNC_PROPERTIES,
  UNIT_PROPERTIES,
  readTextValue,
  type PropertyValues,
  type ReadSpec,
} from '../../lib/hubspot/listing-properties'
import { DEVELOPMENT_OBJECT, LISTING_OBJECT } from '../../lib/hubspot/object-types'
import type { DevelopmentRecord, ListingRecord } from '../../lib/hubspot/records'

type JsonObject = Record<string, unknown>

export type FixtureFile = {
  fileId: string
  name: string
  extension: string | null
  hubspotType: string
  updatedAt: string
  recordIds: string[]
  noteText: string | null
  localName: string
  sourceUrl: string
}

export type ExpectedUnit = { label: string; interiorLevels: number; rooms: { name: string; size: string }[] }

export type Fixture = {
  input: BuildInput
  files: FixtureFile[]
  expected: Map<string, ExpectedUnit>
}

function expectObject(value: unknown, context: string): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${context} must be an object`)
  return value as JsonObject
}

function expectString(obj: JsonObject, key: string, context: string): string {
  const value = obj[key]
  if (typeof value !== 'string' || value.length === 0) throw new Error(`${context}.${key} must be a non-empty string`)
  return value
}

function expectArray(value: unknown, context: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${context} must be an array`)
  return value
}

function parseProperties<T extends Record<string, ReadSpec>>(specs: T, props: JsonObject, context: string): PropertyValues<T> {
  const values: Record<string, string | number | boolean | null> = {}
  for (const [name, spec] of Object.entries(specs)) {
    const raw = props[name]
    if (raw === undefined || raw === null) {
      values[name] = null
      continue
    }
    switch (spec.type) {
      case 'number':
        if (typeof raw !== 'number' || !Number.isFinite(raw)) throw new Error(`${context}.${name} must be a number`)
        values[name] = raw
        break
      case 'enumeration':
        if (typeof raw !== 'string' || !spec.options.some((option) => option.value === raw)) {
          throw new Error(`${context}.${name} must be one of ${spec.options.map((option) => option.value).join(', ')}`)
        }
        values[name] = raw
        break
      case 'datetime':
        if (typeof raw !== 'string' || Number.isNaN(Date.parse(raw))) throw new Error(`${context}.${name} must be a date string`)
        values[name] = raw
        break
      case 'string':
        if (typeof raw !== 'string') throw new Error(`${context}.${name} must be a string`)
        values[name] = readTextValue(spec, raw)
        break
      case 'bool':
        if (typeof raw !== 'boolean') throw new Error(`${context}.${name} must be true or false`)
        values[name] = raw
        break
    }
  }
  // Every key of `specs` was assigned above with a value checked against its spec (same approach as A2's records.ts).
  return values as PropertyValues<T>
}

function assertKnownKeys(props: JsonObject, specMaps: Record<string, ReadSpec>[], context: string): void {
  const known = new Set(specMaps.flatMap((specs) => Object.keys(specs)))
  for (const key of Object.keys(props)) {
    if (!known.has(key)) throw new Error(`${context}: unknown property "${key}"`)
  }
}

function envelope(raw: unknown, context: string): { id: string; createdAt: string; updatedAt: string; props: JsonObject } {
  const obj = expectObject(raw, context)
  const id = expectString(obj, 'id', context)
  if (!/^910\d{6}$/.test(id)) throw new Error(`${context}.id ${id}: fixture ids must start with 910 and have 9 digits`)
  return {
    id,
    createdAt: expectString(obj, 'createdAt', context),
    updatedAt: expectString(obj, 'updatedAt', context),
    props: expectObject(obj.properties, `${context}.properties`),
  }
}

function fixtureListing(raw: unknown, context: string): ListingRecord {
  const { id, createdAt, updatedAt, props } = envelope(raw, context)
  assertKnownKeys(props, [NATIVE_LISTING_PROPERTIES, SHARED_SYNC_PROPERTIES, UNIT_PROPERTIES, LISTING_COPY_PROPERTIES], context)
  return {
    kind: 'listing',
    objectTypeId: LISTING_OBJECT.objectTypeId,
    id,
    appUrl: `fixture://listing/${id}`,
    createdAt,
    updatedAt,
    missingDefinitions: [],
    native: parseProperties(NATIVE_LISTING_PROPERTIES, props, context),
    sync: parseProperties(SHARED_SYNC_PROPERTIES, props, context),
    unit: parseProperties(UNIT_PROPERTIES, props, context),
    // Website Copy: absent in a fixture means empty in HubSpot (Generate fills it).
    copy: parseProperties(LISTING_COPY_PROPERTIES, props, context),
  }
}

function fixtureDevelopment(raw: unknown, context: string): DevelopmentRecord {
  const { id, createdAt, updatedAt, props } = envelope(raw, context)
  assertKnownKeys(props, [NATIVE_DEVELOPMENT_PROPERTIES, SHARED_SYNC_PROPERTIES, BUILDING_PROPERTIES, DEVELOPMENT_COPY_PROPERTIES], context)
  return {
    kind: 'development',
    objectTypeId: DEVELOPMENT_OBJECT.objectTypeId,
    id,
    appUrl: `fixture://development/${id}`,
    createdAt,
    updatedAt,
    missingDefinitions: [],
    native: parseProperties(NATIVE_DEVELOPMENT_PROPERTIES, props, context),
    sync: parseProperties(SHARED_SYNC_PROPERTIES, props, context),
    building: parseProperties(BUILDING_PROPERTIES, props, context),
    copy: parseProperties(DEVELOPMENT_COPY_PROPERTIES, props, context),
  }
}

function parseFile(raw: unknown, context: string): FixtureFile {
  const obj = expectObject(raw, context)
  const extension = obj.extension
  if (extension !== null && typeof extension !== 'string') throw new Error(`${context}.extension must be a string or null`)
  const noteText = obj.noteText ?? null
  if (noteText !== null && typeof noteText !== 'string') throw new Error(`${context}.noteText must be a string`)
  const sourceUrl = expectString(obj, 'sourceUrl', context)
  if (!sourceUrl.startsWith('https://cdn.sanity.io/')) throw new Error(`${context}.sourceUrl must be a public cdn.sanity.io URL`)
  return {
    fileId: expectString(obj, 'fileId', context),
    name: expectString(obj, 'name', context),
    extension,
    hubspotType: expectString(obj, 'hubspotType', context),
    updatedAt: expectString(obj, 'updatedAt', context),
    recordIds: expectArray(obj.recordIds, `${context}.recordIds`).map((id, index) => {
      if (typeof id !== 'string') throw new Error(`${context}.recordIds[${index}] must be a string`)
      return id
    }),
    noteText,
    localName: expectString(obj, 'localName', context),
    sourceUrl,
  }
}

/** Optional `company` ({id, name, primary}) on a development fixture: the Project's developer company. */
function fixtureCompany(raw: unknown): DevelopmentCompany | null {
  if (raw === undefined || raw === null) return null
  const obj = expectObject(raw, 'company')
  const id = expectString(obj, 'id', 'company')
  if (!/^\d+$/.test(id)) throw new Error(`company.id ${id} must be numeric`)
  if (typeof obj.primary !== 'boolean') throw new Error('company.primary must be a boolean')
  return { id, name: expectString(obj, 'name', 'company'), primary: obj.primary }
}

export async function readFixtureJson(fixturePath: string): Promise<JsonObject> {
  return expectObject(JSON.parse(await readFile(fixturePath, 'utf8')), fixturePath)
}

export function fixtureFiles(json: JsonObject): FixtureFile[] {
  return expectArray(json.files, 'files').map((raw, index) => parseFile(raw, `files[${index}]`))
}

export function fixtureExpected(json: JsonObject): Map<string, ExpectedUnit> {
  const expected = new Map<string, ExpectedUnit>()
  if (json.expected === undefined) return expected
  for (const [id, raw] of Object.entries(expectObject(json.expected, 'expected'))) {
    const obj = expectObject(raw, `expected.${id}`)
    const levels = obj.interiorLevels
    if (typeof levels !== 'number') throw new Error(`expected.${id}.interiorLevels must be a number`)
    expected.set(id, {
      label: expectString(obj, 'label', `expected.${id}`),
      interiorLevels: levels,
      rooms: expectArray(obj.rooms, `expected.${id}.rooms`).map((room, index) => {
        const roomObj = expectObject(room, `expected.${id}.rooms[${index}]`)
        return {
          name: expectString(roomObj, 'name', `expected.${id}.rooms[${index}]`),
          size: expectString(roomObj, 'size', `expected.${id}.rooms[${index}]`),
        }
      }),
    })
  }
  return expected
}

function fixtureBundle(json: JsonObject): DevelopmentBundle | StandaloneBundle {
  const kind = json.kind
  const requested = { objectTypeId: '', id: '' }
  if (kind === 'development') {
    const development = fixtureDevelopment(json.development, 'development')
    const units = expectArray(json.units, 'units').map((raw, index) => fixtureListing(raw, `units[${index}]`))
    requested.objectTypeId = development.objectTypeId
    requested.id = development.id
    return { kind: 'development', requested, development, units, company: fixtureCompany(json.company) }
  }
  if (kind === 'standalone') {
    const listing = fixtureListing(json.listing, 'listing')
    requested.objectTypeId = listing.objectTypeId
    requested.id = listing.id
    return { kind: 'standalone', requested, listing, linkedListingIds: [] }
  }
  throw new Error(`fixture kind must be "development" or "standalone", got ${JSON.stringify(kind)}`)
}

function fixtureAttachment(file: FixtureFile, size: number, load: () => Promise<Uint8Array>): AttachmentFile {
  return {
    fileId: file.fileId,
    name: file.name,
    extension: file.extension,
    mimeType: mimeTypeForExtension(file.extension),
    size,
    updatedAt: file.updatedAt,
    classification: classifyAttachment({
      fileName: file.name,
      extension: file.extension,
      hubspotType: file.hubspotType,
      singleAttachmentNoteTexts: file.noteText ? [file.noteText] : [],
    }),
    recordIds: file.recordIds,
    load,
  }
}

/** Builds the BuildInput. `filesDir` holds the downloaded files (outside the repo). */
export async function loadFixture(fixturePath: string, filesDir: string): Promise<Fixture> {
  const json = await readFixtureJson(fixturePath)
  const files = fixtureFiles(json)
  const bundle = fixtureBundle(json)
  const attachments: AttachmentFile[] = []
  for (const file of files) {
    const localPath = path.join(filesDir, file.localName)
    const info = await stat(localPath).catch((error: unknown) => {
      throw new Error(`Fixture file ${localPath} is missing; run scripts/pipeline/fetch-fixture-files.ts first`, { cause: error })
    })
    attachments.push(fixtureAttachment(file, info.size, async () => new Uint8Array(await readFile(localPath))))
  }
  return { input: { bundle, attachments }, files, expected: fixtureExpected(json) }
}

/**
 * Metadata-only BuildInput for pure checks (fingerprints): no downloaded files needed. Sizes are 0 and `load()`
 * throws at once (not a rejected promise), so any code path that reads file bytes fails the check.
 */
export async function loadFixtureMetadata(fixturePath: string): Promise<BuildInput> {
  const json = await readFixtureJson(fixturePath)
  const attachments = fixtureFiles(json).map((file) =>
    fixtureAttachment(file, 0, () => {
      throw new Error(`File ${file.fileId} was loaded, but this fixture input is metadata only`)
    })
  )
  return { bundle: fixtureBundle(json), attachments }
}
