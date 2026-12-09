'use client'

import { useEffect, useRef, useState } from 'react'
import type { ListingFormValues } from '@/lib/listing-editor'
import { hermesProviderError } from '@/lib/hermes-reply'
import {
  INITIAL_INTERVIEW_ACTIVITY,
  INTERVIEW_START_MESSAGE,
  SseDecoder,
  applyInterviewUpdates,
  buildInterviewSnapshot,
  describeInterviewUpdates,
  hasOpenPatchBlock,
  interviewActivityLabel,
  interviewFieldLabel,
  isInterviewFieldKey,
  nextInterviewActivity,
  parseInterviewPatch,
  readInterviewEvent,
  stripPatchBlocks,
  type InterviewActivity,
  type InterviewPatchResult,
  type SseEvent,
} from '@/lib/listing-interview'

type ChatMessage = {
  id: number
  role: 'user' | 'assistant'
  /** Raw text; for the assistant this still contains any listing_patch block. */
  text: string
  streaming: boolean
  /** What the assistant is doing while the reply is pending (live status line). */
  activity: InterviewActivity
  startedAt: number
  patch: InterviewPatchResult | null
  applied: boolean
  error: string | null
}

type Notice = { tone: 'warn' | 'error'; title: string; text: string; detail: string | null }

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
      const daily = /per.?day|daily/i.test(error.message)
      return {
        tone: 'warn',
        title: 'The assistant needs a break',
        text: daily
          ? "Its free AI model has used up today's allowance. Try again later. You can keep editing the listing as usual."
          : 'Its free AI model is getting too many requests. Wait a minute, then send again.',
        detail: error.message,
      }
    }
    if (error.code === 'provider_error') {
      return {
        tone: 'warn',
        title: "The assistant couldn't answer",
        text: 'Its AI model returned an error. Send your message again, or try rewording it.',
        detail: error.message,
      }
    }
    if (error.code === 'upstream_timeout') {
      return { tone: 'warn', title: 'The assistant took too long', text: 'Try again in a moment. Your edits are not affected.', detail: error.message }
    }
    if (error.code === 'upstream_unavailable' || error.code === 'upstream_unreachable') {
      return { tone: 'warn', title: 'The assistant is unavailable', text: 'Try again in a moment. Your edits are not affected.', detail: error.message }
    }
    if (error.code === 'not_configured') {
      return {
        tone: 'warn',
        title: "The assistant isn't set up yet",
        text: 'It needs its server settings before it can answer. You can still edit and save the listing as usual.',
        detail: error.message,
      }
    }
    if (error.status === 401) {
      return {
        tone: 'error',
        title: 'Your session has expired',
        text: 'Log in again in another tab, then send again. Your unsaved edits stay in this tab.',
        detail: null,
      }
    }
    return { tone: 'error', title: 'The assistant request failed', text: error.message, detail: null }
  }
  return { tone: 'error', title: 'Something went wrong', text: error instanceof Error ? error.message : String(error), detail: null }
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

function ChatIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <path
        d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.2 3.6c-.5.4-1.3.1-1.3-.6V16A2.5 2.5 0 0 1 4 13.5z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M8.5 8.5h7M8.5 11.5h4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

