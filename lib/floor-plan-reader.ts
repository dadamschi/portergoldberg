/**
 * Server-only: reads unit floor plan images with a vision model.
 *
 * Every model-specific detail (model, prompt, reply parsing, error mapping) is in this file, behind
 * readFloorPlan(). It calls Gemini Flash through the Vercel AI Gateway with the AI SDK. Auth: Vercel OIDC
 * on deployments; AI_GATEWAY_API_KEY for local development.
 * (The Hermes vision profile was tried first: 76-133s per plan, 3-4 of 11 sizes right, and Cloudflare 524s.)
 */

import { generateText, jsonSchema, NoObjectGeneratedError, Output } from 'ai'
import { trimReply } from '@/lib/hermes-reply'
import {
  FloorPlanReadError,
  MAX_FLOOR_PLAN_IMAGES,
  parseFloorPlanReading,
  type FloorPlanReadResult,
  type FloorPlanUsage,
} from '@/lib/floor-plan-reading'

/** Must be an id from https://ai-gateway.vercel.sh/v1/models with the "vision" and "structured-output" tags. */
const MODEL = 'google/gemini-2.5-flash'
/** USD per token from the Gateway model list (2026-12-08), used only to show an estimate. */
const PRICE_PER_INPUT_TOKEN = 0.0000003
const PRICE_PER_OUTPUT_TOKEN = 0.0000025
const TIMEOUT_MS = 120_000
const CANNOT_READ = "Gemini couldn't read the floor plan"
const IMAGE_WIDTH = 2000
const MAX_IMAGE_BYTES = 8 * 1024 * 1024

export type FloorPlanImage = { assetId: string; label: string }

const SANITY_IMAGE_ASSET_ID = /^image-([A-Za-z0-9]+)-(\d+x\d+)-([a-z0-9]+)$/

/** CDN URL for a Sanity image asset id, scaled down (never up, fit=max) to IMAGE_WIDTH and re-encoded as JPEG. */
export function floorPlanImageUrl(assetId: string): string {
  const match = SANITY_IMAGE_ASSET_ID.exec(assetId)
  if (!match) throw new FloorPlanReadError(`"${assetId}" is not a Sanity image asset id`, 400, 'bad_request')
  const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID
  if (!projectId) throw new FloorPlanReadError('NEXT_PUBLIC_SANITY_PROJECT_ID is not configured', 500, 'not_configured')
  const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET || 'production'
  const [, hash, dims, ext] = match
  return `https://cdn.sanity.io/images/${projectId}/${dataset}/${hash}-${dims}.${ext}?fit=max&w=${IMAGE_WIDTH}&fm=jpg&q=85`
}

async function fetchImage(image: FloorPlanImage, signal: AbortSignal): Promise<Buffer> {
  let res: Response
  try {
    res = await fetch(floorPlanImageUrl(image.assetId), { signal })
  } catch (error) {
    if (error instanceof FloorPlanReadError) throw error
    throw new FloorPlanReadError(
      `Could not download the "${image.label}" floor plan from Sanity: ${error instanceof Error ? error.message : String(error)}`,
      502,
      'image_fetch_failed'
    )
  }
  if (!res.ok) {
    throw new FloorPlanReadError(`Could not download the "${image.label}" floor plan from Sanity (HTTP ${res.status})`, 502, 'image_fetch_failed')
  }
  const type = res.headers.get('content-type') ?? ''
  if (!type.startsWith('image/jpeg')) {
    throw new FloorPlanReadError(`Sanity returned "${type}" instead of a JPEG for the "${image.label}" floor plan`, 502, 'image_fetch_failed')
  }
  const bytes = Buffer.from(await res.arrayBuffer())
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new FloorPlanReadError(`The "${image.label}" floor plan image is ${bytes.byteLength} bytes, which is not usable`, 502, 'image_fetch_failed')
  }
  return bytes
}

