'use client'

import { useRouter } from 'next/navigation'
import { useRef, useState, type FormEvent } from 'react'
import { upload } from '@vercel/blob/client'
import type { ImportReport } from '@/lib/brochure/import'
import type { ImportEvent, ImportRequest } from '@/lib/brochure/import-events'
import {
  SLUG_PATTERN,
  UNIT_STATUSES,
  UNIT_STATUS_LABELS,
  importSettingsSchema,
  type ImportSettings,
  type UnitStatus,
} from '@/lib/brochure/settings'

const MAX_PDF_BYTES = 50 * 1024 * 1024

type CorrectionRow = { from: string; to: string; skip: string; reason: string }

type Status =
  | { kind: 'idle' }
  | { kind: 'running'; steps: string[] }
  | { kind: 'failed'; steps: string[]; message: string; problems: string[] }
  | { kind: 'done'; steps: string[]; report: ImportReport }

/** "1658 N. Burling St" → "1658-n-burling-st" */
function slugFromAddress(address: string): string {
  return address
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function uploadName(file: File, role: string): string {
  const base = file.name.replace(/\.pdf$/i, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || role
  return `property-import/${role}-${base}.pdf`
}

function checkPdf(file: File | null, label: string, required: boolean): string | null {
  if (!file) return required ? `Choose the ${label} PDF.` : null
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) return `The ${label} must be a PDF file.`
  if (file.size > MAX_PDF_BYTES) return `The ${label} is larger than 50 MB.`
  return null
}

async function readEvents(response: Response, onEvent: (event: ImportEvent) => void): Promise<void> {
  if (!response.body) throw new Error('The server sent no response.')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += value
    let newline = buffer.indexOf('\n')
    while (newline !== -1) {
      const line = buffer.slice(0, newline).trim()
      buffer = buffer.slice(newline + 1)
      if (line) onEvent(JSON.parse(line) as ImportEvent)
      newline = buffer.indexOf('\n')
    }
  }
}

