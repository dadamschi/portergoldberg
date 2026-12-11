import { NextRequest, NextResponse } from 'next/server'
import { requireClientToolsSession } from '@/lib/auth/require-session'
import { HERMES_INTERVIEW, HermesError, hermesChatCompletion } from '@/lib/hermes'
import { buildInterviewSystemPrompt } from '@/lib/listing-interview'
import { parseListingSnapshot, type ListingSnapshot } from '@/lib/listing-patch'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const MAX_MESSAGE_LENGTH = 4000
const MAX_BODY_BYTES = 256 * 1024

function errorJson(error: string, code: string, status: number, headers?: HeadersInit) {
  return NextResponse.json({ error, code }, { status, headers })
}

/**
 * Listing interview assistant. Body: { currentListing, message }.
 * Streams the Hermes chat completion (OpenAI-style SSE) straight back to the editor.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireClientToolsSession()
  } catch {
    return errorJson('Unauthorized', 'unauthorized', 401)
  }

  const { id } = await params
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return errorJson('Invalid listing id', 'bad_request', 400)

  const text = await request.text()
  if (text.length > MAX_BODY_BYTES) return errorJson('Request is too large', 'bad_request', 413)
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return errorJson('Body must be JSON', 'bad_request', 400)
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return errorJson('Body must be an object', 'bad_request', 400)
  const extra = Object.keys(body).filter((k) => k !== 'currentListing' && k !== 'message')
  if (extra.length > 0) return errorJson(`Unknown body keys: ${extra.join(', ')}`, 'bad_request', 400)

  const message = 'message' in body ? body.message : undefined
  if (typeof message !== 'string' || message.trim() === '') return errorJson('message must be a non-empty string', 'bad_request', 400)
  if (message.length > MAX_MESSAGE_LENGTH) return errorJson(`message must be at most ${MAX_MESSAGE_LENGTH} characters`, 'bad_request', 400)

  let snapshot: ListingSnapshot
  try {
    snapshot = parseListingSnapshot('currentListing' in body ? body.currentListing : undefined)
  } catch (error) {
    return errorJson(error instanceof Error ? error.message : 'Invalid currentListing', 'bad_request', 400)
  }

  try {
    const upstream = await hermesChatCompletion(HERMES_INTERVIEW, {
      messages: [
        { role: 'system', content: buildInterviewSystemPrompt(snapshot) },
        { role: 'user', content: message.trim() },
      ],
      sessionKey: `listing:${id}`,
      stream: true,
      signal: request.signal,
    })
    if (!upstream.body) return errorJson('The interview assistant sent an empty response', 'upstream_error', 502)
    return new Response(upstream.body, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
      },
    })
  } catch (error) {
    if (error instanceof HermesError) {
      console.error(`Listing interview failed (${error.code}):`, error.message)
      return errorJson(error.message, error.code, error.status, error.retryAfter ? { 'Retry-After': error.retryAfter } : undefined)
    }
    if (request.signal.aborted) return errorJson('Request cancelled', 'cancelled', 499)
    throw error
  }
}
