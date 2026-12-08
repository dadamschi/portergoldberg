'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { submitSellerQuestionnaire } from '@/app/seller-questionnaire/actions'
import { useCaptcha } from '@/lib/useCaptcha'
import {
  CONDO_DOCUMENTS,
  FORM_FIELD_PREFIX_DOC,
  MAX_UPLOAD_BYTES_TOTAL,
  QUESTIONNAIRE_AGENTS,
  SECTIONS,
  SENSITIVE_FIELDS,
  UPLOAD_ACCEPT,
  YES_NO,
  buildSummary,
  isFieldName,
  isFieldVisible,
  isSectionVisible,
  validateAnswers,
  validateSection,
  visibleAnswers,
  type AgentKey,
  type Answers,
  type CondoDocumentKey,
  type FieldErrors,
  type FieldName,
  type QuestionField,
  type QuestionSection,
  type SectionId,
} from '@/lib/seller-questionnaire'

const STORAGE_KEY = 'pg-seller-questionnaire:v1'
const REVIEW_STEP = 'review'
type StepId = SectionId | typeof REVIEW_STEP

type SavedProgress = {
  answers: Answers
  stepId: StepId
  savedAt: string
}

type Props = {
  initialAgent: AgentKey | null
  initialAddress: string
  initialUnit: string
}

function isStepId(value: unknown): value is StepId {
  return value === REVIEW_STEP || SECTIONS.some((s) => s.id === value)
}

function loadProgress(): SavedProgress | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return null
    const record = parsed as Record<string, unknown>
    const answers: Answers = {}
    if (typeof record.answers === 'object' && record.answers !== null) {
      for (const [key, value] of Object.entries(record.answers)) {
        if (isFieldName(key) && typeof value === 'string') answers[key] = value
      }
    }
    return {
      answers,
      stepId: isStepId(record.stepId) ? record.stepId : 'contact',
      savedAt: typeof record.savedAt === 'string' ? record.savedAt : '',
    }
  } catch {
    return null
  }
}

function saveProgress(answers: Answers, stepId: StepId): boolean {
  try {
    // Account numbers are never written to the device.
    const safe: Answers = { ...answers }
    for (const name of SENSITIVE_FIELDS) delete safe[name]
    const payload: SavedProgress = { answers: safe, stepId, savedAt: new Date().toISOString() }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
    return true
  } catch {
    return false
  }
}

function clearProgress(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage unavailable (private mode) — nothing to clear.
  }
}

