/**
 * Vercel AI Gateway access for the listings pipeline: model ids, one structured-output call helper,
 * usage/cost accounting and AiError. Auth comes from AI_GATEWAY_API_KEY or the Vercel OIDC token
 * (deployments; locally `vercel env pull`), resolved by the `ai` package itself.
 */

import { APICallError, generateText, NoObjectGeneratedError, Output, RetryError, type UserContent } from 'ai'
import type { z } from 'zod'

/** Free Gateway tier until rollout (user decision 2026-12-13): no model bake-off yet. */
export const FLOORPLAN_MODEL = 'google/gemini-2.5-flash'
export const COPY_MODEL = 'google/gemini-2.5-flash'
export const ALT_MODEL = 'google/gemini-2.5-flash'

export const GATEWAY_TAG = 'hubspot-pipeline'

export type AiErrorCode =
  | 'gateway_auth'
  | 'model_timeout'
  | 'rate_limited'
  | 'model_call_failed'
  | 'invalid_model_output'
  | 'floorplan_unreadable'
  | 'invented_facts'
  | 'file_too_large'
  | 'unsupported_file'

/** Every failure inside lib/ai that is not an input problem. `status` is an HTTP-style hint for route handlers. */
export class AiError extends Error {
  readonly code: AiErrorCode
  readonly status: number

  constructor(code: AiErrorCode, message: string, options: { status?: number; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'AiError'
    this.code = code
    this.status = options.status ?? 502
  }
}

// ---------------------------------------------------------------------------------------------
// Usage
// ---------------------------------------------------------------------------------------------

export type CallUsage = {
  purpose: string
  model: string
  /** True when the answer came from the AI cache (no model call, no tokens). */
  cached: boolean
  inputTokens: number | null
  outputTokens: number | null
  /** Cost reported by the Gateway in USD, or null when it did not report one. */
  costUsd: number | null
  durationMs: number
  /** Time spent waiting for the rate limiter (included in durationMs). */
  waitedMs: number
}

export type UsageTotals = {
  modelCalls: number
  cachedAnswers: number
  inputTokens: number
  outputTokens: number
  /** Sum of Gateway-reported costs; calls without a reported cost are counted in `callsWithoutCost`. */
  costUsd: number
  callsWithoutCost: number
}

export class UsageLedger {
  readonly calls: CallUsage[] = []

  add(call: CallUsage): void {
    this.calls.push(call)
  }

  totals(): UsageTotals {
    const live = this.calls.filter((call) => !call.cached)
    return {
      modelCalls: live.length,
      cachedAnswers: this.calls.length - live.length,
      inputTokens: live.reduce((sum, call) => sum + (call.inputTokens ?? 0), 0),
      outputTokens: live.reduce((sum, call) => sum + (call.outputTokens ?? 0), 0),
      costUsd: live.reduce((sum, call) => sum + (call.costUsd ?? 0), 0),
      callsWithoutCost: live.filter((call) => call.costUsd === null).length,
    }
  }
}

function gatewayCost(providerMetadata: unknown): number | null {
  if (typeof providerMetadata !== 'object' || providerMetadata === null) return null
  const gateway = (providerMetadata as Record<string, unknown>).gateway
  if (typeof gateway !== 'object' || gateway === null) return null
  const cost = (gateway as Record<string, unknown>).cost
  if (typeof cost === 'number' && Number.isFinite(cost)) return cost
  if (typeof cost === 'string' && cost.trim() !== '' && Number.isFinite(Number(cost))) return Number(cost)
  return null
}

// ---------------------------------------------------------------------------------------------
// Structured call
// ---------------------------------------------------------------------------------------------

export type StructuredCall<S extends z.ZodType> = {
  /** Short label for logs, usage and Gateway tags, e.g. "floorplan:listing-hs-123". */
  purpose: string
  model: string
  instructions: string
  content: UserContent
  schema: S
  timeoutMs: number
  ledger: UsageLedger
}

function describeError(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error)
}

// ---------------------------------------------------------------------------------------------
// Rate limiting
// ---------------------------------------------------------------------------------------------

/**
 * Free Gateway tier: google/gemini-2.5-flash accepts 5 requests per minute (429 beyond that). Calls are
 * spaced client-side to stay under it. Raise this when the Gateway tier changes.
 */
