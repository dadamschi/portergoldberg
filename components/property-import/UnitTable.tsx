'use client'

import { useState, useTransition } from 'react'
import { saveUnitDetailsAction, type ActionResult } from '@/app/client/property-import/actions'
import type { UnitRow } from '@/lib/brochure/review'
import { UNIT_STATUSES, UNIT_STATUS_LABELS, type UnitStatus } from '@/lib/brochure/settings'

function UnitRowForm({ slug, unit, defaultStatus }: { slug: string; unit: UnitRow; defaultStatus: UnitStatus }) {
  const [price, setPrice] = useState(unit.price ?? '')
  const [statusType, setStatusType] = useState<UnitStatus>(unit.statusType ?? defaultStatus)
  const [mlsNumber, setMlsNumber] = useState(unit.mlsNumber ?? '')
  const [result, setResult] = useState<ActionResult | null>(null)
  // When the saved values change (a save, a discard, a re-import), show them instead of the old input.
  const saved = `${unit.price ?? ''}|${unit.statusType ?? ''}|${unit.mlsNumber ?? ''}`
  const [shown, setShown] = useState(saved)
  if (shown !== saved) {
    setShown(saved)
    setPrice(unit.price ?? '')
    setStatusType(unit.statusType ?? defaultStatus)
    setMlsNumber(unit.mlsNumber ?? '')
  }
  const [isPending, startTransition] = useTransition()
  const dirty = price !== (unit.price ?? '') || statusType !== unit.statusType || mlsNumber !== (unit.mlsNumber ?? '')

  const save = () => {
    setResult(null)
    startTransition(async () => {
      setResult(await saveUnitDetailsAction({ slug, unitId: unit.id, price, statusType, mlsNumber }))
    })
  }

  return (
    <tr>
      <th scope="row" data-label="Unit">
        {unit.unitNumber}
        {unit.hasDraft && <span className="pg-pi-badge pg-pi-badge--changed">draft</span>}
      </th>
      <td data-label="Price">
        <input type="text" aria-label={`Unit ${unit.unitNumber} price`} value={price} placeholder="e.g. $1,895,000" onChange={(e) => setPrice(e.target.value)} />
      </td>
      <td data-label="Status">
        <select aria-label={`Unit ${unit.unitNumber} status`} value={statusType} onChange={(e) => setStatusType(e.target.value as UnitStatus)}>
          {UNIT_STATUSES.map((value) => (
            <option key={value} value={value}>
              {UNIT_STATUS_LABELS[value]}
            </option>
          ))}
        </select>
      </td>
      <td data-label="MLS #">
        <input type="text" aria-label={`Unit ${unit.unitNumber} MLS number`} value={mlsNumber} onChange={(e) => setMlsNumber(e.target.value)} />
      </td>
      <td data-label="">
        <button type="button" className="pg-pi-button pg-pi-button--small" disabled={!dirty || isPending} onClick={save}>
          {isPending ? 'Saving…' : 'Save'}
        </button>
        {result && (
          <span className={result.ok ? 'pg-pi-message' : 'pg-pi-message pg-pi-message--error'} role={result.ok ? 'status' : 'alert'}>
            {result.ok ? result.message : result.error}
          </span>
        )}
      </td>
    </tr>
  )
}

/** Price, status and MLS number per unit. Saved as drafts; a re-import never overwrites them. */
export default function UnitTable({ slug, units, defaultStatus }: { slug: string; units: UnitRow[]; defaultStatus: UnitStatus }) {
  return (
    <section className="pg-pi-section" aria-labelledby="pg-pi-units-heading">
      <h2 id="pg-pi-units-heading">Units</h2>
      <p className="pg-pi-help">Price, status and MLS number are not in the brochure. Edits are saved as drafts and go live with Approve &amp; Publish; a re-import never overwrites them.</p>
      {units.length === 0 ? (
        <p className="pg-pi-help">No units yet.</p>
      ) : (
        <table className="pg-pi-units">
          <thead>
            <tr>
              <th scope="col">Unit</th>
              <th scope="col">Price</th>
              <th scope="col">Status</th>
              <th scope="col">MLS #</th>
              <th scope="col">
                <span className="pg-pi-sr-only">Save</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {units.map((unit) => (
              <UnitRowForm key={unit.id} slug={slug} unit={unit} defaultStatus={defaultStatus} />
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