function todayIso(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function sectionHeading(section: QuestionSection): string {
  return section.number ? `${section.number}. ${section.title}` : section.title
}

// =============================================================================
// Field
// =============================================================================

type FieldProps = {
  field: QuestionField
  value: string
  error: string | undefined
  onChange: (name: FieldName, value: string) => void
}

function QuestionInput({ field, value, error, onChange }: FieldProps) {
  const name = field.name as FieldName
  const id = `sq-${name}`
  const errorId = `${id}-error`
  const hintId = `${id}-hint`
  const describedBy = [field.hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined
  const className = [
    'pg-sq-field',
    field.wide ? 'pg-sq-field--wide' : '',
    field.kind === 'age' ? 'pg-sq-field--age' : '',
    field.kind === 'yesno' || field.kind === 'choice' ? 'pg-sq-field--choice' : '',
    error ? 'pg-sq-field--error' : '',
  ]
    .filter(Boolean)
    .join(' ')

  if (field.kind === 'yesno' || field.kind === 'choice') {
    const options = field.kind === 'yesno' ? YES_NO : field.options
    return (
      <fieldset className={className} aria-describedby={describedBy}>
        <legend className="pg-sq-label">
          {field.label}
          {field.required && <span className="pg-sq-required" aria-hidden="true"> *</span>}
        </legend>
        <div className="pg-sq-toggle" role="radiogroup" aria-label={field.label}>
          {options.map((option) => {
            const checked = value === option
            return (
              <label key={option} className={`pg-sq-toggle-option${checked ? ' is-checked' : ''}`}>
                <input
                  type="radio"
                  name={id}
                  value={option}
                  checked={checked}
                  onChange={() => onChange(name, option)}
                  onClick={() => {
                    if (checked) onChange(name, '')
                  }}
                />
                <span>{option}</span>
              </label>
            )
          })}
        </div>
        {field.hint && <p id={hintId} className="pg-sq-hint">{field.hint}</p>}
        {error && <p id={errorId} className="pg-sq-error">{error}</p>}
      </fieldset>
    )
  }

  const inputType =
    field.kind === 'email' ? 'email' : field.kind === 'tel' ? 'tel' : field.kind === 'date' ? 'date' : 'text'
  const autoComplete =
    name === 'email' ? 'email' : name === 'phone' ? 'tel' : name === 'propertyAddress' ? 'street-address' : name === 'sellerNames' ? 'name' : 'off'

  return (
    <div className={className}>
      <label className="pg-sq-label" htmlFor={id}>
        {field.label}
        {field.required && <span className="pg-sq-required" aria-hidden="true"> *</span>}
      </label>
      {field.kind === 'textarea' ? (
        <textarea
          id={id}
          className="pg-sq-input pg-sq-textarea"
          rows={4}
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange(name, e.target.value)}
        />
      ) : (
        <input
          id={id}
          type={inputType}
          className="pg-sq-input"
          value={value}
          required={field.required}
          placeholder={field.placeholder}
          autoComplete={autoComplete}
          inputMode={field.kind === 'tel' ? 'tel' : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange(name, e.target.value)}
        />
      )}
      {field.hint && <p id={hintId} className="pg-sq-hint">{field.hint}</p>}
      {error && <p id={errorId} className="pg-sq-error">{error}</p>}
    </div>
  )
}

// =============================================================================
// Form
// =============================================================================

export function SellerQuestionnaireForm({ initialAgent, initialAddress, initialUnit }: Props) {
  const [answers, setAnswers] = useState<Answers>({})
  const [stepId, setStepId] = useState<StepId>('contact')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [files, setFiles] = useState<Partial<Record<CondoDocumentKey, File>>>({})
  const [hydrated, setHydrated] = useState(false)
  const [saveState, setSaveState] = useState<'idle' | 'saved' | 'unavailable'>('idle')
  const [status, setStatus] = useState<'editing' | 'submitting' | 'done'>('editing')
  const [formError, setFormError] = useState('')
  const [reference, setReference] = useState('')
  const [honeypot, setHoneypot] = useState('')
  const topRef = useRef<HTMLDivElement>(null)
  const captcha = useCaptcha()
  const agent = initialAgent ? QUESTIONNAIRE_AGENTS[initialAgent] : null

  // Restore saved progress, then apply link prefill to empty fields.
  useEffect(() => {
    const saved = loadProgress()
    const next: Answers = { ...(saved?.answers ?? {}) }
    if (!next.propertyAddress && initialAddress) next.propertyAddress = initialAddress
    if (!next.unit && initialUnit) next.unit = initialUnit
    if (!next.date) next.date = todayIso()
    setAnswers(next)
    if (saved) setStepId(saved.stepId)
    setHydrated(true)
  }, [initialAddress, initialUnit])

  useEffect(() => {
    if (!hydrated || status === 'done') return
    setSaveState(saveProgress(answers, stepId) ? 'saved' : 'unavailable')
  }, [answers, stepId, hydrated, status])

  const steps = useMemo<StepId[]>(
    () => [...SECTIONS.filter((s) => isSectionVisible(s, answers)).map((s) => s.id), REVIEW_STEP],
    [answers],
  )
  const activeStep: StepId = steps.includes(stepId) ? stepId : 'contact'
  const stepIndex = steps.indexOf(activeStep)
  const section: QuestionSection | undefined = SECTIONS.find((s) => s.id === activeStep)

  const goTo = useCallback((id: StepId) => {
    setStepId(id)
    setFormError('')
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  const handleChange = useCallback((name: FieldName, value: string) => {
    setAnswers((prev) => ({ ...prev, [name]: value }))
    setErrors((prev) => {
      if (!prev[name]) return prev
      const next = { ...prev }
      delete next[name]
      return next
    })
  }, [])

  const handleNext = () => {
    if (section) {
      const sectionErrors = validateSection(section, answers)
      if (Object.keys(sectionErrors).length > 0) {
        setErrors((prev) => ({ ...prev, ...sectionErrors }))
        setFormError('Please fix the highlighted fields.')
        return
      }
    }
    const next = steps[stepIndex + 1]
    if (next) goTo(next)
  }

  const handleBack = () => {
    const prev = steps[stepIndex - 1]
    if (prev) goTo(prev)
  }

  const handleStepClick = (id: StepId) => {
    // Can jump back freely; jumping forward requires the contact step to be valid.
    const contactErrors = validateSection(SECTIONS[0], answers)
    if (steps.indexOf(id) > 0 && Object.keys(contactErrors).length > 0) {
      setErrors((prev) => ({ ...prev, ...contactErrors }))
      goTo('contact')
      setFormError('Please fill in your contact details first.')
      return
    }
    goTo(id)
  }

  const totalUploadBytes = Object.values(files).reduce((sum, f) => sum + (f?.size ?? 0), 0)

  const handleFile = (key: CondoDocumentKey, file: File | null) => {
    setFiles((prev) => {
      const next = { ...prev }
      if (file) next[key] = file
      else delete next[key]
      return next
    })
  }

  const handleSubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (activeStep !== REVIEW_STEP) {
      handleNext()
      return
    }

    const allErrors = validateAnswers(visibleAnswers(answers))
    if (Object.keys(allErrors).length > 0) {
      setErrors(allErrors)
      const firstBad = SECTIONS.find((s) => Object.keys(validateSection(s, answers)).length > 0)
      if (firstBad) goTo(firstBad.id)
      setFormError('Please fix the highlighted fields.')
      return
    }
    if (!captcha.isValid) {
      setFormError('Please answer the math question correctly.')
      return
    }
    if (totalUploadBytes > MAX_UPLOAD_BYTES_TOTAL) {
      setFormError('Your PDFs are larger than 4 MB in total. Please remove some and email them to your agent instead.')
      return
    }

    setStatus('submitting')
    setFormError('')
    const formData = new FormData()
    formData.set('answers', JSON.stringify(visibleAnswers(answers)))
    formData.set('website', honeypot)
    if (initialAgent) formData.set('agent', initialAgent)
    if (answers.isAssociation === 'Yes') {
      for (const [key, file] of Object.entries(files)) {
        if (file) formData.set(`${FORM_FIELD_PREFIX_DOC}${key}`, file)
      }
    }

    try {
      const result = await submitSellerQuestionnaire(formData)
      if (result.ok) {
        clearProgress()
        setReference(result.reference)
        setStatus('done')
        topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        return
      }
      setStatus('editing')
      setFormError(result.message)
      if (result.fieldErrors) {
        setErrors(result.fieldErrors)
        const firstBad = SECTIONS.find((s) => sectionHasError(s, result.fieldErrors ?? {}))
        if (firstBad) goTo(firstBad.id)
      }
    } catch (err) {
      setStatus('editing')
      captcha.reset()
      const detail = process.env.NODE_ENV !== 'production' && err instanceof Error ? ` (${err.message})` : ''
      setFormError(
        `We couldn’t submit your questionnaire. Your answers are still saved on this device — please try again, or call us.${detail}`,
      )
    }
  }

  if (status === 'done') {
    return (
      <div className="pg-sq-shell" ref={topRef}>
        <div className="pg-sq-card pg-sq-confirmation" role="status">
          <div className="pg-sq-check" aria-hidden="true">✓</div>
          <h2>Thank you — we’ve got it.</h2>
          <p>
            Your questionnaire for <strong>{answers.propertyAddress}{answers.unit ? `, Unit ${answers.unit}` : ''}</strong> is
            with {agent ? agent.name : 'Samantha and Lauren'}. We’ll review it and follow up if we have questions.
          </p>
          <p className="pg-sq-reference">Reference: {reference}</p>
          <ul className="pg-sq-next">
            <li>We’ll ask for your alarm code by phone closer to showings.</li>
            {answers.isAssociation === 'Yes' && (
              <li>Any association PDFs you didn’t upload can be emailed to us directly.</li>
            )}
          </ul>
          <AgentContacts />
        </div>
      </div>
    )
  }

  return (
    <div className="pg-sq-shell" ref={topRef}>
      <nav className="pg-sq-steps" aria-label="Questionnaire sections">
        <p className="pg-sq-steps-mobile">
          Step {stepIndex + 1} of {steps.length}
          <span> · {section ? section.title : 'Review & Submit'}</span>
        </p>
        <div className="pg-sq-progress" aria-hidden="true">
          <div className="pg-sq-progress-bar" style={{ width: `${((stepIndex + 1) / steps.length) * 100}%` }} />
        </div>
        <ol>
          {steps.map((id, i) => {
            const s = SECTIONS.find((x) => x.id === id)
            const label = s ? s.title : 'Review'
            const current = id === activeStep
            return (
              <li key={id}>
                <button
                  type="button"
                  className={`pg-sq-step${current ? ' is-current' : ''}${i < stepIndex ? ' is-done' : ''}`}
                  aria-current={current ? 'step' : undefined}
                  onClick={() => handleStepClick(id)}
                >
                  <span className="pg-sq-step-num">{s?.number ?? (s ? '•' : '✓')}</span>
                  <span className="pg-sq-step-label">{label}</span>
                </button>
              </li>
            )
          })}
        </ol>
      </nav>

      <form className="pg-sq-card" onSubmit={handleSubmit} noValidate>
        {/* Honeypot — hidden from people, tempting to bots. */}
        <div className="pg-sq-hp" aria-hidden="true">
          <label htmlFor="sq-website">Website</label>
          <input
            id="sq-website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
          />
        </div>

        {section ? (
          <>
            <header className="pg-sq-section-header">
              {section.number !== null && <span className="pg-sq-badge">{section.number}</span>}
              <div>
                <h2>{section.title}</h2>
                {section.subtitle && <p>{section.subtitle}</p>}
              </div>
            </header>
            {section.id === 'contact' && agent && (
              <p className="pg-sq-agent-note">Sent by {agent.name}. Your answers go straight to our team.</p>
            )}
            <div className={`pg-sq-grid${section.id === 'appliances' ? ' pg-sq-grid--3' : ''}`}>
              {section.items.map((item) => {
                if (item.kind === 'heading') {
                  return <h3 key={item.label} className="pg-sq-subheading">{item.label}</h3>
                }
                if (item.kind === 'note') {
                  return (
                    <div key={item.label} className="pg-sq-note pg-sq-field--wide">
                      <strong>{item.label}</strong>
                      <p>{item.body}</p>
                    </div>
                  )
                }
                if (!isFieldVisible(item, answers)) return null
                const name = item.name as FieldName
                return (
                  <QuestionInput
                    key={name}
                    field={item}
                    value={answers[name] ?? ''}
                    error={errors[name]}
                    onChange={handleChange}
                  />
                )
              })}
            </div>
            {section.id === 'association' && (
              <CondoUploads files={files} totalBytes={totalUploadBytes} onChange={handleFile} />
            )}
          </>
        ) : (
          <ReviewStep answers={answers} files={files} onEdit={goTo} />
        )}

        {activeStep === REVIEW_STEP && (
          <div className="pg-sq-captcha">
            <label htmlFor="sq-captcha" className="pg-sq-label">
              Quick check: {captcha.question}
            </label>
            <input
              id="sq-captcha"
              type="text"
              inputMode="numeric"
              className="pg-sq-input"
              value={captcha.answer}
              onChange={(e) => captcha.setAnswer(e.target.value)}
              placeholder="Your answer"
              autoComplete="off"
            />
          </div>
        )}

        {formError && (
          <p className="pg-sq-form-error" role="alert">
            {formError}
          </p>
        )}

        <div className="pg-sq-actions">
          <button type="button" className="pg-sq-btn pg-sq-btn--ghost" onClick={handleBack} disabled={stepIndex === 0}>
            Back
          </button>
          <span className="pg-sq-saved" aria-live="polite">
            {saveState === 'saved' && 'Progress saved on this device'}
            {saveState === 'unavailable' && 'Progress can’t be saved in this browser'}
          </span>
          {activeStep === REVIEW_STEP ? (
            <button type="submit" className="pg-sq-btn pg-sq-btn--primary" disabled={status === 'submitting'}>
              {status === 'submitting' ? 'Submitting…' : 'Submit questionnaire'}
            </button>
          ) : (
            <button type="submit" className="pg-sq-btn pg-sq-btn--primary">
              {steps[stepIndex + 1] === REVIEW_STEP ? 'Review answers' : 'Next'}
            </button>
          )}
        </div>
      </form>
    </div>
  )
}

function sectionHasError(section: QuestionSection, errors: FieldErrors): boolean {
  return section.items.some((item) => 'name' in item && Boolean(errors[item.name as FieldName]))
}

// =============================================================================
// Sub-components
// =============================================================================

type CondoUploadsProps = {
  files: Partial<Record<CondoDocumentKey, File>>
  totalBytes: number
  onChange: (key: CondoDocumentKey, file: File | null) => void
}

function CondoUploads({ files, totalBytes, onChange }: CondoUploadsProps) {
  const over = totalBytes > MAX_UPLOAD_BYTES_TOTAL
  return (
    <div className="pg-sq-uploads">
      <h3 className="pg-sq-subheading">Please have these ready as PDFs</h3>
      <p className="pg-sq-hint">
        Optional: attach them here (PDF, up to 4 MB total) and we’ll receive them by email. Larger files? Just email
        them to your agent.
      </p>
      <ul>
        {CONDO_DOCUMENTS.map((doc) => {
          const file = files[doc.key]
          const id = `sq-doc-${doc.key}`
          return (
            <li key={doc.key} className="pg-sq-upload">
              <span className="pg-sq-upload-label">{doc.label}</span>
              {file ? (
                <span className="pg-sq-upload-file">
                  {file.name} <em>({formatBytes(file.size)})</em>
                  <button type="button" className="pg-sq-link" onClick={() => onChange(doc.key, null)}>
                    Remove
                  </button>
                </span>
              ) : (
                <>
                  <label htmlFor={id} className="pg-sq-btn pg-sq-btn--small">
                    Choose PDF
                  </label>
                  <input
                    id={id}
                    type="file"
                    accept={UPLOAD_ACCEPT}
                    className="pg-sq-file-input"
                    onChange={(e) => onChange(doc.key, e.target.files?.[0] ?? null)}
                  />
                </>
              )}
            </li>
          )
        })}
      </ul>
      {totalBytes > 0 && (
        <p className={over ? 'pg-sq-error' : 'pg-sq-hint'}>
          {formatBytes(totalBytes)} of 4 MB{over ? ' — too large, please remove a file and email it instead.' : ''}
        </p>
      )}
    </div>
  )
}

type ReviewStepProps = {
  answers: Answers
  files: Partial<Record<CondoDocumentKey, File>>
  onEdit: (id: StepId) => void
}

function ReviewStep({ answers, files, onEdit }: ReviewStepProps) {
  const summary = buildSummary(answers)
  const visibleSections = SECTIONS.filter((s) => isSectionVisible(s, answers))
  const uploaded = answers.isAssociation === 'Yes' ? CONDO_DOCUMENTS.filter((d) => files[d.key]) : []
  return (
    <div className="pg-sq-review">
      <header className="pg-sq-section-header">
        <div>
          <h2>Review &amp; Submit</h2>
          <p>Check your answers below. Account numbers are shown masked.</p>
        </div>
      </header>
      {visibleSections.map((section) => {
        const block = summary.find((b) => b.title === sectionHeading(section))
        return (
          <section key={section.id} className="pg-sq-review-section">
            <div className="pg-sq-review-head">
              <h3>{sectionHeading(section)}</h3>
              <button type="button" className="pg-sq-link" onClick={() => onEdit(section.id)}>
                Edit
              </button>
            </div>
            {block ? (
              <dl>
                {block.rows.map((row) => (
                  <div key={row.label} className="pg-sq-review-row">
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="pg-sq-hint">Nothing entered — that’s fine.</p>
            )}
          </section>
        )
      })}
      {uploaded.length > 0 && (
        <section className="pg-sq-review-section">
          <h3>Attached PDFs</h3>
          <p>{uploaded.map((d) => d.label).join(', ')}</p>
        </section>
      )}
    </div>
  )
}

function AgentContacts() {
  return (
    <aside className="pg-sq-contacts" aria-label="Questions">
      <p className="pg-sq-contacts-title">
        Questions? <span>We’re happy to help.</span>
      </p>
      <div className="pg-sq-contacts-grid">
        {Object.values(QUESTIONNAIRE_AGENTS).map((a) => (
          <div key={a.email}>
            <strong>{a.name}</strong>
            <span>Vice President, Sales</span>
            <a href={`tel:${a.phone.replace(/\D/g, '')}`}>{a.phone}</a>
            <a href={`mailto:${a.email}`}>{a.email}</a>
          </div>
        ))}
      </div>
    </aside>
  )
}
