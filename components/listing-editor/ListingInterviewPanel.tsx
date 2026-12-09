'use client'

import { useEffect, useRef, useState } from 'react'
import type { ListingFormValues } from '@/lib/listing-editor'
import { hermesProviderError } from '@/lib/hermes-reply'
import {
  INTERVIEW_START_MESSAGE,
  SseDecoder,
  applyInterviewUpdates,
  buildInterviewSnapshot,
  describeInterviewUpdates,
  interviewFieldLabel,
  isInterviewFieldKey,
  parseInterviewPatch,
  readChatChunk,
  stripPatchBlocks,
  type InterviewPatchResult,
} from '@/lib/listing-interview'

type ChatMessage = {
  id: number
  role: 'user' | 'assistant'
  /** Raw text; for the assistant this still contains any listing_patch block. */
  text: string
  streaming: boolean
  patch: InterviewPatchResult | null
  applied: boolean
  error: string | null
}

type Notice = { tone: 'warn' | 'error'; text: string }

type Progress = { missing: string[]; ready: boolean | null }

class InterviewRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message)
  }
}

function noticeFor(error: unknown): Notice {
  if (error instanceof InterviewRequestError) {
    if (error.code === 'rate_limited' || error.status === 429) {
      return { tone: 'warn', text: 'The assistant is rate limited right now (free-tier model limits). Wait a minute, then send again.' }
    }
    if (error.code === 'provider_error') return { tone: 'warn', text: error.message }
    if (error.code === 'upstream_unavailable' || error.code === 'upstream_unreachable' || error.code === 'upstream_timeout') {
      return { tone: 'warn', text: `${error.message} Your edits are not affected.` }
    }
    if (error.status === 401) return { tone: 'error', text: 'Your session has expired. Log in again in another tab, then retry.' }
    return { tone: 'error', text: error.message }
  }
  return { tone: 'error', text: error instanceof Error ? error.message : String(error) }
}

/** Hermes reports model-provider failures as a normal reply ("… Provider said: HTTP 422 …"). */
function throwIfProviderError(raw: string) {
  const provider = hermesProviderError(raw)
  if (!provider) return
  if (provider.status === 429) throw new InterviewRequestError(provider.message, 429, 'rate_limited')
  throw new InterviewRequestError(`The assistant's model provider returned an error: ${provider.message}`, 502, 'provider_error')
}

async function readError(res: Response): Promise<InterviewRequestError> {
  const body: unknown = await res.json().catch(() => null)
  const record = typeof body === 'object' && body !== null ? body : {}
  const message = 'error' in record && typeof record.error === 'string' ? record.error : `The assistant request failed (HTTP ${res.status})`
  const code = 'code' in record && typeof record.code === 'string' ? record.code : 'http_error'
  return new InterviewRequestError(message, res.status, code)
}

/**
 * Chat with the Hermes listing interview assistant. Requests are sent only when the agent clicks
 * "Interview me" or sends a message. Proposed updates are applied to the editor's draft only when
 * the agent clicks "Apply"; saving still happens with the editor's Save button.
 */
