/**
 * Listing interview assistant (components/listing-editor/ListingInterviewPanel.tsx,
 * app/api/listings/[id]/interview/route.ts): the system prompt, reading the model's
 * ```listing_patch``` blocks, and the Hermes event stream. Client-safe and pure.
 *
 * The fields a patch may set, validation and applying are shared with the source-material reader
 * in lib/listing-patch.ts.
 */

import {
  listingFieldGuide,
  parseListingUpdates,
  unitKeysOf,
  type ListingPatch,
  type ListingSnapshot,
  type ListingUpdate,
  type PatchFieldKey,
} from '@/lib/listing-patch'
import type { ListingFormValues } from '@/lib/listing-editor'

type UnknownRecord = Record<string, unknown>
function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// -----------------------------------------------------------------------------
// ```listing_patch``` blocks
// -----------------------------------------------------------------------------

const PATCH_OPEN = '```listing_patch'
const FENCE_CLOSE = '\n```'

type BlockScan = { visible: string; blocks: string[]; unterminated: boolean }

function scanBlocks(text: string): BlockScan {
  let visible = ''
  const blocks: string[] = []
  let i = 0
  for (;;) {
    const start = text.indexOf(PATCH_OPEN, i)
    if (start === -1) {
      visible += text.slice(i)
      return { visible, blocks, unterminated: false }
    }
    visible += text.slice(i, start)
    const bodyStart = start + PATCH_OPEN.length
    const close = text.indexOf(FENCE_CLOSE, bodyStart)
    if (close === -1) return { visible, blocks, unterminated: true }
    blocks.push(text.slice(bodyStart, close).trim())
    i = close + FENCE_CLOSE.length
  }
}

/**
 * The assistant text without any ```listing_patch``` block. An unterminated block (mid-stream or
 * truncated) is hidden too. While streaming, a trailing partial opening fence ("``", "```listing_pa")
 * is held back so it never flashes in the bubble.
 */