const SYSTEM_PROMPT = `You read residential floor plan images for a Chicago real estate website.
Look only at the attached images. Read every printed label and dimension carefully; small digits are easy to misread, so check each one.

JSON shape (every key required, every value a string unless noted):
{
  "canReadImages": boolean,   // false if you cannot see a floor plan image
  "residenceType": "Duplex Residence",   // or "Simplex Residence", "Penthouse"...; "" if unclear
  "beds": "3",                // bedrooms; "" if unclear
  "baths": "3.5",             // full baths plus 0.5 per powder room; "" if unclear
  "drawings": [{ "name": "Lower level", "kind": "interior" }, { "name": "Garage roof deck", "kind": "outdoor" }],   // every separate drawing on the sheet(s)
  "interiorSqft": "2,450",    // only if printed on the plan, else ""
  "rooms": [{ "room": "Living / dining room", "size": "16′ × 20′" }],
  "notes": ""                 // anything you were unsure about
}

Rooms: every room or outdoor space with printed dimensions, in plan order (lower level to upper level, front to back), named in sentence case ("Primary bedroom", "Bedroom 2", "Rear terrace"). Skip closets, halls and rooms without dimensions.
Sizes: width × depth as printed, in feet with the prime ′ and times × characters, e.g. "16′ × 20′"; keep inches when printed, e.g. "11′4″ × 12′".
Drawings: list every separate drawing on the sheet(s). "kind" is "interior" for a floor of the unit's enclosed living space, "outdoor" for anything else: garage roof decks, private roof decks (including their small stair or bar enclosures), rooftop terraces, terraces, balconies, patios, yards and garages. A plan sheet often shows a roof deck as its own drawing beside the unit's floor(s); that is "outdoor".
Never guess values that are not on the plans: use "" and explain in notes.`

const STRING = { type: 'string' } as const
const READING_SCHEMA = jsonSchema<Record<string, unknown>>({
  type: 'object',
  properties: {
    canReadImages: { type: 'boolean' },
    residenceType: STRING,
    beds: STRING,
    baths: STRING,
    drawings: {
      type: 'array',
      items: {
        type: 'object',
        properties: { name: STRING, kind: { type: 'string', enum: ['interior', 'outdoor'] } },
        required: ['name', 'kind'],
      },
    },
    interiorSqft: STRING,
    rooms: {
      type: 'array',
      items: { type: 'object', properties: { room: STRING, size: STRING }, required: ['room', 'size'] },
    },
    notes: STRING,
  },
  required: ['canReadImages', 'residenceType', 'beds', 'baths', 'drawings', 'interiorSqft', 'rooms', 'notes'],
})

/** Validates the model's structured output. Exported for tests. Throws FloorPlanReadError with the output shown. */
const LEVEL_WORDS = ['', '', 'two levels', 'three levels', 'four levels', 'five levels']

/**
 * "levels" is counted here from the drawings the model classified, not taken from the model: models count a
 * roof deck drawn beside the unit as a level. Only interior floors count.
 */
export function levelsFromDrawings(drawings: unknown): string {
  if (!Array.isArray(drawings) || drawings.length === 0) throw new Error('"drawings" is empty')
  const interior = drawings.filter((d) => {
    if (typeof d !== 'object' || d === null || !('kind' in d) || (d.kind !== 'interior' && d.kind !== 'outdoor')) {
      throw new Error('every drawing needs a "kind" of "interior" or "outdoor"')
    }
    return d.kind === 'interior'
  }).length
  if (interior === 0) throw new Error('no drawing was marked as an interior floor')
  if (interior >= LEVEL_WORDS.length) throw new Error(`${interior} interior floors is more than expected`)
  return LEVEL_WORDS[interior]
}

export function parseFloorPlanOutput(output: Record<string, unknown>): FloorPlanReadResult {
  const { canReadImages, drawings, ...rest } = output
  if (canReadImages === false) {
    const notes = typeof rest.notes === 'string' && rest.notes.trim() ? rest.notes.trim() : 'no reason given'
    throw new FloorPlanReadError(`${CANNOT_READ}: ${trimReply(notes)}`, 422, 'model_cannot_read')
  }
  try {
    return parseFloorPlanReading({ ...rest, levels: levelsFromDrawings(drawings) })
  } catch (problem) {
    throw new FloorPlanReadError(
      `${CANNOT_READ}: ${problem instanceof Error ? problem.message : String(problem)}. It replied: "${trimReply(JSON.stringify(output), 300)}"`,
      502,
      'invalid_model_output'
    )
  }
}