export function ListingInterviewPanel({
  listingId,
  values,
  onApply,
}: {
  listingId: string
  values: ListingFormValues
  onApply: (next: ListingFormValues) => void
}) {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [progress, setProgress] = useState<Progress | null>(null)
  const valuesRef = useRef(values)
  const abortRef = useRef<AbortController | null>(null)
  const nextId = useRef(1)
  const listRef = useRef<HTMLOListElement | null>(null)

  useEffect(() => {
    valuesRef.current = values
  }, [values])

  useEffect(() => () => abortRef.current?.abort(), [])

  useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [messages])

  function update(id: number, patch: Partial<ChatMessage>) {
    setMessages((all) => all.map((m) => (m.id === id ? { ...m, ...patch } : m)))
  }

  async function send(message: string) {
    const text = message.trim()
    if (text === '' || busy) return
    const userId = nextId.current++
    const assistantId = nextId.current++
    setNotice(null)
    setBusy(true)
    setInput('')
    setMessages((all) => [
      ...all,
      { id: userId, role: 'user', text, streaming: false, patch: null, applied: false, error: null },
      { id: assistantId, role: 'assistant', text: '', streaming: true, patch: null, applied: false, error: null },
    ])

    const controller = new AbortController()
    abortRef.current = controller
    let raw = ''
    try {
      const res = await fetch(`/api/listings/${encodeURIComponent(listingId)}/interview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentListing: buildInterviewSnapshot(valuesRef.current), message: text }),
        signal: controller.signal,
      })
      if (!res.ok) throw await readError(res)
      if (!res.body) throw new Error('The assistant sent an empty response')

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      const sse = new SseDecoder()
      let done = false
      const handle = (payloads: string[]) => {
        for (const payload of payloads) {
          const chunk = readChatChunk(payload)
          if (chunk.done) {
            done = true
            return
          }
          raw += chunk.content
        }
      }
      while (!done) {
        const { value, done: streamDone } = await reader.read()
        if (streamDone) {
          handle(sse.push(decoder.decode()))
          handle(sse.flush())
          break
        }
        handle(sse.push(decoder.decode(value, { stream: true })))
        throwIfProviderError(raw)
        update(assistantId, { text: raw })
      }
      if (done) await reader.cancel()
      throwIfProviderError(raw)
      if (raw.trim() === '') throw new Error('The assistant sent an empty reply. Try again.')

      const patch = parseInterviewPatch(raw, valuesRef.current)
      update(assistantId, { text: raw, streaming: false, patch })
      if (patch && (patch.missingPriorityFields.length > 0 || patch.readyForCopy !== null)) {
        setProgress({ missing: patch.missingPriorityFields, ready: patch.readyForCopy })
      }
    } catch (error) {
      if (controller.signal.aborted) {
        update(assistantId, { text: raw, streaming: false, error: 'Stopped.' })
      } else {
        setNotice(noticeFor(error))
        // Request-level failures (HTTP errors, provider errors sent as a reply) are not chat answers.
        if (raw.trim() === '' || error instanceof InterviewRequestError) setMessages((all) => all.filter((m) => m.id !== assistantId))
        else update(assistantId, { text: raw, streaming: false, error: 'The reply was cut off.' })
      }
    } finally {
      // Stops reading a stream that was abandoned after an error (no-op once it has finished).
      controller.abort()
      abortRef.current = null
      setBusy(false)
    }
  }

  function apply(message: ChatMessage) {
    if (!message.patch) return
    try {
      onApply(applyInterviewUpdates(valuesRef.current, message.patch.updates))
      update(message.id, { applied: true, error: null })
    } catch (error) {
      update(message.id, { error: error instanceof Error ? error.message : String(error) })
    }
  }

  const fieldName = (key: string) => (isInterviewFieldKey(key) ? interviewFieldLabel(key) : key)

  return (
    <aside className={`pg-le-ai${open ? ' pg-le-ai--open' : ''}`} aria-label="Listing interview assistant">
      <button
        type="button"
        className="pg-le-ai-toggle"
        aria-expanded={open}
        aria-controls="pg-le-ai-body"
        onClick={() => setOpen((o) => !o)}
      >
        {open ? 'Hide assistant' : 'Interview assistant'}
      </button>

      <div id="pg-le-ai-body" className="pg-le-ai-body" hidden={!open}>
        <div className="pg-le-ai-head">
          <strong>Interview assistant</strong>
          <button type="button" className="pg-le-btn pg-le-btn--sm" onClick={() => setOpen(false)} aria-label="Close the interview assistant">
            Close
          </button>
        </div>

        {progress && (
          <p className="pg-le-ai-progress" data-testid="interview-progress">
            <span className={`pg-le-badge${progress.ready ? ' pg-le-badge--on' : ''}`}>
              {progress.ready ? 'Ready for copy' : 'Not ready for copy'}
            </span>
            {progress.missing.length > 0 && <span> Still missing: {progress.missing.map(fieldName).join(', ')}</span>}
          </p>
        )}

        <ol className="pg-le-ai-messages" ref={listRef} aria-live="polite">
          {messages.length === 0 && (
            <li className="pg-le-ai-empty">
              Click <strong>Interview me</strong> and the assistant asks about the details still missing, one question at a time. Nothing
              changes in the form until you click Apply, and nothing is saved until you click Save.
            </li>
          )}
          {messages.map((m) => (
            <ChatBubble key={m.id} message={m} values={values} onApply={() => apply(m)} fieldName={fieldName} />
          ))}
        </ol>

        {notice && (
          <div className={`pg-le-ai-notice pg-le-ai-notice--${notice.tone}`} role="status" data-testid="interview-notice">
            <span>{notice.text}</span>
            <button type="button" className="pg-le-ai-dismiss" onClick={() => setNotice(null)} aria-label="Dismiss notice">
              &times;
            </button>
          </div>
        )}

        <form
          className="pg-le-ai-form"
          onSubmit={(e) => {
            e.preventDefault()
            void send(input)
          }}
        >
          <label htmlFor="pg-le-ai-input" className="pg-le-sublabel">
            Your answer
          </label>
          <textarea
            id="pg-le-ai-input"
            rows={3}
            className="pg-contact-textarea"
            value={input}
            maxLength={4000}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                void send(input)
              }
            }}
            placeholder="Type facts or answers…"
          />
          <div className="pg-le-row">
            {busy ? (
              <button type="button" className="pg-le-btn pg-le-btn--sm" onClick={() => abortRef.current?.abort()}>
                Stop
              </button>
            ) : (
              <>
                <button type="submit" className="pg-le-btn pg-le-btn--sm pg-le-btn--primary" disabled={input.trim() === ''}>
                  Send
                </button>
                <button type="button" className="pg-le-btn pg-le-btn--sm" onClick={() => void send(INTERVIEW_START_MESSAGE)}>
                  Interview me
                </button>
              </>
            )}
          </div>
          <p className="pg-le-hint">Ctrl/⌘ + Enter sends. The assistant remembers this listing&apos;s earlier conversation.</p>
        </form>
      </div>
    </aside>
  )
}

function ChatBubble({
  message,
  values,
  onApply,
  fieldName,
}: {
  message: ChatMessage
  values: ListingFormValues
  onApply: () => void
  fieldName: (key: string) => string
}) {
  if (message.role === 'user') {
    return (
      <li className="pg-le-ai-msg pg-le-ai-msg--user">
        <p>{message.text}</p>
      </li>
    )
  }

  const visible = stripPatchBlocks(message.text, { streaming: message.streaming })
  const patch = message.patch
  const rows = patch && !message.applied ? describeInterviewUpdates(values, patch.updates) : []

  return (
    <li className="pg-le-ai-msg pg-le-ai-msg--assistant" data-testid="assistant-message">
      {visible ? (
        <p>{visible}</p>
      ) : message.streaming ? (
        <p className="pg-le-muted">Thinking…</p>
      ) : patch && patch.missingPriorityFields.length > 0 ? (
        // The model sometimes replies with only the patch block; keep the interview moving.
        <p>
          {patch.updates.length > 0 ? 'Got it. ' : ''}Next, what is the {fieldName(patch.missingPriorityFields[0]).toLowerCase()}?
        </p>
      ) : null}
      {message.error && <p className="pg-le-error-text">{message.error}</p>}

      {patch && (
        <div className="pg-le-ai-patch" data-testid="interview-patch">
          {patch.updates.length > 0 && !message.applied && (
            <>
              <p className="pg-le-sublabel">Proposed updates</p>
              <dl className="pg-le-ai-changes">
                {rows.map((r) => (
                  <div key={r.key}>
                    <dt>{r.label}</dt>
                    <dd>
                      {r.before && <span className="pg-le-ai-before">{r.before}</span>}
                      <span className="pg-le-ai-after">{r.after}</span>
                    </dd>
                  </div>
                ))}
              </dl>
              <button type="button" className="pg-le-btn pg-le-btn--sm pg-le-btn--primary" onClick={onApply}>
                Apply updates to listing
              </button>
            </>
          )}
          {message.applied && <p className="pg-le-success-text">Applied to the form. Review and click Save changes to keep them.</p>}
          {patch.problems.length > 0 && (
            <div className="pg-le-ai-problems">
              <p className="pg-le-sublabel">Not applied (the assistant sent something the editor can&apos;t use):</p>
              <ul>
                {patch.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}
          {patch.updates.length === 0 && patch.problems.length === 0 && patch.missingPriorityFields.length > 0 && (
            <p className="pg-le-hint">No new facts. Still missing: {patch.missingPriorityFields.map(fieldName).join(', ')}</p>
          )}
        </div>
      )}
    </li>
  )
}