export function stripPatchBlocks(text: string, opts: { streaming: boolean }): string {
  let visible = scanBlocks(text).visible
  if (opts.streaming) {
    for (let n = Math.min(PATCH_OPEN.length - 1, visible.length); n > 0; n--) {
      if (visible.endsWith(PATCH_OPEN.slice(0, n))) {
        visible = visible.slice(0, -n)
        break
      }
    }
  }
  return visible.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** True while the text ends inside an unfinished ```listing_patch``` block (the proposed updates are still streaming). */
export function hasOpenPatchBlock(text: string): boolean {
  return scanBlocks(text).unterminated
}

export type InterviewPatchResult = ListingPatch & { readyForCopy: boolean | null }

function parsePatchObject(raw: unknown, current: ListingFormValues, problems: string[], prefix: string) {
  let updates: ListingUpdate[] = []
  let missingPriorityFields: string[] | null = null
  let readyForCopy: boolean | null = null
  if (!isRecord(raw)) {
    problems.push(`${prefix}the patch is not a JSON object.`)
    return { updates, missingPriorityFields, readyForCopy }
  }
  const extra = Object.keys(raw).filter((k) => !['updates', 'missingPriorityFields', 'readyForCopy'].includes(k))
  if (extra.length > 0) problems.push(`${prefix}unknown patch keys ${extra.map((k) => `"${k}"`).join(', ')} were ignored.`)

  if (raw.updates === undefined) problems.push(`${prefix}"updates" is missing.`)
  else updates = parseListingUpdates(raw.updates, unitKeysOf(current), problems, prefix)

  if (raw.missingPriorityFields === undefined) problems.push(`${prefix}"missingPriorityFields" is missing.`)
  else if (!Array.isArray(raw.missingPriorityFields) || !raw.missingPriorityFields.every((x) => typeof x === 'string')) {
    problems.push(`${prefix}"missingPriorityFields" must be a list of field names.`)
  } else missingPriorityFields = raw.missingPriorityFields.slice(0, 40)

  if (raw.readyForCopy === undefined) problems.push(`${prefix}"readyForCopy" is missing.`)
  else if (typeof raw.readyForCopy !== 'boolean') problems.push(`${prefix}"readyForCopy" must be true or false.`)
  else readyForCopy = raw.readyForCopy

  return { updates, missingPriorityFields, readyForCopy }
}

/**
 * Parses every ```listing_patch``` block in a finished reply. Returns null when there is none.
 * Several blocks are merged in order (a later value for the same key wins).
 */
export function parseInterviewPatch(text: string, current: ListingFormValues): InterviewPatchResult | null {
  const scan = scanBlocks(text)
  if (scan.blocks.length === 0 && !scan.unterminated) return null

  const problems: string[] = []
  const byKey = new Map<PatchFieldKey, ListingUpdate>()
  let missingPriorityFields: string[] = []
  let readyForCopy: boolean | null = null

  scan.blocks.forEach((body, i) => {
    const prefix = scan.blocks.length > 1 ? `Block ${i + 1}: ` : ''
    let raw: unknown
    try {
      raw = JSON.parse(body)
    } catch (error) {
      problems.push(`${prefix}the patch is not valid JSON (${error instanceof Error ? error.message : String(error)}).`)
      return
    }
    const parsed = parsePatchObject(raw, current, problems, prefix)
    for (const u of parsed.updates) {
      byKey.delete(u.key)
      byKey.set(u.key, u)
    }
    if (parsed.missingPriorityFields) missingPriorityFields = parsed.missingPriorityFields
    if (parsed.readyForCopy !== null) readyForCopy = parsed.readyForCopy
  })
  if (scan.unterminated) problems.push('The reply ended inside an unfinished listing_patch block, so that block was not read.')

  return { updates: [...byKey.values()], missingPriorityFields, readyForCopy, problems }
}

// -----------------------------------------------------------------------------
// System prompt
// -----------------------------------------------------------------------------

export const INTERVIEW_START_MESSAGE =
  'Interview me about this listing. Ask about the most important details that are still missing, one question at a time.'

export function buildInterviewSystemPrompt(snapshot: ListingSnapshot): string {
  return `You are the PorterGoldberg listing interview assistant. Use the listing-interview skill.

You interview a PorterGoldberg real estate agent to fill in the listing editor for a Chicago property and its property website. The agent's current draft (including unsaved edits) is the JSON at the end of this message. Its keys are the editor's field names.

Rules:
1. Every non-empty value in the JSON is already known. Never ask about a field that is already populated unless the agent brings it up.
2. Ask ONE concise question at a time (one or two sentences). Start with the empty fields that matter most for buyers: address, price, beds, baths, square feet, status, units and their details, then the website copy facts.
3. Never invent facts. Only record what the agent tells you.
4. When the agent's message gives new facts, end your reply with exactly one fenced block in this exact form:
\`\`\`listing_patch
{ "updates": { ... }, "missingPriorityFields": [ ... ], "readyForCopy": boolean }
\`\`\`
   - "updates" keys must be taken exactly from the allowed list below (dotted names are flat keys, e.g. "propertySite.tagline": "..."; never nest objects). Include only fields the agent's facts change. Never send empty values.
   - List values replace the whole list, so include the existing items you want to keep.
   - "propertySite.units" changes units by "_key": include the unit's "_key" from the JSON and only the fields to change. To add a unit, omit "_key" and include "name". Units are never removed by the interview.
   - Never set images, floor plans, photos, files, the slug, agents or visibility toggles; the agent does those in the editor.
   - "missingPriorityFields": allowed keys that are still empty and matter most, most important first.
   - "readyForCopy": true once the facts are complete enough to write the website copy (tagline, intro, SEO description).
   - Leave the block out when the message has no new facts. Never mention the block in your visible text.
5. Write plain conversational text, no headings.
6. Every reply MUST start with visible text: when you recorded facts, confirm them in a few words, then ask your next question. The listing_patch block always comes after that text, never on its own.

Allowed update keys:
${listingFieldGuide({ unitDimensions: true })}

Current listing JSON:
${JSON.stringify(snapshot)}`
}

// -----------------------------------------------------------------------------
// Streaming (OpenAI-compatible server-sent events, plus Hermes progress events)
// -----------------------------------------------------------------------------

/** One server-sent event: its `event:` name ('message' when the server sent none) and its joined `data:` lines. */
export type SseEvent = { event: string; data: string }

/** Splits an SSE byte stream (decoded to text) into events, keeping each event's name. */
export class SseDecoder {
  private buffer = ''
  private data: string[] = []
  private event = ''

  push(chunk: string): SseEvent[] {
    this.buffer += chunk
    const out: SseEvent[] = []
    let newline = this.buffer.indexOf('\n')
    while (newline !== -1) {
      this.line(this.buffer.slice(0, newline).replace(/\r$/, ''), out)
      this.buffer = this.buffer.slice(newline + 1)
      newline = this.buffer.indexOf('\n')
    }
    return out
  }

  /** Call once the stream ends. */
  flush(): SseEvent[] {
    const out: SseEvent[] = []
    if (this.buffer !== '') this.line(this.buffer.replace(/\r$/, ''), out)
    this.buffer = ''
    this.line('', out)
    return out
  }

  private line(line: string, out: SseEvent[]) {
    if (line === '') {
      if (this.data.length > 0) out.push({ event: this.event || 'message', data: this.data.join('\n') })
      this.data = []
      this.event = ''
    } else if (line.startsWith('data:')) {
      this.data.push(line.slice(5).replace(/^ /, ''))
    } else if (line.startsWith('event:')) {
      this.event = line.slice(6).trim()
    }
    // Comments (":") and the id: / retry: fields are not used.
  }
}

/**
 * Reads one OpenAI chat-completion chunk. Only `delta.content` is reply text; `reasoning` says the
 * chunk carried a reasoning delta (`reasoning_content` / `reasoning`), which is never shown but
 * means the model is thinking. Throws on an error event.
 */
export function readChatChunk(payload: string): { done: true } | { done: false; content: string; reasoning: boolean } {
  if (payload.trim() === '[DONE]') return { done: true }
  let json: unknown
  try {
    json = JSON.parse(payload)
  } catch {
    throw new Error(`The assistant sent an unreadable stream chunk: ${payload.slice(0, 120)}`)
  }
  if (!isRecord(json)) throw new Error('The assistant sent an unreadable stream chunk')
  if (json.error !== undefined) {
    const message = isRecord(json.error) && typeof json.error.message === 'string' ? json.error.message : JSON.stringify(json.error)
    throw new Error(`The assistant failed mid-reply: ${message}`)
  }
  const choice = Array.isArray(json.choices) ? json.choices[0] : undefined
  const delta = isRecord(choice) ? choice.delta : undefined
  // Role-only and finish chunks carry no content.
  const content = isRecord(delta) && typeof delta.content === 'string' ? delta.content : ''
  const reasoning =
    isRecord(delta) &&
    ((typeof delta.reasoning_content === 'string' && delta.reasoning_content !== '') ||
      (typeof delta.reasoning === 'string' && delta.reasoning !== ''))
  return { done: false, content, reasoning }
}

/** What one event of the interview stream means for the panel. */
export type InterviewStreamUpdate =
  | { kind: 'done' }
  | { kind: 'delta'; content: string; reasoning: boolean }
  /** Hermes started (running) or finished a tool call. Only the tool kind is kept; labels can hold personal data. */
  | { kind: 'tool'; id: string; tool: string; running: boolean }
  /** Hermes is waiting to retry the model (attempt / attempts are null when the status line did not say). */
  | { kind: 'retry'; rateLimited: boolean; attempt: number | null; attempts: number | null }
  | { kind: 'ignored' }

function eventJson(event: SseEvent): UnknownRecord {
  let json: unknown
  try {
    json = JSON.parse(event.data)
  } catch {
    throw new Error(`The assistant sent an unreadable ${event.event} event: ${event.data.slice(0, 120)}`)
  }
  if (!isRecord(json)) throw new Error(`The assistant sent an unreadable ${event.event} event`)
  return json
}

const RETRY_ATTEMPT = /\(attempt (\d+)\s*\/\s*(\d+)\)/i

/** Interprets one SSE event from the interview route (Hermes's OpenAI-compatible stream). */
export function readInterviewEvent(event: SseEvent): InterviewStreamUpdate {
  switch (event.event) {
    case 'message': {
      const chunk = readChatChunk(event.data)
      return chunk.done ? { kind: 'done' } : { kind: 'delta', content: chunk.content, reasoning: chunk.reasoning }
    }
    case 'hermes.tool.progress': {
      // {"tool": "web_search", "emoji": "🔍", "label": "\"222 West Mildred\" Chicago", "toolCallId": "call-…", "status": "running"}
      // then {"tool": "web_search", "toolCallId": "call-…", "status": "completed"}. Any status but "running" means it stopped.
      const json = eventJson(event)
      if (typeof json.toolCallId !== 'string' || typeof json.tool !== 'string' || typeof json.status !== 'string') {
        throw new Error(`The assistant sent a malformed tool progress event: ${event.data.slice(0, 120)}`)
      }
      return { kind: 'tool', id: json.toolCallId, tool: json.tool, running: json.status === 'running' }
    }
    case 'hermes.status': {
      // {"kind": "lifecycle", "text": "⏱️ Rate limited. Resets in ~18h 35m. Waiting 2.3s (attempt 2/3)..."}
      const json = eventJson(event)
      if (typeof json.text !== 'string') throw new Error(`The assistant sent a malformed status event: ${event.data.slice(0, 120)}`)
      const rateLimited = /rate.?limit/i.test(json.text)
      const attempt = RETRY_ATTEMPT.exec(json.text)
      if (!rateLimited && !attempt) {
        // Other lifecycle lines are technical (context compression, session bookkeeping); not for agents.
        return { kind: 'ignored' }
      }
      return { kind: 'retry', rateLimited, attempt: attempt ? Number(attempt[1]) : null, attempts: attempt ? Number(attempt[2]) : null }
    }
    default:
      // Hermes may add more custom events. They only describe progress; the reply itself always arrives as
      // unnamed ("message") chunks, so skipping a name we do not know never loses any of the answer.
      return { kind: 'ignored' }
  }
}

/** What the assistant is doing while a reply is pending, for the live status line. */
export type InterviewActivity = {
  /** 'waiting' until the first chunk, 'thinking' while it reasons, 'writing' once reply text arrives */
  phase: 'waiting' | 'thinking' | 'writing'
  /** Tool calls still running, oldest first */
  tools: { id: string; tool: string }[]
  /** Set while Hermes waits to retry the model; cleared by the next chunk or tool event */
  retry: { rateLimited: boolean; attempt: number | null; attempts: number | null } | null
}

export const INITIAL_INTERVIEW_ACTIVITY: InterviewActivity = { phase: 'waiting', tools: [], retry: null }

export function nextInterviewActivity(activity: InterviewActivity, update: InterviewStreamUpdate): InterviewActivity {
  switch (update.kind) {
    case 'delta': {
      const phase = update.content !== '' ? 'writing' : update.reasoning && activity.phase === 'waiting' ? 'thinking' : activity.phase
      return { ...activity, phase, retry: null }
    }
    case 'tool': {
      const others = activity.tools.filter((t) => t.id !== update.id)
      return { ...activity, tools: update.running ? [...others, { id: update.id, tool: update.tool }] : others, retry: null }
    }
    case 'retry':
      return { ...activity, retry: { rateLimited: update.rateLimited, attempt: update.attempt, attempts: update.attempts } }
    case 'done':
    case 'ignored':
      return activity
  }
}

/** A friendly description of a Hermes tool, by kind only (never its arguments). */
export function interviewToolLabel(tool: string): string {
  if (tool === 'web_search') return 'Searching the web…'
  if (tool === 'web_extract' || tool.startsWith('browser')) return 'Reading a web page…'
  if (tool.startsWith('skill')) return 'Checking its interview guide…'
  if (tool === 'memory' || tool === 'session_search') return 'Checking earlier notes on this listing…'
  return 'Looking something up…'
}

/** One short line for the pending reply, e.g. "Searching the web…" or "Rate limited, retrying (2 of 3)…". */
export function interviewActivityLabel(activity: InterviewActivity, opts: { writingUpdates: boolean }): string {
  const { retry } = activity
  if (retry) {
    const count = retry.attempt !== null && retry.attempts !== null ? ` (${retry.attempt} of ${retry.attempts})` : ''
    return retry.rateLimited ? `Rate limited, retrying${count}…` : `Retrying${count}…`
  }
  const tool = activity.tools.at(-1)
  if (tool) return interviewToolLabel(tool.tool)
  if (activity.phase === 'writing') return opts.writingUpdates ? 'Preparing proposed updates…' : 'Writing…'
  return 'Thinking…'
}
