/**
 * Server-only client for the self-hosted Hermes Agent API (OpenAI-compatible). Each Hermes profile has
 * its own base URL; all share HERMES_API_KEY. Never import this from client components.
 */

export type HermesErrorCode =
  | 'not_configured'
  | 'rate_limited'
  | 'upstream_unavailable'
  | 'upstream_timeout'
  | 'upstream_unreachable'
  | 'upstream_error'

export class HermesError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: HermesErrorCode,
    readonly retryAfter: string | null = null
  ) {
    super(message)
    this.name = 'HermesError'
  }
}

export type HermesProfile = {
  /** Env var holding the profile's base URL, e.g. https://hermes-api.example.com/p/interview */
  urlEnv: 'HERMES_API_URL'
  model: string
  /** For error messages, e.g. "The interview assistant" */
  displayName: string
  /** Wait for the response headers (streaming) or the whole response (non-streaming). */
  timeoutMs: number
}

export const HERMES_INTERVIEW: HermesProfile = {
  urlEnv: 'HERMES_API_URL',
  model: 'interview',
  displayName: 'The interview assistant',
  timeoutMs: 90_000,
}

export function getHermesConfig(profile: HermesProfile): { url: string; apiKey: string } {
  const url = process.env[profile.urlEnv]
  const apiKey = process.env.HERMES_API_KEY
  if (!url) throw new HermesError(`${profile.displayName} is not configured: ${profile.urlEnv} is missing.`, 500, 'not_configured')
  if (!apiKey) throw new HermesError(`${profile.displayName} is not configured: HERMES_API_KEY is missing.`, 500, 'not_configured')
  if (!/^https?:\/\//.test(url)) throw new HermesError(`${profile.urlEnv} must start with http:// or https://`, 500, 'not_configured')
  // Accept the profile base with or without a trailing /v1 (".../p/interview" or ".../p/interview/v1").
  return { url: url.replace(/\/+$/, '').replace(/\/v1$/, ''), apiKey }
}

export type HermesContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }
export type HermesMessage = { role: 'system' | 'user'; content: string | HermesContentPart[] }

/**
 * POSTs a chat completion. Hermes keeps conversation history server-side under `sessionKey`, so
 * callers send only the system prompt and the new user message. Returns the OK response (an SSE
 * stream when `stream` is true); throws HermesError for every HTTP or network failure.
 *
 * Note: Hermes reports provider failures as HTTP 200 with a plain-text assistant message
 * ("... Provider said: HTTP 422 ..."); see lib/hermes-reply.ts.
 */
export async function hermesChatCompletion(
  profile: HermesProfile,
  input: { messages: HermesMessage[]; sessionKey: string; stream: boolean; signal: AbortSignal }
): Promise<Response> {
  const { url, apiKey } = getHermesConfig(profile)
  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(), profile.timeoutMs)

  let res: Response
  try {
    res = await fetch(`${url}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: input.stream ? 'text/event-stream' : 'application/json',
        'X-Hermes-Session-Key': input.sessionKey,
      },
      body: JSON.stringify({ model: profile.model, stream: input.stream, messages: input.messages }),
      signal: AbortSignal.any([input.signal, timeout.signal]),
      cache: 'no-store',
    })
  } catch (error) {
    if (timeout.signal.aborted) {
      throw new HermesError(`${profile.displayName} took too long to answer. Try again.`, 504, 'upstream_timeout')
    }
    if (input.signal.aborted) throw error
    const cause = error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : ''
    throw new HermesError(`Could not reach ${profile.displayName.replace(/^The /, 'the ')}${cause}.`, 502, 'upstream_unreachable')
  } finally {
    clearTimeout(timer)
  }

  if (res.ok) return res

  const detail = (await res.text().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 300)
  if (res.status === 429) {
    throw new HermesError(
      `${profile.displayName} is rate limited right now (free-tier model limits). Wait a minute and try again.`,
      429,
      'rate_limited',
      res.headers.get('retry-after')
    )
  }
  if (res.status === 502 || res.status === 503 || res.status === 504) {
    throw new HermesError(`${profile.displayName} is unavailable right now (HTTP ${res.status}). Try again shortly.`, res.status, 'upstream_unavailable')
  }
  throw new HermesError(`${profile.displayName} returned HTTP ${res.status}${detail ? `: ${detail}` : ''}`, 502, 'upstream_error')
}
