/**
 * Client-safe helpers for Hermes replies. Hermes reports provider (OpenRouter) failures as an HTTP 200
 * whose assistant message is plain text, e.g. "OpenRouter rejected this request as malformed…
 * Provider said: HTTP 422 …". These must be shown as errors, never as an answer.
 */

import { trimReply } from '@/lib/ai-result'

export type HermesProviderError = { status: number; message: string }

const PROVIDER_SAID = /Provider said:\s*HTTP\s*(\d{3})/i

/** The provider error described by a Hermes reply, or null when the reply is not one. */
export function hermesProviderError(text: string): HermesProviderError | null {
  const match = PROVIDER_SAID.exec(text)
  if (!match) return null
  return { status: Number(match[1]), message: trimReply(text) }
}
