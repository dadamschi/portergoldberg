'use client'

import { useEffect, useRef, useState } from 'react'
import { ALLOWED_IMAGE_MIME_TYPES, MAX_PDF_BYTES, emptyImage, emptyUnit, type ListingFormValues, type UnitRow } from '@/lib/listing-editor'
import { applyListingUpdates, buildListingSnapshot, type ListingPatch, type ListingUpdate } from '@/lib/listing-patch'
import { attachFloorPlan } from '@/lib/floor-plans/reading'
import { formatAiUsage, parseAiUsage, readAiRouteJson, type AiUsage } from '@/lib/ai-result'
import {
  SOURCE_IMAGE_MAX_EDGE,
  SOURCE_MAX_BODY_BYTES,
  SOURCE_MAX_FILES,
  SOURCE_MAX_TEXT_CHARS,
  formatBytes,
  parseSourceReading,
  sourcePatch,
  type SourceFileReading,
  type SourceReading,
} from '@/lib/source-material'
import { AppliedNote, PatchProblems, ProposedUpdates, fieldName } from './ProposedUpdates'
import { toJpeg, uploadImage } from './upload'

/** A file the agent added: the original (kept for a floor plan upload) and what is sent to the reader. */
type SourceItem = { id: number; original: File; sent: File; previewUrl: string | null }

type Result = { id: number; reading: SourceReading; patch: ListingPatch; usage: AiUsage; items: SourceItem[]; applied: boolean }

type State =
  | { kind: 'idle' }
  | { kind: 'loading'; startedAt: number }
  | { kind: 'error'; message: string }
  | { kind: 'result'; result: Result }

const ACCEPT = ['application/pdf', ...ALLOWED_IMAGE_MIME_TYPES].join(',')
// Room for the form fields and multipart framing.
const FORM_OVERHEAD_BYTES = 8 * 1024

async function prepare(file: File, id: number): Promise<SourceItem> {
  if (file.type === 'application/pdf') {
    if (file.size > MAX_PDF_BYTES)
      throw new Error(
        `${file.name} is larger than ${MAX_PDF_BYTES / 1024 / 1024} MB. Send the pages you need as a smaller PDF or as images.`
      )
    return { id, original: file, sent: file, previewUrl: null }
  }
  if (!(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(file.type)) {
    throw new Error(`${file.name}: "${file.type || 'unknown type'}" can't be read. Add PDFs or JPEG, PNG, WebP, GIF or AVIF images.`)
  }
  // Downscaled and re-encoded: smaller requests, and the reader only needs to read the text.
  return { id, original: file, sent: await toJpeg(file, SOURCE_IMAGE_MAX_EDGE), previewUrl: URL.createObjectURL(file) }
}

/** Opens the editor sections around a unit and scrolls to it. */
function revealUnit(unitKey: string) {
  const el = document.getElementById(`unit-${unitKey}`)
  if (!el) return
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement) node.open = true
  }
  const details = el.querySelector('details')
  if (details) details.open = true
  el.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}

/**
 * "Source material": the agent pastes text and adds PDFs / images, the reader drafts listing fields
 * as proposed updates (review, Apply, then Save), and floor plan images it finds are offered to the
 * units' floor plan readers. Files are sent once and never stored.
 */