function CloseIcon({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false">
      <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  )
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
  /** Read out by screen readers: the live status while waiting, then the finished reply. */
  const [announcement, setAnnouncement] = useState('')
  const valuesRef = useRef(values)
  const abortRef = useRef<AbortController | null>(null)
  const nextId = useRef(1)
  const listRef = useRef<HTMLOListElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const toggleRef = useRef<HTMLButtonElement | null>(null)
  const bodyRef = useRef<HTMLDivElement | null>(null)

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

  function show() {
    setOpen(true)
    // On a phone the panel is a drawer: focus the close button rather than popping up the keyboard.
    const desktop = window.matchMedia('(min-width: 769px)').matches
    requestAnimationFrame(() => {
      if (desktop) {
        // Bring the whole panel on screen (it then sticks below the site nav while the form scrolls).
        const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
        bodyRef.current?.scrollIntoView({ block: 'nearest', behavior: smooth ? 'smooth' : 'auto' })
        inputRef.current?.focus({ preventScroll: true })
      } else {
        closeRef.current?.focus()
      }
    })
  }

  function hide() {
    setOpen(false)
    requestAnimationFrame(() => toggleRef.current?.focus())
  }

  async function send(message: string) {
    const text = message.trim()
    if (text === '' || busy) return
    const userId = nextId.current++
    const assistantId = nextId.current++
    const now = Date.now()
    setNotice(null)
    setBusy(true)
    setInput('')
    setMessages((all) => [
      ...all,
      { id: userId, role: 'user', text, streaming: false, activity: INITIAL_INTERVIEW_ACTIVITY, startedAt: now, patch: null, applied: false, error: null },
      { id: assistantId, role: 'assistant', text: '', streaming: true, activity: INITIAL_INTERVIEW_ACTIVITY, startedAt: now, patch: null, applied: false, error: null },
    ])

    const controller = new AbortController()
    abortRef.current = controller
    let raw = ''
    let activity = INITIAL_INTERVIEW_ACTIVITY
    let spoken = interviewActivityLabel(activity, { writingUpdates: false })
    setAnnouncement(spoken)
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
      const handle = (events: SseEvent[]) => {
        for (const event of events) {
          const next = readInterviewEvent(event)
          if (next.kind === 'done') {
            done = true
            return
          }
          if (next.kind === 'delta') raw += next.content
          activity = nextInterviewActivity(activity, next)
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
        update(assistantId, { text: raw, activity })
        // Only waiting states are announced (once each); the reply itself is announced when it is complete.
        const label = interviewActivityLabel(activity, { writingUpdates: hasOpenPatchBlock(raw) })
        if (label !== spoken && activity.phase !== 'writing') {
          spoken = label
          setAnnouncement(label)
        }
      }
      if (done) await reader.cancel()
      throwIfProviderError(raw)
      if (raw.trim() === '') throw new Error('The assistant sent an empty reply. Try again.')

      const patch = parseInterviewPatch(raw, valuesRef.current)
      update(assistantId, { text: raw, streaming: false, patch })
      const reply = stripPatchBlocks(raw, { streaming: false })
      const ready = patch && patch.updates.length > 0 ? 'Proposed updates are ready to review.' : ''
      setAnnouncement([reply, ready].filter(Boolean).join(' ') || 'The assistant replied.')
      if (patch && (patch.missingPriorityFields.length > 0 || patch.readyForCopy !== null)) {
        setProgress({ missing: patch.missingPriorityFields, ready: patch.readyForCopy })
      }
    } catch (error) {
      if (controller.signal.aborted) {
        update(assistantId, { text: raw, streaming: false, error: 'Stopped.' })
        setAnnouncement('Stopped.')
      } else {
        const next = noticeFor(error)
        setNotice(next)
        setAnnouncement(`${next.title}. ${next.text}`)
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
      setAnnouncement('Applied to the form. Click Save changes to keep the updates.')
    } catch (error) {
      update(message.id, { error: error instanceof Error ? error.message : String(error) })
    }
  }

  const fieldName = (key: string) => (isInterviewFieldKey(key) ? interviewFieldLabel(key) : key)

  return (
    <aside className={`pg-le-ai${open ? ' pg-le-ai--open' : ''}`} aria-label="Listing interview assistant">
      <button ref={toggleRef} type="button" className="pg-le-ai-toggle" aria-expanded={open} aria-controls="pg-le-ai-body" onClick={show}>
        <ChatIcon />
        <span>Interview assistant</span>
      </button>

      <div
        id="pg-le-ai-body"
        ref={bodyRef}
        className="pg-le-ai-body"
        hidden={!open}
        onKeyDown={(e) => {
          if (e.key === 'Escape') hide()
        }}
      >
        <header className="pg-le-ai-head">
          <div>
            <h2 className="pg-le-ai-title">Interview assistant</h2>
            <p className="pg-le-ai-subtitle">Fills in this listing from your answers</p>
          </div>
          <button ref={closeRef} type="button" className="pg-le-ai-close" onClick={hide} aria-label="Close the interview assistant">
            <CloseIcon size={20} />
          </button>
        </header>

        {progress && (
          <div className={`pg-le-ai-progress${progress.ready ? ' pg-le-ai-progress--ready' : ''}`} data-testid="interview-progress">
            <span className="pg-le-ai-progress-state">{progress.ready ? 'Ready for copy' : 'Not ready for copy'}</span>
            {progress.missing.length > 0 && (
              <span className="pg-le-ai-progress-missing">Still missing: {progress.missing.map(fieldName).join(', ')}</span>
            )}
          </div>
        )}

        <ol className="pg-le-ai-messages" ref={listRef}>
          {messages.length === 0 && (
            <li className="pg-le-ai-empty">
              <span className="pg-le-ai-empty-icon">
                <ChatIcon />
              </span>
              <p className="pg-le-ai-empty-title">Fill in the gaps by chatting</p>
              <p className="pg-le-ai-empty-text">
                The assistant asks about the details this listing is still missing, one question at a time, and suggests updates for
                you to approve.
              </p>
              <button type="button" className="pg-le-btn pg-le-btn--primary pg-le-ai-start" onClick={() => void send(INTERVIEW_START_MESSAGE)}>
                Interview me
              </button>
              <p className="pg-le-ai-empty-note">Nothing changes until you click Apply, and nothing is saved until you click Save changes.</p>
            </li>
          )}
          {messages.map((m) => (
            <ChatBubble key={m.id} message={m} values={values} onApply={() => apply(m)} fieldName={fieldName} />
          ))}
        </ol>

        <p className="sr-only" role="status" aria-live="polite">
          {announcement}
        </p>

        {notice && (
          <div className={`pg-le-ai-notice pg-le-ai-notice--${notice.tone}`} data-testid="interview-notice">
            <div className="pg-le-ai-notice-body">
              <p className="pg-le-ai-notice-title">{notice.title}</p>
              <p>{notice.text}</p>
              {notice.detail && (
                <details className="pg-le-ai-notice-detail">
                  <summary>Technical details</summary>
                  <p>{notice.detail}</p>
                </details>
              )}
            </div>
            <button type="button" className="pg-le-ai-dismiss" onClick={() => setNotice(null)} aria-label="Dismiss notice">
              <CloseIcon size={16} />
            </button>
          </div>
        )}

        <form
          className="pg-le-ai-composer"
          onSubmit={(e) => {
            e.preventDefault()
            void send(input)
          }}
        >
          <label htmlFor="pg-le-ai-input" className="sr-only">
            Message the assistant
          </label>
          <div className="pg-le-ai-inputwrap">
            <textarea
              id="pg-le-ai-input"
              ref={inputRef}
              rows={2}
              className="pg-le-ai-input"
              value={input}
              maxLength={4000}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                // Enter sends, Shift+Enter adds a line; never send in the middle of an IME composition.
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void send(input)
                }
              }}
              placeholder={messages.length === 0 ? 'Or type facts about the listing…' : 'Type your answer…'}
              aria-describedby="pg-le-ai-keyhint"
            />
            {busy ? (
              <button type="button" className="pg-le-ai-send pg-le-ai-send--stop" onClick={() => abortRef.current?.abort()}>
                <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true" focusable="false">
                  <rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor" />
                </svg>
                Stop
              </button>
            ) : (
              <button type="submit" className="pg-le-ai-send" disabled={input.trim() === ''}>
                Send
              </button>
            )}
          </div>
          <div className="pg-le-ai-composer-foot">
            <p id="pg-le-ai-keyhint" className="pg-le-ai-keyhint">
              <kbd>Enter</kbd> sends · <kbd>Shift</kbd>+<kbd>Enter</kbd> new line
            </p>
            {messages.length > 0 && !busy && (
              <button type="button" className="pg-le-ai-linkbtn" onClick={() => void send(INTERVIEW_START_MESSAGE)}>
                Ask the next question
              </button>
            )}
          </div>
        </form>
      </div>
    </aside>
  )
}

