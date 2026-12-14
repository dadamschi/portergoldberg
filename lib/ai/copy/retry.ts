/**
 * One automatic retry when the model's answer breaks a copy limit (headline or caption length, missing or
 * extra photo answers). User decision 2026-12-13: ask once more, and only show Sync Error when the second
 * answer is also out of limits, so the model's own flakiness never lands on the agents.
 */

import type { UserContent } from 'ai'
import { AiError } from '../gateway'

/** First answer plus one retry. */
export const LIMIT_ATTEMPTS = 2

function withRetryNote(content: UserContent, problems: string[]): UserContent {
  const note =
    `Your previous answer broke these limits: ${problems.join('; ')}. ` +
    'Answer again with every field inside its limits; keep everything else as instructed.'
  return typeof content === 'string' ? `${content}\n\n${note}` : [...content, { type: 'text', text: note }]
}

/**
 * Asks with `content` and checks the answer. A failing first answer is asked again once, with a note naming
 * what was wrong; a failing second answer throws AiError('invalid_model_output'). Only a passing answer is
 * returned, so callers that cache the result never cache an out-of-limits answer.
 */
export async function askWithOneRetry<T>(args: {
  purpose: string
  content: UserContent
  ask: (content: UserContent) => Promise<T>
  problems: (answer: T) => string[]
}): Promise<T> {
  const first = await args.ask(args.content)
  const firstProblems = args.problems(first)
  if (firstProblems.length === 0) return first

  const second = await args.ask(withRetryNote(args.content, firstProblems))
  const secondProblems = args.problems(second)
  if (secondProblems.length === 0) return second
  throw new AiError(
    'invalid_model_output',
    `${args.purpose}: out of limits after ${LIMIT_ATTEMPTS} attempts: ${secondProblems.join('; ')} ` +
      `(first attempt: ${firstProblems.join('; ')})`
  )
}
