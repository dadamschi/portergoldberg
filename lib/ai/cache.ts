/**
 * Cache for model answers (floor plan readings, copy, alt text), keyed on sha256 of the model, the
 * prompt version and every input. Same inputs give the same answer, so reruns are idempotent and free;
 * changed facts or new revision notes change the key and trigger a new call.
 *
 * - Sanity cache (default, used by the sync engine): private `aiCache.<sha>` docs in the target dataset.
 *   Dotted ids are never returned to unauthenticated requests. No writes in dry-run mode.
 * - File cache (CLI only, explicit `--cache-dir`): one JSON file per key.
 * - Layered: reads every layer; the first hit wins and is written to each layer that lacks it.
 */

import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { SanityClient } from '@sanity/client'
import type { z } from 'zod'
import type { UsageLedger } from './gateway'

export type CacheRecord = {
  kind: string
  model: string
  promptVersion: string
  purpose: string
  value: unknown
}

export interface AiCache {
  readonly label: string
  /** The stored record, or undefined on a miss. */
  get(key: string): Promise<CacheRecord | undefined>
  set(key: string, record: CacheRecord): Promise<void>
  /** Writes skipped because of dry-run mode. */
  readonly skippedWrites: number
}

type Json = string | number | boolean | null | Json[] | { [key: string]: Json }

function canonical(value: unknown): Json {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`Cannot hash non-finite number ${value}`)
    return value
  }
  if (value instanceof Uint8Array) return `sha256:${createHash('sha256').update(value).digest('hex')}`
  if (Array.isArray(value)) return value.map(canonical)
  if (typeof value === 'object') {
    const out: { [key: string]: Json } = {}
    for (const key of Object.keys(value).sort()) {
      const item = (value as Record<string, unknown>)[key]
      if (item === undefined) continue
      out[key] = canonical(item)
    }
    return out
  }
  throw new Error(`Cannot hash a ${typeof value} in a cache key`)
}

export function cacheKey(parts: { kind: string; model: string; promptVersion: string; inputs: unknown }): string {
  return createHash('sha256').update(JSON.stringify(canonical(parts))).digest('hex')
}

export function sha256Short(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 12)
}

// ---------------------------------------------------------------------------------------------
// Implementations
// ---------------------------------------------------------------------------------------------

const AI_CACHE_TYPE = 'aiCache'

type AiCacheDoc = {
  _id: string
  _type: typeof AI_CACHE_TYPE
  kind: string
  model: string
  promptVersion: string
  purpose: string
  createdAt: string
  valueJson: string
}

export function createSanityAiCache(client: SanityClient, options: { dryRun: boolean }): AiCache {
  let skippedWrites = 0
  return {
    label: `sanity:${client.config().dataset}`,
    get skippedWrites() {
      return skippedWrites
    },
    async get(key) {
      const doc = await client.getDocument<AiCacheDoc>(`${AI_CACHE_TYPE}.${key}`)
      if (!doc) return undefined
      if (doc._type !== AI_CACHE_TYPE || typeof doc.valueJson !== 'string') {
        throw new Error(`Sanity doc ${doc._id} is not an ${AI_CACHE_TYPE} document`)
      }
      const value: unknown = JSON.parse(doc.valueJson)
      return { kind: doc.kind, model: doc.model, promptVersion: doc.promptVersion, purpose: doc.purpose, value }
    },
    async set(key, record) {
      if (options.dryRun) {
        skippedWrites++
        return
      }
      const doc: AiCacheDoc = {
        _id: `${AI_CACHE_TYPE}.${key}`,
        _type: AI_CACHE_TYPE,
        kind: record.kind,
        model: record.model,
        promptVersion: record.promptVersion,
        purpose: record.purpose,
        createdAt: new Date().toISOString(),
        valueJson: JSON.stringify(record.value),
      }
      await client.createOrReplace(doc)
    },
  }
}

export function createFileAiCache(dir: string): AiCache {
  const fileFor = (key: string) => path.join(dir, `${key}.json`)
  return {
    label: `file:${dir}`,
    skippedWrites: 0,
    async get(key) {
      let text: string
      try {
        text = await readFile(fileFor(key), 'utf8')
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined
        throw error
      }
      const parsed: unknown = JSON.parse(text)
      if (
        typeof parsed !== 'object' ||
        parsed === null ||
        !('value' in parsed) ||
        !('kind' in parsed && typeof parsed.kind === 'string') ||
        !('model' in parsed && typeof parsed.model === 'string') ||
        !('promptVersion' in parsed && typeof parsed.promptVersion === 'string') ||
        !('purpose' in parsed && typeof parsed.purpose === 'string')
      ) {
        throw new Error(`Cache file ${fileFor(key)} is not a cache record`)
      }
      return {
        kind: parsed.kind,
        model: parsed.model,
        promptVersion: parsed.promptVersion,
        purpose: parsed.purpose,
        value: parsed.value,
      }
    },
    async set(key, record) {
      await mkdir(dir, { recursive: true })
      await writeFile(fileFor(key), JSON.stringify({ ...record, createdAt: new Date().toISOString() }, null, 2))
    },
  }
}

export function createLayeredAiCache(layers: AiCache[]): AiCache {
  if (layers.length === 0) throw new Error('createLayeredAiCache needs at least one layer')
  return {
    label: layers.map((layer) => layer.label).join(' > '),
    get skippedWrites() {
      return layers.reduce((sum, layer) => sum + layer.skippedWrites, 0)
    },
    async get(key) {
      // Every layer is read so a hit in one layer is copied to each layer that lacks it.
      let hit: CacheRecord | undefined
      const missed: AiCache[] = []
      for (const layer of layers) {
        const record = await layer.get(key)
        if (record === undefined) missed.push(layer)
        else hit ??= record
      }
      if (hit !== undefined) for (const miss of missed) await miss.set(key, hit)
      return hit
    },
    async set(key, record) {
      for (const layer of layers) await layer.set(key, record)
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Cached model call
// ---------------------------------------------------------------------------------------------

export async function cachedModelCall<S extends z.ZodType>(args: {
  cache: AiCache
  ledger: UsageLedger
  kind: string
  purpose: string
  model: string
  promptVersion: string
  inputs: unknown
  schema: S
  call: () => Promise<z.infer<S>>
}): Promise<z.infer<S>> {
  const key = cacheKey({ kind: args.kind, model: args.model, promptVersion: args.promptVersion, inputs: args.inputs })
  const hit = await args.cache.get(key)
  if (hit !== undefined) {
    const parsed = args.schema.safeParse(hit.value)
    if (!parsed.success) {
      throw new Error(
        `Cached ${args.kind} answer ${key} no longer matches its schema. Bump the prompt version for "${args.kind}". ` +
          parsed.error.message
      )
    }
    args.ledger.add({
      purpose: args.purpose,
      model: args.model,
      cached: true,
      inputTokens: null,
      outputTokens: null,
      costUsd: null,
      durationMs: 0,
      waitedMs: 0,
    })
    return parsed.data
  }
  const value = await args.call()
  await args.cache.set(key, {
    kind: args.kind,
    model: args.model,
    promptVersion: args.promptVersion,
    purpose: args.purpose,
    value,
  })
  return value
}