export const MODEL_REQUESTS_PER_MINUTE = 5
const RATE_WINDOW_MS = 60_000
/** The Gateway's 429 says "Retry after 60s". */
const RATE_LIMIT_WAIT_MS = 61_000
const MAX_RATE_LIMIT_WAITS = 2

const recentStarts: number[] = []

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Sliding window over call starts in this process. Returns the time spent waiting. */
async function acquireModelSlot(): Promise<number> {
  const requested = Date.now()
  for (;;) {
    const now = Date.now()
    while (recentStarts.length > 0 && now - recentStarts[0] >= RATE_WINDOW_MS) recentStarts.shift()
    if (recentStarts.length < MODEL_REQUESTS_PER_MINUTE) {
      recentStarts.push(now)
      return now - requested
    }
    await sleep(recentStarts[0] + RATE_WINDOW_MS - now + 50)
  }
}

function isRateLimitError(error: unknown): boolean {
  if (RetryError.isInstance(error)) return isRateLimitError(error.lastError)
  if (error instanceof Error && error.name === 'GatewayRateLimitError') return true
  return APICallError.isInstance(error) && error.statusCode === 429
}

// ---------------------------------------------------------------------------------------------
// Structured call
// ---------------------------------------------------------------------------------------------

/**
 * One model call with a Zod-validated object output. Anything that is not a valid object throws AiError:
 * no retries on invalid output, no partial results. The only retry follows a Gateway rate-limit answer
 * (429), after the minute it asks for; SDK auto-retries are off so they cannot bypass the limiter.
 */
export async function generateStructured<S extends z.ZodType>(call: StructuredCall<S>): Promise<z.infer<S>> {
  const started = Date.now()
  let waitedMs = 0
  for (let attempt = 0; ; attempt++) {
    waitedMs += await acquireModelSlot()
    try {
      const result = await generateText({
        model: call.model,
        instructions: call.instructions,
        messages: [{ role: 'user', content: call.content }],
        output: Output.object({ schema: call.schema }),
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(call.timeoutMs),
        providerOptions: { gateway: { tags: [GATEWAY_TAG, call.purpose.split(':')[0]] } },
      })
      // The SDK validated the object already; parsing again gives the caller the schema's static type.
      const output: z.infer<S> = call.schema.parse(result.output)
      call.ledger.add({
        purpose: call.purpose,
        model: call.model,
        cached: false,
        inputTokens: result.usage.inputTokens ?? null,
        outputTokens: result.usage.outputTokens ?? null,
        costUsd: gatewayCost(result.providerMetadata),
        durationMs: Date.now() - started,
        waitedMs,
      })
      return output
    } catch (error) {
      if (isRateLimitError(error) && attempt < MAX_RATE_LIMIT_WAITS) {
        await sleep(RATE_LIMIT_WAIT_MS)
        waitedMs += RATE_LIMIT_WAIT_MS
        continue
      }
      throw toAiError(call, error)
    }
  }
}

function toAiError<S extends z.ZodType>(call: StructuredCall<S>, error: unknown): AiError {
  if (error instanceof AiError) return error
  if (NoObjectGeneratedError.isInstance(error)) {
    const text = typeof error.text === 'string' ? error.text.slice(0, 300) : ''
    return new AiError(
      'invalid_model_output',
      `${call.purpose}: ${call.model} returned output that does not match the schema (${describeError(error.cause)}). ` +
        `Start of output: ${JSON.stringify(text)}`,
      { cause: error }
    )
  }
  if (error instanceof Error && error.name === 'GatewayAuthenticationError') {
    return new AiError(
      'gateway_auth',
      `${call.purpose}: AI Gateway authentication failed. Set AI_GATEWAY_API_KEY, or run ` +
        '`vercel env pull .env.development.local` for a fresh VERCEL_OIDC_TOKEN (it lasts about 12 hours).',
      { status: 500, cause: error }
    )
  }
  if (isRateLimitError(error)) {
    return new AiError(
      'rate_limited',
      `${call.purpose}: the AI Gateway still rate-limited ${call.model} after ${MAX_RATE_LIMIT_WAITS} one-minute waits: ` +
        describeError(error),
      { status: 429, cause: error }
    )
  }
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return new AiError('model_timeout', `${call.purpose}: ${call.model} did not answer within ${call.timeoutMs / 1000} s`, {
      status: 504,
      cause: error,
    })
  }
  return new AiError('model_call_failed', `${call.purpose}: ${call.model} call failed: ${describeError(error)}`, {
    cause: error,
  })
}