function ReportSummary({ report }: { report: ImportReport }) {
  const changed = report.changes.filter((change) => change.status !== 'unchanged')
  return (
    <div className="pg-pi-result pg-pi-result--ok" role="status">
      <p className="pg-pi-result-title">
        {report.outcome === 'unchanged' ? 'No changes: the drafts already match this brochure.' : 'Imported. Drafts are saved; nothing is published yet.'}
      </p>
      <ul className="pg-pi-result-list">
        <li>
          {report.reusedAnswer
            ? 'Reused the saved AI answer for these PDFs.'
            : `Read by ${report.model}${report.costUsd === null ? '' : ` ($${report.costUsd.toFixed(3)})`}.`}{' '}
          Every copied word was found in the PDF.
        </li>
        {changed.map((change) => (
          <li key={change.id}>
            {change.label === 'development' ? 'Building page' : change.label.replace(/^unit /, 'Unit ')}:{' '}
            {change.status === 'new' ? 'new' : `${change.fields.length} change(s)`}
          </li>
        ))}
        {report.staleUnits.map((stale) => (
          <li key={stale.id}>
            Unit {stale.unitNumber} is no longer in the brochure.{' '}
            {stale.live
              ? 'It is still on the website. If it should go, use "Take off the website" in the units table.'
              : stale.draftDeleted
                ? 'It was never published, so its draft was removed.'
                : 'It was left as it is.'}
          </li>
        ))}
        {report.settingsChanged && <li>Settings saved.</li>}
      </ul>
      {report.warnings.length > 0 && (
        <ul className="pg-pi-warnings">
          {report.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

type Props = (
  | { mode: 'new' }
  | {
      mode: 'update'
      settings: ImportSettings
      /** The property being updated, as its address: shown on the button so it is clear what gets replaced. */
      name: string
      /** The renderings PDF the last import used, if it used one. */
      lastRenderings: string | null
    }
) & { uploadsReady: boolean }

type Uploaded = { pathname: string; fileName: string }

export default function PropertyImportForm(props: Props) {
  const router = useRouter()
  const initial = props.mode === 'update' ? props.settings : null
  const [address, setAddress] = useState('')
  const [slug, setSlug] = useState(initial?.slug ?? '')
  const [slugEdited, setSlugEdited] = useState(false)
  const [isHalcyonProject, setIsHalcyonProject] = useState(initial?.isHalcyonProject ?? false)
  const [unitStatus, setUnitStatus] = useState<UnitStatus>(initial?.unitStatus ?? 'coming')
  const [corrections, setCorrections] = useState<CorrectionRow[]>(
    initial?.corrections.map((c) => ({ from: c.from, to: c.to, skip: c.skipWhenFollowedBy.join(', '), reason: c.reason })) ?? []
  )
  const [brochure, setBrochure] = useState<File | null>(null)
  const [renderings, setRenderings] = useState<File | null>(null)
  const [fresh, setFresh] = useState(false)
  // Offered only after an import stopped because the brochure is for another address.
  const [addressChangeOffered, setAddressChangeOffered] = useState(false)
  const [allowAddressChange, setAllowAddressChange] = useState(false)
  const [formErrors, setFormErrors] = useState<string[]>([])
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  // Files already in the upload store, so trying again after a failed import does not upload them again.
  // The server deletes them after a successful import.
  const uploaded = useRef(new Map<File, Uploaded>())

  const running = status.kind === 'running'

  const updateCorrection = (index: number, patch: Partial<CorrectionRow>) =>
    setCorrections((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)))

  const addStep = (message: string) =>
    setStatus((current) => (current.kind === 'running' ? { kind: 'running', steps: [...current.steps, message] } : current))
  /** Rewrites the last step while it is still `step` (a late progress event must not overwrite the next step). */
  const updateStep = (step: string, message: string) =>
    setStatus((current) =>
      current.kind === 'running' && current.steps.at(-1)?.startsWith(step) ? { kind: 'running', steps: [...current.steps.slice(0, -1), message] } : current
    )

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const settingsResult = importSettingsSchema.safeParse({
      slug,
      unitStatus,
      isHalcyonProject,
      corrections: corrections.map((row) => ({
        from: row.from,
        to: row.to,
        skipWhenFollowedBy: row.skip.split(',').map((item) => item.trim()).filter(Boolean),
        reason: row.reason,
      })),
    })
    const errors = [
      ...(settingsResult.success ? [] : settingsResult.error.issues.map((issue) => issue.message)),
      checkPdf(brochure, 'brochure', true),
      checkPdf(renderings, 'renderings', false),
    ].filter((error): error is string => error !== null)
    setFormErrors([...new Set(errors)])
    if (!settingsResult.success || errors.length > 0 || !brochure) return

    const steps: string[] = []
    setStatus({ kind: 'running', steps })
    try {
      const uploadOne = async (file: File, role: string, label: string): Promise<Uploaded> => {
        const earlier = uploaded.current.get(file)
        if (earlier) {
          addStep(`Using the ${label} you uploaded a moment ago`)
          return earlier
        }
        const step = `Uploading the ${label} (${(file.size / 1024 / 1024).toFixed(1)} MB)`
        addStep(step)
        try {
          const blob = await upload(uploadName(file, role), file, {
            access: 'private',
            handleUploadUrl: '/api/property-import/upload',
            contentType: 'application/pdf',
            multipart: file.size > 8 * 1024 * 1024,
            onUploadProgress: ({ percentage }) => updateStep(step, `${step}: ${Math.round(percentage)}%`),
          })
          const result = { pathname: blob.pathname, fileName: file.name }
          uploaded.current.set(file, result)
          return result
        } catch (error) {
          throw new Error(`The ${label} could not be uploaded. Check the connection and try again. (${error instanceof Error ? error.message : String(error)})`)
        }
      }
      const request: ImportRequest = {
        mode: props.mode,
        settings: settingsResult.data,
        brochure: await uploadOne(brochure, 'brochure', 'brochure'),
        renderings: renderings ? await uploadOne(renderings, 'renderings', 'renderings') : null,
        fresh,
        allowAddressChange,
      }
      const response = await fetch('/api/property-import/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      })
      if (response.status === 401) {
        throw new Error('You are logged out. Open Property Import in a new tab, log in, then come back here and click the import button again.')
      }
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null
        throw new Error(body?.error ?? `The import could not start (HTTP ${response.status}).`)
      }
      let finished = false
      await readEvents(response, (importEvent) => {
        if (importEvent.type === 'progress') addStep(importEvent.message)
        if (importEvent.type === 'failed') {
          finished = true
          if (importEvent.code === 'address-changed') setAddressChangeOffered(true)
          // The uploads are gone (they expire after a day): upload them again next time.
          if (importEvent.code === 'upload-missing') uploaded.current.clear()
          setStatus((current) => ({ kind: 'failed', steps: current.kind === 'running' ? current.steps : [], message: importEvent.message, problems: importEvent.problems }))
        }
        if (importEvent.type === 'done') {
          finished = true
          // The server deleted the uploads after the import.
          uploaded.current.clear()
          setAllowAddressChange(false)
          setAddressChangeOffered(false)
          setStatus((current) => ({ kind: 'done', steps: current.kind === 'running' ? current.steps : [], report: importEvent.report }))
          if (props.mode === 'new') router.push(`/client/property-import/${importEvent.report.slug}?imported=1`)
          else router.refresh()
        }
      })
      if (!finished) {
        throw new Error(
          'The connection closed before the import reported back. It may still have finished: wait a minute, then reload this page (or look in the Property Import list) before you import again.'
        )
      }
    } catch (error) {
      setStatus((current) => ({
        kind: 'failed',
        steps: current.kind === 'running' ? current.steps : [],
        message: error instanceof Error ? error.message : 'The import failed.',
        problems: [],
      }))
    }
  }

  return (
    <form className="pg-pi-form" onSubmit={onSubmit} noValidate>
      <fieldset className="pg-pi-fieldset" disabled={running}>
        <legend>Settings</legend>
        {props.mode === 'new' ? (
          <>
            <label className="pg-pi-field">
              <span>Building address</span>
              <input
                type="text"
                value={address}
                placeholder="1658 N Burling"
                onChange={(e) => {
                  setAddress(e.target.value)
                  if (!slugEdited) setSlug(slugFromAddress(e.target.value))
                }}
              />
            </label>
            <label className="pg-pi-field">
              <span>Web address</span>
              <span className="pg-pi-slug">
                <span className="pg-pi-slug-prefix">/inventory/</span>
                <input
                  type="text"
                  value={slug}
                  required
                  pattern={SLUG_PATTERN.source}
                  onChange={(e) => {
                    setSlugEdited(true)
                    setSlug(e.target.value)
                  }}
                />
              </span>
              <small>Can&apos;t be changed after the first import.</small>
            </label>
          </>
        ) : (
          <p className="pg-pi-field">
            <span>Web address</span>
            <code>/inventory/{slug}</code>
          </p>
        )}
        <label className="pg-pi-check">
          <input type="checkbox" checked={isHalcyonProject} onChange={(e) => setIsHalcyonProject(e.target.checked)} />
          <span>Halcyon project (shows the Halcyon craftsmanship section)</span>
        </label>
        <label className="pg-pi-field">
          <span>Status for newly imported units</span>
          <select value={unitStatus} onChange={(e) => setUnitStatus(e.target.value as UnitStatus)}>
            {UNIT_STATUSES.map((value) => (
              <option key={value} value={value}>
                {UNIT_STATUS_LABELS[value]}
              </option>
            ))}
          </select>
          <small>Existing units keep their own status; edit it in the units table.</small>
        </label>

        <div className="pg-pi-corrections">
          <p className="pg-pi-subhead">Copy corrections</p>
          <p className="pg-pi-help">Replace wording from the PDF everywhere it appears, for example a company&apos;s new name.</p>
          {corrections.map((row, index) => (
            <div className="pg-pi-correction" key={index}>
              <label className="pg-pi-field">
                <span>Replace</span>
                <input type="text" value={row.from} onChange={(e) => updateCorrection(index, { from: e.target.value })} />
              </label>
              <label className="pg-pi-field">
                <span>With</span>
                <input type="text" value={row.to} onChange={(e) => updateCorrection(index, { to: e.target.value })} />
              </label>
              <label className="pg-pi-field">
                <span>Skip when followed by (comma-separated)</span>
                <input type="text" value={row.skip} placeholder="Group, and Design Group" onChange={(e) => updateCorrection(index, { skip: e.target.value })} />
              </label>
              <label className="pg-pi-field">
                <span>Reason</span>
                <input type="text" value={row.reason} onChange={(e) => updateCorrection(index, { reason: e.target.value })} />
              </label>
              <button type="button" className="pg-pi-link-button" onClick={() => setCorrections((rows) => rows.filter((_, i) => i !== index))}>
                Remove correction
              </button>
            </div>
          ))}
          <button type="button" className="pg-pi-button pg-pi-button--secondary" onClick={() => setCorrections((rows) => [...rows, { from: '', to: '', skip: '', reason: '' }])}>
            Add correction
          </button>
        </div>
      </fieldset>

      <fieldset className="pg-pi-fieldset" disabled={running}>
        <legend>{props.mode === 'new' ? 'Upload' : 'Re-import'}</legend>
        <label className="pg-pi-field">
          <span>Brochure PDF (required)</span>
          <input type="file" accept="application/pdf,.pdf" onChange={(e) => setBrochure(e.target.files?.[0] ?? null)} />
        </label>
        <label className="pg-pi-field">
          <span>Renderings PDF (optional)</span>
          <input type="file" accept="application/pdf,.pdf" onChange={(e) => setRenderings(e.target.files?.[0] ?? null)} />
          {props.mode === 'update' && props.lastRenderings && (
            <small>
              The last import also used {props.lastRenderings}. Choose it again here, or the pictures that came from it will be removed.
            </small>
          )}
        </label>
        {props.mode === 'update' && (
          <label className="pg-pi-check">
            <input type="checkbox" checked={fresh} onChange={(e) => setFresh(e.target.checked)} />
            <span>Ask the AI to read the PDFs again (only if the last answer was wrong)</span>
          </label>
        )}
        {props.mode === 'update' && addressChangeOffered && (
          <label className="pg-pi-check">
            <input type="checkbox" checked={allowAddressChange} onChange={(e) => setAllowAddressChange(e.target.checked)} />
            <span>The address on the brochure changed (import it into this property anyway)</span>
          </label>
        )}
        <p className="pg-pi-help">
          Up to 50 MB each. Settings are saved with a successful import. The import takes a minute or two.
          {props.mode === 'update' && ' It only writes drafts: the website does not change until you click Approve & Publish.'}
        </p>
      </fieldset>

      {formErrors.length > 0 && (
        <ul className="pg-pi-errors" role="alert">
          {formErrors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      )}

      {!props.uploadsReady && (
        <p className="pg-pi-errors" role="alert">
          Uploads are not set up on this server (PORTERGOLDBERG_BLOB_READ_WRITE_TOKEN is missing), so imports can&apos;t run here.
        </p>
      )}

      <button type="submit" className="pg-pi-button" disabled={running || !props.uploadsReady}>
        {running ? 'Importing…' : props.mode === 'new' ? 'Import brochure' : `Re-import brochure for ${props.name}`}
      </button>

      {status.kind !== 'idle' && status.steps.length > 0 && (
        <ol className="pg-pi-steps" aria-live="polite">
          {status.steps.map((step, index) => (
            <li key={index} className={running && index === status.steps.length - 1 ? 'pg-pi-step--active' : undefined}>
              {step}
            </li>
          ))}
        </ol>
      )}
      {status.kind === 'failed' && (
        <div className="pg-pi-result pg-pi-result--error" role="alert">
          <p className="pg-pi-result-title">{status.message}</p>
          {status.problems.length > 0 && (
            <ul className="pg-pi-result-list">
              {status.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          )}
          {status.problems.length > 0 && props.mode === 'update' && (
            <p className="pg-pi-help">If the PDF is right and the AI misread it, tick &ldquo;Ask the AI to read the PDFs again&rdquo; and import again.</p>
          )}
        </div>
      )}
      {status.kind === 'done' && <ReportSummary report={status.report} />}
    </form>
  )
}
