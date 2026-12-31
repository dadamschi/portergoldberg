'use client'

import { useEffect, useRef, useState, useTransition, type ChangeEvent } from 'react'
import Image from 'next/image'
import { upload } from '@vercel/blob/client'
import {
  holdUnitAction,
  releaseUnitAction,
  replaceFloorPlanAction,
  restoreFloorPlanAction,
  saveUnitDetailsAction,
  type ActionResult,
} from '@/app/client/property-import/actions'
import type { UnitRow } from '@/lib/brochure/review'
import { UNIT_STATUSES, UNIT_STATUS_LABELS, type UnitStatus } from '@/lib/brochure/settings'
import { useUnitEdits } from './UnitEdits'

const PLAN_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp']
const MAX_PLAN_MB = 25

function Message({ result }: { result: ActionResult | null }) {
  if (!result) return null
  return (
    <span className={result.ok ? 'pg-pi-message' : 'pg-pi-message pg-pi-message--error'} role={result.ok ? 'status' : 'alert'}>
      {result.ok ? result.message : result.error}
    </span>
  )
}

/**
 * The unit's floor plan, with Replace (a sharper PNG/JPEG/WebP than the brochure's) and, once replaced,
 * Use brochure plan. The browser uploads the file to the private Blob store; the server action moves it
 * into Sanity, onto the unit's draft.
 */
function FloorPlanCell({ slug, unit }: { slug: string; unit: UnitRow }) {
  const input = useRef<HTMLInputElement>(null)
  const [result, setResult] = useState<ActionResult | null>(null)
  const [step, setStep] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const busy = step !== null || isPending

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setResult(null)
    const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
    if (!PLAN_EXTENSIONS.includes(extension)) {
      setResult({ ok: false, error: 'Choose a PNG, JPEG or WebP image. A PDF plan can be exported as PNG first.' })
      return
    }
    if (file.size > MAX_PLAN_MB * 1024 * 1024) {
      setResult({ ok: false, error: `The floor plan is larger than ${MAX_PLAN_MB} MB.` })
      return
    }
    setStep('Uploading…')
    try {
      const unitPart = unit.unitNumber.toLowerCase().replace(/[^a-z0-9]+/g, '-')
      const blob = await upload(`property-import/plan-${slug}-${unitPart}.${extension}`, file, {
        access: 'private',
        handleUploadUrl: '/api/property-import/upload',
        contentType: file.type || undefined,
      })
      setStep('Saving…')
      setResult(await replaceFloorPlanAction({ slug, unitId: unit.id, pathname: blob.pathname, fileName: file.name }))
    } catch (error) {
      setResult({ ok: false, error: `The floor plan could not be uploaded. (${error instanceof Error ? error.message : String(error)})` })
    } finally {
      setStep(null)
    }
  }

  const restore = () => {
    setResult(null)
    startTransition(async () => {
      setResult(await restoreFloorPlanAction({ slug, unitId: unit.id }))
    })
  }

  return (
    <div className="pg-pi-plan">
      {unit.floorPlan ? (
        <a href={unit.floorPlan.url} target="_blank" rel="noopener" className="pg-pi-plan-thumb" title="Open the full-size plan">
          <Image src={unit.floorPlan.url} alt={`Unit ${unit.unitNumber} floor plan`} width={56} height={Math.round((56 * unit.floorPlan.height) / unit.floorPlan.width)} />
        </a>
      ) : (
        <span className="pg-pi-help">No plan</span>
      )}
      <div className="pg-pi-plan-info">
        {unit.floorPlan && (
          <span className="pg-pi-plan-size">
            {unit.floorPlan.width} × {unit.floorPlan.height} px{unit.replacedPlan ? ` · replaced (${unit.replacedPlan.fileName})` : ' · from the brochure'}
          </span>
        )}
        <span className="pg-pi-plan-actions">
          <input ref={input} type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" hidden onChange={choose} />
          <button type="button" className="pg-pi-button pg-pi-button--small pg-pi-button--secondary" disabled={busy} onClick={() => input.current?.click()}>
            {step ?? 'Replace plan'}
          </button>
          {unit.replacedPlan && (
            <button type="button" className="pg-pi-link-button" disabled={busy} onClick={restore}>
              {isPending ? 'Restoring…' : 'Use brochure plan'}
            </button>
          )}
        </span>
        <Message result={result} />
      </div>
    </div>
  )
}