export function SourceMaterialPanel({
  listingId,
  values,
  onApply,
}: {
  listingId: string
  values: ListingFormValues
  onApply: (next: ListingFormValues) => void
}) {
  const [text, setText] = useState('')
  const [items, setItems] = useState<SourceItem[]>([])
  const [preparing, setPreparing] = useState(false)
  const [pickError, setPickError] = useState<string | null>(null)
  const [state, setState] = useState<State>({ kind: 'idle' })
  const [dragging, setDragging] = useState(false)
  const nextId = useRef(1)
  const abortRef = useRef<AbortController | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const valuesRef = useRef(values)
  // Object URLs still shown by the file list or a result; revoked on unmount.
  const urlsRef = useRef(new Set<string>())

  useEffect(() => {
    valuesRef.current = values
  }, [values])

  useEffect(() => {
    const urls = urlsRef.current
    return () => {
      abortRef.current?.abort()
      urls.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [])

  const bytes = items.reduce((n, i) => n + i.sent.size, 0) + new Blob([text]).size + FORM_OVERHEAD_BYTES
  const overBudget = bytes > SOURCE_MAX_BODY_BYTES
  const empty = text.trim() === '' && items.length === 0
  const loading = state.kind === 'loading'

  async function addFiles(files: File[]) {
    if (files.length === 0) return
    setPickError(null)
    if (items.length + files.length > SOURCE_MAX_FILES) {
      setPickError(`At most ${SOURCE_MAX_FILES} files can be read at once.`)
      return
    }
    setPreparing(true)
    const added: SourceItem[] = []
    try {
      for (const file of files) {
        const item = await prepare(file, nextId.current++)
        if (item.previewUrl) urlsRef.current.add(item.previewUrl)
        added.push(item)
      }
    } catch (error) {
      setPickError(error instanceof Error ? error.message : String(error))
    } finally {
      // Files prepared before a failure are still added.
      if (added.length > 0) setItems((all) => [...all, ...added])
      setPreparing(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  function removeItem(id: number) {
    setItems((all) => all.filter((i) => i.id !== id))
  }

  async function read() {
    if (empty || overBudget || loading) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setState({ kind: 'loading', startedAt: Date.now() })
    const sentItems = items
    try {
      const body = new FormData()
      body.set('currentListing', JSON.stringify(buildListingSnapshot(valuesRef.current)))
      if (text.trim()) body.set('text', text)
      for (const item of sentItems) body.append('files', item.sent, item.original.name)
      const res = await fetch(`/api/listings/${encodeURIComponent(listingId)}/sources`, { method: 'POST', body, signal: controller.signal })
      const data = await readAiRouteJson(res, 'Reading the source material failed')
      const reading = parseSourceReading(data.reading)
      setState({
        kind: 'result',
        result: {
          id: nextId.current++,
          reading,
          patch: sourcePatch(reading, valuesRef.current),
          usage: parseAiUsage(data.usage),
          items: sentItems,
          applied: false,
        },
      })
    } catch (error) {
      if (controller.signal.aborted) return
      setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
    } finally {
      if (abortRef.current === controller) abortRef.current = null
    }
  }

  function cancel() {
    abortRef.current?.abort()
    setState({ kind: 'idle' })
  }

  function clearAll() {
    setText('')
    setItems([])
    setPickError(null)
    setState({ kind: 'idle' })
  }

  function apply(result: Result, updates: ListingUpdate[]) {
    try {
      onApply(applyListingUpdates(valuesRef.current, updates))
      setState({ kind: 'result', result: { ...result, applied: true } })
    } catch (error) {
      setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  return (
    <section
      className={`pg-le-fieldset pg-le-src${dragging ? ' pg-le-src--drop' : ''}`}
      aria-labelledby="pg-le-src-title"
      data-testid="source-material"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget instanceof Node ? e.relatedTarget : null)) setDragging(false)
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setDragging(false)
        if (!loading) void addFiles(Array.from(e.dataTransfer.files))
      }}
    >
      <h2 id="pg-le-src-title" className="pg-le-src-title">
        Fill in from source material
      </h2>
      <p className="pg-le-hint">
        Paste text, or add or drop PDFs and images: MLS sheets, brochures, spec sheets, flyers, screenshots. The reader drafts the listing
        fields it finds for you to review. Floor plans it finds go to the unit&apos;s floor plan reader. Files are read once and not stored.
      </p>
      <ol className="pg-le-src-steps" aria-label="How suggestions work">
        <li>Add material and click Read</li>
        <li>Untick anything wrong, then Apply</li>
        <li>Check the form and click Save changes</li>
      </ol>

      <div className="pg-le-field">
        <label htmlFor="pg-le-src-text" className="pg-le-label">
          Pasted text
        </label>
        <textarea
          id="pg-le-src-text"
          className="pg-contact-input pg-le-src-text"
          rows={4}
          maxLength={SOURCE_MAX_TEXT_CHARS}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="e.g. the MLS remarks, a developer's email, notes from a showing"
          disabled={loading}
        />
      </div>

      <div className="pg-le-field">
        <span className="pg-le-label">Files</span>
        {items.length > 0 && (
          <ul className="pg-le-src-files" data-testid="source-files">
            {items.map((item) => (
              <li key={item.id}>
                {item.previewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.previewUrl} alt="" className="pg-le-src-thumb" />
                ) : (
                  <span className="pg-le-src-thumb pg-le-src-thumb--pdf" aria-hidden="true">
                    PDF
                  </span>
                )}
                <span className="pg-le-src-name">{item.original.name}</span>
                <span className="pg-le-muted pg-le-src-size">{formatBytes(item.sent.size)}</span>
                <button
                  type="button"
                  className="pg-le-btn pg-le-btn--sm pg-le-btn--quiet"
                  onClick={() => removeItem(item.id)}
                  disabled={loading}
                  aria-label={`Remove ${item.original.name}`}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="pg-le-row">
          <label htmlFor="pg-le-src-files" className={`pg-le-btn pg-le-btn--sm${preparing || loading ? ' pg-le-btn--disabled' : ''}`}>
            {preparing ? 'Preparing…' : 'Add PDFs or images'}
          </label>
          <input
            ref={inputRef}
            id="pg-le-src-files"
            type="file"
            accept={ACCEPT}
            multiple
            disabled={preparing || loading}
            className="pg-le-file"
            onChange={(e) => void addFiles(Array.from(e.target.files ?? []))}
          />
          <span className={`pg-le-src-budget${overBudget ? ' pg-le-error-text' : ' pg-le-muted'}`} data-testid="source-budget">
            {formatBytes(bytes)} of {formatBytes(SOURCE_MAX_BODY_BYTES)}
            {overBudget && ': too much to read at once. Remove a file or send fewer pages.'}
          </span>
        </div>
        {pickError && (
          <p className="pg-le-error-text" role="alert">
            {pickError}
          </p>
        )}
      </div>

      <div className="pg-le-row">
        <button
          type="button"
          className="pg-le-btn pg-le-btn--primary"
          onClick={() => void read()}
          disabled={empty || overBudget || loading || preparing}
        >
          {loading ? 'Reading…' : state.kind === 'result' ? 'Read again' : 'Read source material'}
        </button>
        {loading && (
          <button type="button" className="pg-le-btn pg-le-btn--quiet" onClick={cancel}>
            Cancel
          </button>
        )}
        {!loading && !empty && (
          <button type="button" className="pg-le-btn pg-le-btn--quiet" onClick={clearAll}>
            Clear
          </button>
        )}
      </div>

      {state.kind === 'loading' && <ReadingStatus startedAt={state.startedAt} count={items.length + (text.trim() ? 1 : 0)} />}

      {state.kind === 'error' && (
        <div className="pg-le-fpr-error" role="alert">
          <p className="pg-le-fpr-error-title">Couldn&apos;t read the source material</p>
          <p>{state.message}</p>
        </div>
      )}

      {state.kind === 'result' && (
        <SourceResult
          key={state.result.id}
          result={state.result}
          values={values}
          onApply={(updates) => apply(state.result, updates)}
          onUnitsChange={(units) => onApply({ ...valuesRef.current, propertySite: { ...valuesRef.current.propertySite, units } })}
          currentUnits={() => valuesRef.current.propertySite.units}
        />
      )}
    </section>
  )
}

function ReadingStatus({ startedAt, count }: { startedAt: number; count: number }) {
  const [seconds, setSeconds] = useState(() => Math.floor((Date.now() - startedAt) / 1000))
  useEffect(() => {
    const tick = setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000)
    return () => clearInterval(tick)
  }, [startedAt])
  return (
    <p className="pg-le-ai-status pg-le-src-status" role="status" data-testid="source-status">
      <span className="pg-le-ai-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <span className="pg-le-ai-status-label">Reading {count === 1 ? '1 source' : `${count} sources`}…</span>
      <span className="pg-le-ai-status-time" aria-hidden="true">
        {seconds}s · usually 10–40 seconds
      </span>
    </p>
  )
}

function SourceResult({
  result,
  values,
  onApply,
  onUnitsChange,
  currentUnits,
}: {
  result: Result
  values: ListingFormValues
  onApply: (updates: ListingUpdate[]) => void
  onUnitsChange: (units: UnitRow[]) => void
  currentUnits: () => UnitRow[]
}) {
  const { reading, patch, usage, items } = result
  const itemFor = (f: SourceFileReading) => items[f.file - 1]
  const planImages = reading.files.filter((f) => f.kind === 'floor_plan' && itemFor(f)?.previewUrl)
  const planPages = reading.files.filter((f) => itemFor(f) && !itemFor(f).previewUrl && f.floorPlanPages.trim() !== '')

  return (
    <div className="pg-le-src-result" data-testid="source-result">
      {result.applied ? (
        <AppliedNote />
      ) : patch.updates.length > 0 ? (
        <ProposedUpdates id={`pg-le-src-${result.id}`} values={values} patch={patch} sources={reading.sources} onApply={onApply} />
      ) : (
        <p className="pg-le-review-card-note pg-le-src-none">No new listing details were found in the material.</p>
      )}

      {patch.missingPriorityFields.length > 0 && (
        <p className="pg-le-src-missing" data-testid="source-missing">
          <strong>Not in the material:</strong> {patch.missingPriorityFields.map(fieldName).join(', ')}. Add them in the form, or ask the
          interview assistant.
        </p>
      )}

      {(planImages.length > 0 || planPages.length > 0) && (
        <div className="pg-le-src-plans" data-testid="source-floor-plans">
          <h3 className="pg-le-review-card-title">Floor plans found</h3>
          <p className="pg-le-hint">
            Room sizes are read by each unit&apos;s floor plan reader, so you can check them against the plan. Add a plan to its unit, then
            click Read floor plan there.
          </p>
          <ul>
            {planImages.map((f) => (
              <FloorPlanRouting
                key={f.file}
                file={f}
                item={itemFor(f)}
                units={values.propertySite.units}
                currentUnits={currentUnits}
                onUnitsChange={onUnitsChange}
              />
            ))}
            {planPages.map((f) => (
              <li key={f.file} className="pg-le-src-plan">
                <span className="pg-le-src-thumb pg-le-src-thumb--pdf" aria-hidden="true">
                  PDF
                </span>
                <p>
                  <strong>{itemFor(f).original.name}</strong>, {/[-–,\s]/.test(f.floorPlanPages.trim()) ? 'pages' : 'page'} {f.floorPlanPages}
                  {f.unitName && ` (Unit ${f.unitName})`}: save those pages as images and add them to the unit&apos;s Floor plan field to
                  read them.
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {reading.notes && (
        <p className="pg-le-fpr-notes">
          <span>Reader&apos;s note:</span> {reading.notes}
        </p>
      )}
      <PatchProblems problems={patch.problems} />
      <p className="pg-le-fpr-usage" data-testid="source-usage">
        {formatAiUsage(usage)}
      </p>
    </div>
  )
}

const NEW_UNIT = '__new__'

/** One floor plan image from the material: pick its unit (or a new one), upload it there, then read it in the unit. */
function FloorPlanRouting({
  file,
  item,
  units,
  currentUnits,
  onUnitsChange,
}: {
  file: SourceFileReading
  item: SourceItem
  units: UnitRow[]
  currentUnits: () => UnitRow[]
  onUnitsChange: (units: UnitRow[]) => void
}) {
  const named = units.find((u) => file.unitName !== '' && u.name.trim().toLowerCase() === file.unitName.trim().toLowerCase())
  const [target, setTarget] = useState(named?._key ?? (units.length === 0 ? NEW_UNIT : ''))
  const [newName, setNewName] = useState(file.unitName)
  const [label, setLabel] = useState(file.label)
  const [status, setStatus] = useState<
    | { kind: 'idle' }
    | { kind: 'uploading' }
    | { kind: 'error'; message: string }
    | { kind: 'added'; unitKey: string; title: string; main: boolean }
  >({ kind: 'idle' })
  const id = `pg-le-src-plan-${file.file}`
  const targetUnit = units.find((u) => u._key === target)
  const becomesMain = target === NEW_UNIT || (targetUnit !== undefined && !targetUnit.floorPlan)

  async function add() {
    if (target === '' || (target === NEW_UNIT && newName.trim() === '')) return
    setStatus({ kind: 'uploading' })
    try {
      const uploaded = await uploadImage(item.original)
      const image = emptyImage(uploaded.assetId, uploaded.url)
      const all = currentUnits()
      let unit: UnitRow
      let next: UnitRow[]
      if (target === NEW_UNIT) {
        unit = attachFloorPlan({ ...emptyUnit(), name: newName.trim() }, image, label)
        next = [...all, unit]
      } else {
        const existing = all.find((u) => u._key === target)
        if (!existing) throw new Error('That unit is no longer in the form. Pick another.')
        unit = attachFloorPlan(existing, image, label)
        next = all.map((u) => (u._key === target ? unit : u))
      }
      onUnitsChange(next)
      setStatus({
        kind: 'added',
        unitKey: unit._key,
        title: unit.name ? `Unit ${unit.name}` : 'the unit',
        main: unit.floorPlan?.assetId === uploaded.assetId,
      })
    } catch (error) {
      setStatus({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  return (
    <li className="pg-le-src-plan" data-testid="source-floor-plan">
      {item.previewUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.previewUrl} alt={`Floor plan from ${item.original.name}`} className="pg-le-src-thumb pg-le-src-thumb--plan" />
      )}
      <div className="pg-le-src-plan-body">
        <p>
          <strong>{item.original.name}</strong>
          {[file.unitName && `Unit ${file.unitName}`, file.label].filter(Boolean).length > 0 && (
            <span className="pg-le-muted"> · {[file.unitName && `Unit ${file.unitName}`, file.label].filter(Boolean).join(' · ')}</span>
          )}
        </p>
        {status.kind === 'added' ? (
          <div className="pg-le-row">
            <p className="pg-le-src-added" role="status">
              Added to {status.title} as {status.main ? 'its floor plan' : 'an extra floor plan'}.
            </p>
            <button type="button" className="pg-le-btn pg-le-btn--sm" onClick={() => revealUnit(status.unitKey)}>
              Go to {status.title} to read it
            </button>
          </div>
        ) : (
          <>
            <div className="pg-le-src-plan-fields">
              <div className="pg-le-field pg-le-field--tight">
                <label htmlFor={`${id}-unit`} className="pg-le-sublabel">
                  Unit
                </label>
                <select id={`${id}-unit`} className="pg-contact-input" value={target} onChange={(e) => setTarget(e.target.value)}>
                  {target === '' && <option value="">Choose a unit…</option>}
                  {units.map((u, i) => (
                    <option key={u._key} value={u._key}>
                      {u.name ? `Unit ${u.name}` : `Unit ${i + 1} (no name)`}
                    </option>
                  ))}
                  <option value={NEW_UNIT}>New unit</option>
                </select>
              </div>
              {target === NEW_UNIT && (
                <div className="pg-le-field pg-le-field--tight">
                  <label htmlFor={`${id}-name`} className="pg-le-sublabel">
                    New unit name
                  </label>
                  <input
                    id={`${id}-name`}
                    type="text"
                    className="pg-contact-input"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                  />
                </div>
              )}
              {!becomesMain && target !== '' && (
                <div className="pg-le-field pg-le-field--tight">
                  <label htmlFor={`${id}-label`} className="pg-le-sublabel">
                    Plan label
                  </label>
                  <input
                    id={`${id}-label`}
                    type="text"
                    className="pg-contact-input"
                    value={label}
                    placeholder="e.g. Lower level"
                    onChange={(e) => setLabel(e.target.value)}
                  />
                </div>
              )}
            </div>
            <div className="pg-le-row">
              <button
                type="button"
                className="pg-le-btn pg-le-btn--sm"
                onClick={() => void add()}
                disabled={status.kind === 'uploading' || target === '' || (target === NEW_UNIT && newName.trim() === '')}
              >
                {status.kind === 'uploading' ? 'Uploading…' : becomesMain ? 'Add as the floor plan' : 'Add as an extra floor plan'}
              </button>
              {status.kind === 'error' && (
                <span className="pg-le-error-text" role="alert">
                  {status.message}
                </span>
              )}
            </div>
          </>
        )}
      </div>
    </li>
  )
}