function statusOf(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  if ('statusCode' in error && typeof error.statusCode === 'number') return error.statusCode
  if ('status' in error && typeof error.status === 'number') return error.status
  return undefined
}

function toReadError(error: unknown, signal: AbortSignal): FloorPlanReadError {
  if (error instanceof FloorPlanReadError) return error
  const message = error instanceof Error ? error.message : String(error)
  if (NoObjectGeneratedError.isInstance(error)) {
    return new FloorPlanReadError(`${CANNOT_READ}: it did not return a reading. It replied: "${trimReply(error.text ?? '')}"`, 502, 'invalid_model_output')
  }
  if (signal.aborted) return new FloorPlanReadError(`${CANNOT_READ}: it took longer than ${TIMEOUT_MS / 1000}s`, 504, 'upstream_unavailable')
  const status = statusOf(error)
  if (status === 401 || status === 403 || /authenticat|api key|oidc/i.test(message)) {
    return new FloorPlanReadError(
      `The Vercel AI Gateway rejected the request (${message}). Deployments use Vercel OIDC; locally set AI_GATEWAY_API_KEY.`,
      500,
      'not_configured'
    )
  }
  if (status === 429) return new FloorPlanReadError(`The AI Gateway is rate limiting requests: ${message}`, 429, 'rate_limited')
  if (status === 402) return new FloorPlanReadError(`The AI Gateway has no credits left: ${message}`, 502, 'upstream_error')
  return new FloorPlanReadError(`${CANNOT_READ}: ${message}`, 502, 'upstream_error')
}

/**
 * Reads a unit's floor plans (main plan first, then the extra plans with their labels).
 * Throws FloorPlanReadError for every failure; never returns a partial or guessed reading.
 */
export async function readFloorPlan(input: {
  listingId: string
  unitKey: string
  images: FloorPlanImage[]
  signal: AbortSignal
}): Promise<FloorPlanReadResult & { usage: FloorPlanUsage }> {
  const { images } = input
  if (images.length === 0) throw new FloorPlanReadError('The unit has no floor plan image', 400, 'bad_request')
  if (images.length > MAX_FLOOR_PLAN_IMAGES) {
    throw new FloorPlanReadError(`At most ${MAX_FLOOR_PLAN_IMAGES} floor plan images can be read at once`, 400, 'bad_request')
  }
  const signal = AbortSignal.any([input.signal, AbortSignal.timeout(TIMEOUT_MS)])
  const started = Date.now()

  try {
    const bytes = await Promise.all(images.map((image) => fetchImage(image, signal)))
    const result = await generateText({
      model: MODEL,
      system: SYSTEM_PROMPT,
      output: Output.object({ schema: READING_SCHEMA }),
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `Read this unit's floor plan${images.length > 1 ? `s (${images.length} images, labelled below)` : ''}.`,
            },
            ...images.flatMap((image, i) => [
              { type: 'text' as const, text: `Image ${i + 1}: ${image.label}` },
              { type: 'file' as const, mediaType: 'image/jpeg', data: bytes[i] },
            ]),
          ],
        },
      ],
      abortSignal: signal,
      providerOptions: { gateway: { tags: ['floor-plan-reader'] } },
    })

    const inputTokens = result.usage.inputTokens ?? 0
    const outputTokens = result.usage.outputTokens ?? 0
    const usage: FloorPlanUsage = {
      model: MODEL,
      seconds: Math.round((Date.now() - started) / 100) / 10,
      inputTokens,
      outputTokens,
      estimatedCostUsd: inputTokens * PRICE_PER_INPUT_TOKEN + outputTokens * PRICE_PER_OUTPUT_TOKEN,
    }
    console.info(`Floor plan read (${input.listingId}/${input.unitKey}):`, JSON.stringify(usage), JSON.stringify(result.providerMetadata?.gateway ?? {}))
    return { ...parseFloorPlanOutput(result.output), usage }
  } catch (error) {
    throw toReadError(error, signal)
  }
}