/**
 * Whether the unit is on the website, with the button to take it off (or keep it off) and to put it back.
 * A unit that is kept off is skipped by Approve & Publish until someone puts it back.
 */
function WebsiteCell({ slug, unit }: { slug: string; unit: UnitRow }) {
  const [result, setResult] = useState<ActionResult | null>(null)
  const [isPending, startTransition] = useTransition()

  const run = (action: () => Promise<ActionResult>) => {
    setResult(null)
    startTransition(async () => {
      setResult(await action())
    })
  }
  const hold = () => {
    if (unit.isPublished && !window.confirm(`Take unit ${unit.unitNumber} off the website? Its page stops working right away. Its details stay here as a draft, and you can put it back later.`)) return
    run(() => holdUnitAction({ slug, unitId: unit.id }))
  }

  return (
    <div className="pg-pi-website">
      <span>
        {unit.isHeld ? (
          <span className="pg-pi-badge pg-pi-badge--state pg-pi-badge--off-the-website">Off the website</span>
        ) : unit.isPublished ? (
          'On the website'
        ) : (
          'Not on the website yet'
        )}
      </span>
      {unit.isHeld ? (
        <button type="button" className="pg-pi-button pg-pi-button--small pg-pi-button--secondary" disabled={isPending} onClick={() => run(() => releaseUnitAction({ slug, unitId: unit.id }))}>
          {isPending ? 'Working…' : 'Put back'}
        </button>
      ) : (
        <button type="button" className="pg-pi-link-button" disabled={isPending} onClick={hold}>
          {isPending ? 'Working…' : unit.isPublished ? 'Take off the website' : 'Keep off the website'}
        </button>
      )}
      <Message result={result} />
    </div>
  )
}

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
  // The review panel won't publish while a row holds typed changes that were not saved.
  const { setUnsaved } = useUnitEdits()
  useEffect(() => {
    setUnsaved(unit.unitNumber, dirty)
    return () => setUnsaved(unit.unitNumber, false)
  }, [dirty, setUnsaved, unit.unitNumber])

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
        {unit.hasChanges && <span className="pg-pi-badge pg-pi-badge--changed">unpublished changes</span>}
        {!unit.inBrochure && <span className="pg-pi-badge pg-pi-badge--changed">not in the latest brochure</span>}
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
        {dirty && !isPending && <span className="pg-pi-unsaved">Not saved yet</span>}
        <Message result={result} />
      </td>
      <td data-label="Website">
        <WebsiteCell slug={slug} unit={unit} />
      </td>
      <td data-label="Floor plan">
        <FloorPlanCell slug={slug} unit={unit} />
      </td>
    </tr>
  )
}

/**
 * Price, status, MLS number, floor plan and whether the unit is on the website, per unit. Edits are saved as
 * drafts; a re-import never overwrites them. Needs a `UnitEditsProvider` above it.
 */
export default function UnitTable({ slug, units, defaultStatus }: { slug: string; units: UnitRow[]; defaultStatus: UnitStatus }) {
  return (
    <section className="pg-pi-section" aria-labelledby="pg-pi-units-heading">
      <h2 id="pg-pi-units-heading">Units</h2>
      <p className="pg-pi-help">Price, status and MLS number are not in the brochure. Type them in, click Save in that row, then Approve &amp; Publish. If a brochure floor plan looks blurry, replace it with a sharper image (PNG, JPEG or WebP, ideally 1,400 px wide or more). Edits are saved as drafts and go live with Approve &amp; Publish; a re-import never overwrites them.</p>
      <p className="pg-pi-help">A unit you take off the website loses its page right away and stays off, also when you publish other changes, until you click Put back.</p>
      {units.length === 0 ? (
        <p className="pg-pi-help">No units yet.</p>
      ) : (
        <div className="pg-pi-units-scroll">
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
                <th scope="col">Website</th>
                <th scope="col">Floor plan</th>
              </tr>
            </thead>
            <tbody>
              {units.map((unit) => (
                <UnitRowForm key={unit.id} slug={slug} unit={unit} defaultStatus={defaultStatus} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
