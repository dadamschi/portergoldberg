'use client'

import { useEffect, useRef, useState } from 'react'
import { FloorPlanLoader } from './FloorPlanLoader'
import type { UnitRow } from '@/lib/listing-editor'
import {
  applyFloorPlanReading,
  floorPlanOverwrites,
  parseFloorPlanReading,
  type FloorPlanReadResult,
  type FloorPlanUsage,
  parseFloorPlanUsage,
} from '@/lib/floor-plan-reading'

type State =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'result'; result: FloorPlanReadResult; usage: FloorPlanUsage }

/** The plans sent to the reader: the main floor plan, then the extra plans with their labels. */
function unitPlans(unit: UnitRow) {
  const plans: { assetId: string; label: string }[] = []
  if (unit.floorPlan) plans.push({ assetId: unit.floorPlan.assetId, label: unit.level.trim() || 'Main floor plan' })
  unit.floorPlans.forEach((p, i) => plans.push({ assetId: p.assetId, label: p.label.trim() || `Floor plan ${i + 2}` }))
  return plans
}

/** "Read floor plan" for one unit: previews the model's reading; Apply fills the unit's draft values. */
export function FloorPlanReader({
  listingId,
  unit,
  uploading,
  onApply,
}: {
  listingId: string
  unit: UnitRow
  /** A floor plan image is still uploading; reading now would read the old image. */
  uploading: boolean
  onApply: (unit: UnitRow) => void
}) {
  const [state, setState] = useState<State>({ kind: 'idle' })
  const abortRef = useRef<AbortController | null>(null)
  const id = `fpr-${unit._key}`

  // The parent remounts this when the plan images change; stop any read of the old images.
  useEffect(() => () => abortRef.current?.abort(), [])

  if (!unit.floorPlan) return null

  async function read() {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setState({ kind: 'loading' })
    try {
      const res = await fetch(`/api/listings/${encodeURIComponent(listingId)}/floor-plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unitKey: unit._key, plans: unitPlans(unit) }),
        signal: controller.signal,
      })
      if (res.status === 401) throw new Error('Your session has expired. Log in again in another tab, then retry.')
      const data: unknown = await res.json()
      if (!res.ok) {
        const message = typeof data === 'object' && data !== null && 'error' in data ? data.error : null
        throw new Error(typeof message === 'string' ? message : `Reading the floor plan failed (HTTP ${res.status})`)
      }
      if (typeof data !== 'object' || data === null || !('reading' in data) || !('usage' in data)) {
        throw new Error('The floor plan response was missing the reading')
      }
      setState({ kind: 'result', result: parseFloorPlanReading(data.reading), usage: parseFloorPlanUsage(data.usage) })
    } catch (error) {
      if (controller.signal.aborted) return
      setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  function cancel() {
    abortRef.current?.abort()
    setState({ kind: 'idle' })
  }

  const plansCount = unitPlans(unit).length
  const busy = state.kind === 'loading' || uploading

  return (
    <div className="pg-le-fpr" data-testid="floor-plan-reader">
      <div className="pg-le-fpr-bar">
        <div className="pg-le-fpr-bar-actions">
          <button
            type="button"
            className="pg-le-btn pg-le-btn--sm pg-le-fpr-read"
            onClick={read}
            disabled={busy}
            aria-describedby={`${id}-hint`}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
              <path d="M3.5 4.5h17v15h-17zM3.5 11h7M10.5 4.5V8M10.5 14v5.5M14 11h6.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
            </svg>
            {uploading ? 'Waiting for the upload to finish…' : state.kind === 'loading' ? 'Reading floor plan…' : state.kind === 'result' ? 'Read floor plan again' : 'Read floor plan'}
          </button>
          {state.kind === 'loading' && (
            <button type="button" className="pg-le-btn pg-le-btn--sm pg-le-btn--quiet" onClick={cancel}>
              Cancel
            </button>
          )}
        </div>
        <p id={`${id}-hint`} className="pg-le-fpr-bar-hint">
          Reads {plansCount === 1 ? 'the floor plan' : `all ${plansCount} floor plans`} into the rooms, residence type, summary, beds, baths
          and interior sq ft. You review it before anything changes.
        </p>
      </div>

      {state.kind === 'loading' && <FloorPlanLoader />}

      {state.kind === 'error' && (
        <div className="pg-le-fpr-error" role="alert">
          <p className="pg-le-fpr-error-title">Couldn&apos;t read the floor plan</p>
          <p>{state.message}</p>
        </div>
      )}

      {state.kind === 'result' && (
        <FloorPlanPreview
          id={id}
          unit={unit}
          plansCount={plansCount}
          result={state.result}
          usage={state.usage}
          onApply={() => {
            onApply(applyFloorPlanReading(unit, state.result.reading))
            setState({ kind: 'idle' })
          }}
          onDiscard={() => setState({ kind: 'idle' })}
        />
      )}
    </div>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className={value ? undefined : 'pg-le-fpr-fact--none'}>{value || 'Not on the plan'}</dd>
    </div>
  )
}

/** The reading, laid out like the public unit block (heading, gold summary line, room table), then the review controls. */
function FloorPlanPreview({
  id,
  unit,
  plansCount,
  result,
  usage,
  onApply,
  onDiscard,
}: {
  id: string
  unit: UnitRow
  plansCount: number
  result: FloorPlanReadResult
  usage: FloorPlanUsage
  onApply: () => void
  onDiscard: () => void
}) {
  const { reading, warnings } = result
  const overwrites = floorPlanOverwrites(unit, reading)
  const subline = [reading.residenceType, reading.summary].filter(Boolean).join(' · ')
  const name = unit.name.trim()
  const title = name ? `Unit ${name}` : 'This unit'

  return (
    <section className="pg-le-fpr-preview" data-testid="floor-plan-preview" aria-labelledby={`${id}-preview-title`}>
      <p className="pg-le-fpr-eyebrow">
        {plansCount === 1 ? 'Preview' : `Preview · ${plansCount} floor plans`}
      </p>

      <div className="pg-le-fpr-page">
        <h3 id={`${id}-preview-title`} className="pg-le-fpr-unit">
          {title}
        </h3>
        {subline && <p className="pg-le-fpr-sub">{subline}</p>}
        <dl className="pg-le-fpr-facts">
          <Fact label="Bedrooms" value={reading.beds} />
          <Fact label="Bathrooms" value={reading.baths} />
          <Fact label="Levels" value={reading.levels || 'One'} />
          <Fact label="Interior sq ft" value={reading.interiorSqft} />
        </dl>
        <table className="pg-le-fpr-table">
          <caption className="sr-only">Room dimensions read from the plan</caption>
          <thead className="sr-only">
            <tr>
              <th scope="col">Room</th>
              <th scope="col">Size</th>
            </tr>
          </thead>
          <tbody>
            {reading.rooms.map((r, i) => (
              <tr key={`${i}-${r.room}`}>
                <td>{r.room}</td>
                <td>{r.size}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {reading.notes && (
          <p className="pg-le-fpr-notes">
            <span>Reader&apos;s note:</span> {reading.notes}
          </p>
        )}
      </div>

      <div className="pg-le-fpr-review">
        <div className="pg-le-fpr-check">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
            <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
            <path d="M16 16l4.5 4.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
          </svg>
          <div>
            <p>
              <strong>Check every size against the plan.</strong> AI readings of small print are often wrong.
            </p>
            {warnings.length > 0 && (
              <ul>
                {warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {overwrites.length > 0 && (
          <div className="pg-le-fpr-overwrites">
            <p className="pg-le-fpr-overwrites-title">Applying will replace</p>
            <ul>
              {overwrites.map((o) => (
                <li key={o.label}>
                  <span className="pg-le-fpr-ow-label">{o.label}:</span>{' '}
                  <span className="pg-le-fpr-ow-before">{o.before}</span> <span aria-hidden="true">&rarr;</span>
                  <span className="sr-only">becomes</span> <span className="pg-le-fpr-ow-after">{o.after}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="pg-le-fpr-actions">
          <button type="button" className="pg-le-btn pg-le-btn--primary" onClick={onApply}>
            {name ? `Apply to Unit ${name}` : 'Apply to this unit'}
          </button>
          <button type="button" className="pg-le-btn pg-le-btn--quiet" onClick={onDiscard}>
            Discard
          </button>
          <p className="pg-le-fpr-actions-note">Fills in the unit below. Click Save changes to keep it.</p>
        </div>

        <p className="pg-le-fpr-usage" data-testid="floor-plan-usage">
          Read by {usage.model} in {usage.seconds}s · {(usage.inputTokens + usage.outputTokens).toLocaleString()} tokens · about $
          {usage.estimatedCostUsd.toFixed(4)}
        </p>
      </div>
    </section>
  )
}
