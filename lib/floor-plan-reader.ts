/**
 * Server-only: reads unit floor plan images with a vision model.
 *
 * Every model-specific detail (endpoint, model, prompt, reply parsing, error mapping) is in this file,
 * behind readFloorPlan(). Today it calls the dedicated Hermes "vision" profile
 * (HERMES_VISION_URL + HERMES_API_KEY), sending each plan as a base64 JPEG data URL
 * (the provider rejects plain image URLs).
 */

import { HermesError, hermesChatCompletion, type HermesContentPart, type HermesProfile } from '@/lib/hermes'
import { hermesProviderError, trimReply } from '@/lib/hermes-reply'
import {
  FloorPlanReadError,
  MAX_FLOOR_PLAN_IMAGES,
  parseFloorPlanReading,
  type FloorPlanReadResult,
} from '@/lib/floor-plan-reading'

const HERMES_VISION: HermesProfile = {
  urlEnv: 'HERMES_VISION_URL',
  model: 'vision',
  displayName: 'The Hermes vision model',
  // Agent runs have taken 60-75s; the route's maxDuration is 300s.
  timeoutMs: 240_000,
}
const CANNOT_READ = "The Hermes vision model couldn't read the floor plan image"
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

async function fetchImageDataUrl(image: FloorPlanImage, signal: AbortSignal): Promise<string> {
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
  return `data:image/jpeg;base64,${bytes.toString('base64')}`
}

const SYSTEM_PROMPT = `You read residential floor plan images for a Chicago real estate website.
Do not use any tools. Look only at the attached images and reply with ONE JSON object and nothing else: no prose, no markdown.

JSON shape (every key required, every value a string unless noted):
{
  "canReadImages": boolean,   // false if you cannot see a floor plan image
  "residenceType": "Duplex Residence",   // or "Simplex Residence", "Penthouse"...; "" if unclear
  "beds": "3",                // bedrooms; "" if unclear
  "baths": "3.5",             // full baths plus 0.5 per powder room; "" if unclear
  "levels": "two levels",     // "" for a single level
  "summary": "3 bed · 3.5 bath · two levels",   // "<beds> bed · <baths> bath", plus " · <levels>" when more than one level
  "interiorSqft": "2,450",    // only if printed on the plan, else ""
  "rooms": [{ "room": "Living / dining room", "size": "16′ × 20′" }],
  "notes": ""                 // anything you were unsure about
}

Rooms: every room or outdoor space with printed dimensions, in plan order (lower level to upper level, front to back), named in sentence case ("Primary bedroom", "Bedroom 2", "Rear terrace"). Skip closets, halls and rooms without dimensions.
Sizes: width × depth as printed, in feet with the prime ′ and times × characters, e.g. "16′ × 20′"; keep inches when printed, e.g. "11′4″ × 12′".
Never guess values that are not on the plans: use "" and explain in notes.`

/** Parses the model's text reply. Exported for tests. Throws FloorPlanReadError with the reply shown. */
export function parseFloorPlanReply(text: string): FloorPlanReadResult {
  const provider = hermesProviderError(text)
  if (provider) {
    if (provider.status === 429) {
      throw new FloorPlanReadError(`The Hermes vision model is rate limited right now. It replied: "${provider.message}"`, 429, 'rate_limited')
    }
    throw new FloorPlanReadError(`${CANNOT_READ}. The provider returned an error: "${provider.message}"`, 502, 'upstream_error')
  }

  // One JSON object, optionally wrapped in a single ```json fence.
  const fenced = /^```(?:json)?\s*\n([\s\S]*)\n```$/.exec(text.trim())
  const body = fenced ? fenced[1] : text.trim()
  let json: unknown
  try {
    json = JSON.parse(body)
  } catch {
    throw new FloorPlanReadError(`${CANNOT_READ}. It replied: "${trimReply(text) || '(empty reply)'}"`, 502, 'invalid_model_output')
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    throw new FloorPlanReadError(`${CANNOT_READ}. It replied: "${trimReply(text)}"`, 502, 'invalid_model_output')
  }

  const { canReadImages, error, ...reading } = json as Record<string, unknown>
  if (error !== undefined) {
    throw new FloorPlanReadError(`${CANNOT_READ}. It replied: ${trimReply(JSON.stringify(error))}`, 422, 'model_cannot_read')
  }
  if (typeof canReadImages !== 'boolean') {
    throw new FloorPlanReadError(`${CANNOT_READ}. Its answer was missing "canReadImages": "${trimReply(text)}"`, 502, 'invalid_model_output')
  }
  if (!canReadImages) {
    const notes = typeof reading.notes === 'string' && reading.notes.trim() ? reading.notes.trim() : 'no reason given'
    throw new FloorPlanReadError(`${CANNOT_READ}: ${trimReply(notes)}`, 422, 'model_cannot_read')
  }
  try {
    return parseFloorPlanReading(reading)
  } catch (problem) {
    throw new FloorPlanReadError(
      `${CANNOT_READ}: ${problem instanceof Error ? problem.message : String(problem)}. It replied: "${trimReply(text, 300)}"`,
      502,
      'invalid_model_output'
    )
  }
}

/** Text content of a non-streaming chat completion. */
function replyText(json: unknown): string {
  if (typeof json !== 'object' || json === null || !('choices' in json) || !Array.isArray(json.choices)) {
    throw new FloorPlanReadError(`${CANNOT_READ}: the response had no choices`, 502, 'invalid_model_output')
  }
  const choice: unknown = json.choices[0]
  const message = typeof choice === 'object' && choice !== null && 'message' in choice ? choice.message : null
  const content = typeof message === 'object' && message !== null && 'content' in message ? message.content : null
  if (typeof content !== 'string') throw new FloorPlanReadError(`${CANNOT_READ}: the response had no text`, 502, 'invalid_model_output')
  return content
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
}): Promise<FloorPlanReadResult> {
  const { images, signal } = input
  if (images.length === 0) throw new FloorPlanReadError('The unit has no floor plan image', 400, 'bad_request')
  if (images.length > MAX_FLOOR_PLAN_IMAGES) {
    throw new FloorPlanReadError(`At most ${MAX_FLOOR_PLAN_IMAGES} floor plan images can be read at once`, 400, 'bad_request')
  }

  const dataUrls = await Promise.all(images.map((image) => fetchImageDataUrl(image, signal)))
  const content: HermesContentPart[] = [
    {
      type: 'text',
      text: `Read this unit's floor plan${images.length > 1 ? `s (${images.length} images, labelled below)` : ''}. Reply with the JSON object only.`,
    },
    ...images.flatMap((image, i): HermesContentPart[] => [
      { type: 'text', text: `Image ${i + 1}: ${image.label}` },
      { type: 'image_url', image_url: { url: dataUrls[i] } },
    ]),
  ]

  let res: Response
  try {
    res = await hermesChatCompletion(HERMES_VISION, {
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content },
      ],
      // Unique per request so no conversation history carries over between reads.
      sessionKey: `floorplan:${input.listingId}:${input.unitKey}:${Date.now()}`,
      stream: false,
      signal,
    })
  } catch (error) {
    if (error instanceof HermesError) throw new FloorPlanReadError(error.message, error.status, error.code)
    throw error
  }

  let json: unknown
  try {
    json = await res.json()
  } catch {
    throw new FloorPlanReadError(`${CANNOT_READ}: the response was not JSON`, 502, 'invalid_model_output')
  }
  return parseFloorPlanReply(replyText(json))
}
