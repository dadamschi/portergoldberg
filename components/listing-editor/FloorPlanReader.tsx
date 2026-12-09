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

  return (
    <div className="pg-le-fpr" data-testid="floor-plan-reader">
      <div className="pg-le-row">
        <button type="button" className="pg-le-btn pg-le-btn--sm" onClick={read} disabled={state.kind === 'loading' || uploading} aria-describedby={`${id}-hint`}>
          {uploading ? 'Waiting for the upload to finish…' : state.kind === 'loading' ? 'Reading floor plan…' : state.kind === 'result' ? 'Read floor plan again' : 'Read floor plan'}
        </button>
        {state.kind === 'loading' && (
          <button type="button" className="pg-le-btn pg-le-btn--sm" onClick={cancel}>
            Cancel
          </button>
        )}
      </div>
      <p id={`${id}-hint`} className="pg-le-hint">
        Reads {plansCount === 1 ? 'the floor plan' : `all ${plansCount} floor plans`} into the room dimensions, residence type, summary,
        beds, baths and interior sq ft. You review it before anything changes.
      </p>

      {state.kind === 'loading' && <FloorPlanLoader />}

      {state.kind === 'error' && (
        <div className="pg-le-alert pg-le-alert--warn pg-le-fpr-alert" role="alert">
          {state.message}
        </div>
      )}

      {state.kind === 'result' && (
        <FloorPlanPreview
          unit={unit}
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

function FloorPlanPreview({
  unit,
  result,
  usage,
  onApply,
  onDiscard,
}: {
  unit: UnitRow
  result: FloorPlanReadResult
  usage: FloorPlanUsage
  onApply: () => void
  onDiscard: () => void
}) {
  const { reading, warnings } = result
  const overwrites = floorPlanOverwrites(unit, reading)
  const subline = [reading.residenceType, reading.summary].filter(Boolean).join(' · ')

  return (
    <div className="pg-le-fpr-preview" data-testid="floor-plan-preview">
      <p className="pg-le-fpr-sub">{subline}</p>
      <p className="pg-le-error-text">
        AI readings of small print are often wrong. Check every size against the floor plan before applying.
      </p>
      <dl className="pg-le-fpr-facts">
        <div>
          <dt>Bedrooms</dt>
          <dd>{reading.beds || 'Not on the plan'}</dd>
        </div>
        <div>
          <dt>Bathrooms</dt>
          <dd>{reading.baths || 'Not on the plan'}</dd>
        </div>
        <div>
          <dt>Levels</dt>
          <dd>{reading.levels || 'One'}</dd>
        </div>
        <div>
          <dt>Interior sq ft</dt>
          <dd>{reading.interiorSqft || 'Not on the plan'}</dd>
        </div>
      </dl>
      <table className="pg-le-fpr-table">
        <thead>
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
      {reading.notes && <p className="pg-le-hint">Model notes: {reading.notes}</p>}
      {warnings.length > 0 && (
        <ul className="pg-le-error-list pg-le-error-text">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      {overwrites.length > 0 && (
        <div className="pg-le-fpr-overwrites">
          <p className="pg-le-label">Apply will replace:</p>
          <ul>
            {overwrites.map((o) => (
              <li key={o.label}>
                <strong>{o.label}:</strong> {o.before} &rarr; {o.after}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="pg-le-row">
        <button type="button" className="pg-le-btn pg-le-btn--sm pg-le-btn--primary" onClick={onApply}>
          Apply
        </button>
        <button type="button" className="pg-le-btn pg-le-btn--sm" onClick={onDiscard}>
          Discard
        </button>
        <span className="pg-le-hint">Applied values are saved with the editor&apos;s Save button.</span>
        <span className="pg-le-hint" data-testid="floor-plan-usage">
          Read by {usage.model} in {usage.seconds}s · {(usage.inputTokens + usage.outputTokens).toLocaleString()} tokens · about $
          {usage.estimatedCostUsd.toFixed(4)}
        </span>
      </div>
    </div>
  )
}
