/**
 * Client-safe pieces shared by the editor's AI readers (lib/floor-plans/, lib/source-material*.ts):
 * the error type their routes return, the usage/cost line, and reading a reader route's JSON response.
 * The Gateway call helpers live in lib/ai-gateway.ts (server only).
 */

export type AiReadErrorCode =
  | 'bad_request'
  | 'not_configured'
  | 'image_fetch_failed'
  | 'model_cannot_read'
  | 'invalid_model_output'
  | 'rate_limited'
  | 'upstream_timeout'
  | 'upstream_error'

export class AiReadError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: AiReadErrorCode
  ) {
    super(message)
    this.name = 'AiReadError'
  }
}

/** What one model call cost; estimatedCostUsd is tokens × the Gateway's list price. */
export type AiUsage = { model: string; seconds: number; inputTokens: number; outputTokens: number; estimatedCostUsd: number }

export function parseAiUsage(raw: unknown): AiUsage {
  if (typeof raw !== 'object' || raw === null) throw new Error('The response was missing usage')
  const r: Record<string, unknown> = { ...raw }
  const { model, seconds, inputTokens, outputTokens, estimatedCostUsd } = r
  if (
    typeof model !== 'string' ||
    typeof seconds !== 'number' ||
    typeof inputTokens !== 'number' ||
    typeof outputTokens !== 'number' ||
    typeof estimatedCostUsd !== 'number'
  ) {
    throw new Error('The response had malformed usage')
  }
  return { model, seconds, inputTokens, outputTokens, estimatedCostUsd }
}

/** "Read by google/gemini-2.5-flash in 9.8s · 12,345 tokens · about $0.0061" */
export function formatAiUsage(usage: AiUsage): string {
  const tokens = (usage.inputTokens + usage.outputTokens).toLocaleString('en-US')
  return `Read by ${usage.model} in ${usage.seconds}s · ${tokens} tokens · about $${usage.estimatedCostUsd.toFixed(4)}`
}

/** Collapses whitespace and shortens a model reply for an error message. */
export function trimReply(text: string, max = 400): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

/**
 * The JSON body of a reader route's response. Throws a readable Error for an expired session or a
 * route error ({ error, code }).
 */
export async function readAiRouteJson(res: Response, failure: string): Promise<Record<string, unknown>> {
  if (res.status === 401) throw new Error('Your session has expired. Log in again in another tab, then retry.')
  const data: unknown = await res.json().catch(() => null)
  const record: Record<string, unknown> = typeof data === 'object' && data !== null && !Array.isArray(data) ? { ...data } : {}
  if (!res.ok) {
    throw new Error(typeof record.error === 'string' ? record.error : `${failure} (HTTP ${res.status})`)
  }
  if (data === null) throw new Error(`${failure}: the response was not JSON`)
  return record
}