/** Whole seconds since `startedAt`, ticking while mounted. */
function useElapsedSeconds(startedAt: number) {
  const [seconds, setSeconds] = useState(() => Math.floor((Date.now() - startedAt) / 1000))
  useEffect(() => {
    const tick = setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000)
    return () => clearInterval(tick)
  }, [startedAt])
  return seconds
}

/** The live "Searching the web… 12s" line in a pending reply. Announced through the panel's status region. */
function StatusLine({ message }: { message: ChatMessage }) {
  const seconds = useElapsedSeconds(message.startedAt)
  const label = interviewActivityLabel(message.activity, { writingUpdates: hasOpenPatchBlock(message.text) })
  return (
    <p className="pg-le-ai-status" data-testid="interview-status" aria-hidden="true">
      <span className="pg-le-ai-dots">
        <span />
        <span />
        <span />
      </span>
      <span className="pg-le-ai-status-label">{label}</span>
      <span className="pg-le-ai-status-time">{seconds}s</span>
    </p>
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
        <div className="pg-le-ai-bubble">
          <span className="sr-only">You: </span>
          <p>{message.text}</p>
        </div>
      </li>
    )
  }

  const visible = stripPatchBlocks(message.text, { streaming: message.streaming })
  const patch = message.patch
  const rows = patch && !message.applied ? describeInterviewUpdates(values, patch.updates) : []
  const changed = rows.filter((r) => r.before !== r.after).length
  // The model sometimes replies with only the patch block; keep the interview moving.
  const fallback =
    !visible && !message.streaming && patch && patch.missingPriorityFields.length > 0
      ? `${patch.updates.length > 0 ? 'Got it. ' : ''}Next, what is the ${fieldName(patch.missingPriorityFields[0]).toLowerCase()}?`
      : ''
  const text = visible || fallback

  return (
    <li className="pg-le-ai-msg pg-le-ai-msg--assistant" data-testid="assistant-message">
      {(text || message.streaming || message.error) && (
        <div className="pg-le-ai-bubble">
          <span className="sr-only">Assistant: </span>
          {text && <p>{text}</p>}
          {message.streaming && <StatusLine message={message} />}
          {message.error && <p className="pg-le-ai-msg-error">{message.error}</p>}
        </div>
      )}

      {patch && (
        <div className="pg-le-ai-patch" data-testid="interview-patch">
          {patch.updates.length > 0 && !message.applied && (
            <section className="pg-le-ai-card" aria-label="Proposed updates">
              <header className="pg-le-ai-card-head">
                <h3 className="pg-le-ai-card-title">Proposed updates</h3>
                <span className="pg-le-ai-card-count">
                  {changed} {changed === 1 ? 'change' : 'changes'}
                </span>
              </header>
              <ul className="pg-le-ai-changes">
                {rows.map((r) => (
                  <li key={r.key}>
                    <span className="pg-le-ai-change-label">{r.label}</span>
                    {r.before && r.before !== r.after && (
                      <span className="pg-le-ai-before">
                        <span className="sr-only">Was: </span>
                        {r.before}
                      </span>
                    )}
                    <span className="pg-le-ai-after">
                      <span className="sr-only">{r.before === r.after ? 'Unchanged: ' : r.before ? 'Becomes: ' : 'New: '}</span>
                      {r.after}
                      {r.before === r.after && <span className="pg-le-ai-same"> Already set</span>}
                    </span>
                  </li>
                ))}
              </ul>
              <button type="button" className="pg-le-btn pg-le-btn--primary pg-le-ai-apply" onClick={onApply}>
                Apply updates to listing
              </button>
              <p className="pg-le-ai-card-note">Fills in the form only. Click Save changes to keep them.</p>
            </section>
          )}
          {message.applied && (
            <p className="pg-le-ai-applied">
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
                <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Applied to the form. Review it, then click Save changes to keep it.
            </p>
          )}
          {patch.problems.length > 0 && (
            <details className="pg-le-ai-problems">
              <summary>
                {patch.problems.length === 1 ? '1 suggestion' : `${patch.problems.length} suggestions`} couldn&apos;t be used
              </summary>
              <p>The assistant sent something the editor can&apos;t fill in, so these were left out:</p>
              <ul>
                {patch.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </details>
          )}
          {patch.updates.length === 0 && patch.problems.length === 0 && patch.missingPriorityFields.length > 0 && (
            <p className="pg-le-ai-quiet">No new facts from that answer yet.</p>
          )}
        </div>
      )}
    </li>
  )
}
