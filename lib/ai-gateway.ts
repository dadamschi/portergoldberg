/**
 * Server-only helpers for the editor's AI readers, which call Gemini Flash through the Vercel AI Gateway
 * with the AI SDK (`generateText` + `Output.object`). Auth: Vercel OIDC on deployments (and locally via
 * VERCEL_OIDC_TOKEN from `vercel env pull`), or AI_GATEWAY_API_KEY.
 *
 * Each reader keeps its own prompt, schema and parsing (lib/floor-plans/reader.ts,
 * lib/source-material-reader.ts); the model id, prices, usage and error mapping are shared here.
 */

import { NoObjectGeneratedError } from 'ai'
import { AiReadError, trimReply, type AiUsage } from '@/lib/ai-result'

/**
 * Must be an id from https://ai-gateway.vercel.sh/v1/models with the "vision", file (PDF) input and
 * "structured-output" tags. Gemini 2.5 Flash is the only such model on the free Gateway tier.
 */
export const READER_MODEL = 'google/gemini-2.5-flash'
/** USD per token from the Gateway model list (2026-12-08), used only to show an estimate. */
const PRICE_PER_INPUT_TOKEN = 0.0000003
const PRICE_PER_OUTPUT_TOKEN = 0.0000025

export function measureUsage(usage: { inputTokens: number | undefined; outputTokens: number | undefined }, startedAt: number): AiUsage {
  const inputTokens = usage.inputTokens ?? 0
  const outputTokens = usage.outputTokens ?? 0
  return {
    model: READER_MODEL,
    seconds: Math.round((Date.now() - startedAt) / 100) / 10,
    inputTokens,
    outputTokens,
    estimatedCostUsd: inputTokens * PRICE_PER_INPUT_TOKEN + outputTokens * PRICE_PER_OUTPUT_TOKEN,
  }
}

function statusOf(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  if ('statusCode' in error && typeof error.statusCode === 'number') return error.statusCode
  if ('status' in error && typeof error.status === 'number') return error.status
  return undefined
}

/**
 * Maps anything a reader's model call threw to an AiReadError. `cannot` starts user-facing messages,
 * e.g. "Gemini couldn't read the floor plan".
 */
export function toAiReadError(error: unknown, opts: { signal: AbortSignal; timeoutMs: number; cannot: string }): AiReadError {
  if (error instanceof AiReadError) return error
  const message = error instanceof Error ? error.message : String(error)
  if (NoObjectGeneratedError.isInstance(error) && error.finishReason === 'length') {
    return new AiReadError(`${opts.cannot}: its answer ran past the length limit. Try less material at once.`, 502, 'invalid_model_output')
  }
  if (NoObjectGeneratedError.isInstance(error)) {
    return new AiReadError(
      `${opts.cannot}: it did not return a usable answer. It replied: "${trimReply(error.text ?? '')}"`,
      502,
      'invalid_model_output'
    )
  }
  if (opts.signal.aborted) return new AiReadError(`${opts.cannot}: it took longer than ${opts.timeoutMs / 1000}s`, 504, 'upstream_timeout')
  const status = statusOf(error)
  if (status === 401 || status === 403 || /authenticat|api key|oidc/i.test(message)) {
    return new AiReadError(
      `The Vercel AI Gateway rejected the request (${message}). Deployments use Vercel OIDC; locally run \`vercel env pull\` or set AI_GATEWAY_API_KEY.`,
      500,
      'not_configured'
    )
  }
  if (status === 429) return new AiReadError(`The AI Gateway is rate limiting requests: ${message}`, 429, 'rate_limited')
  if (status === 402) return new AiReadError(`The AI Gateway has no credits left: ${message}`, 502, 'upstream_error')
  return new AiReadError(`${opts.cannot}: ${message}`, 502, 'upstream_error')
}
