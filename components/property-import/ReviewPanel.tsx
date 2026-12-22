'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { discardChangesAction, publishPropertyAction, type ActionResult } from '@/app/client/property-import/actions'
import type { PendingChange, UnitRow } from '@/lib/brochure/review'

type Props = {
  slug: string
  developmentId: string
  isPublished: boolean
  pending: PendingChange[]
  units: Pick<UnitRow, 'id' | 'unitNumber'>[]
}

/**
 * Change summary, draft previews, and the Approve & Publish / Discard buttons. The property always has
 * drafts (they are kept after publishing), so the summary lists only drafts that differ from the live pages.
 */
export default function ReviewPanel({ slug, developmentId, isPublished, pending, units }: Props) {
  const router = useRouter()
  const [result, setResult] = useState<ActionResult | null>(null)
  const [isPending, startTransition] = useTransition()
  const hasChanges = pending.length > 0

  const run = (confirmText: string, action: () => Promise<ActionResult>) => {
    if (!window.confirm(confirmText)) return
    setResult(null)
    startTransition(async () => {
      const outcome = await action()
      setResult(outcome)
      if (outcome.ok) router.refresh()
    })
  }

  return (
    <section className="pg-pi-section" aria-labelledby="pg-pi-review-heading">
      <h2 id="pg-pi-review-heading">Review and publish</h2>
      {hasChanges ? (
        <>
          <p className="pg-pi-help">
            {isPublished ? 'Unpublished changes compared with the live pages:' : 'Not published yet. These drafts will go live:'}
          </p>
          <ul className="pg-pi-changes">
            {pending.map((change) => (
              <li key={change.id}>
                <strong>{change.label}</strong>{' '}
                {change.kind === 'new' ? <span className="pg-pi-badge">new</span> : <span className="pg-pi-badge pg-pi-badge--changed">{change.fields.length} change(s)</span>}
                {change.fields.length > 0 && (
                  <details>
                    <summary>Show fields</summary>
                    <ul className="pg-pi-fields">
                      {change.fields.map((field) => (
                        <li key={field}>{field}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="pg-pi-help">No unpublished changes. The live pages match the latest import.</p>
      )}

      <div className="pg-pi-previews">
        <a className="pg-pi-button pg-pi-button--secondary" href={`/client/preview/${developmentId}`} target="_blank" rel="noopener">
          Preview development
        </a>
        <span className="pg-pi-preview-units">
          Units:{' '}
          {units.map((unit, index) => (
            <span key={unit.id}>
              {index > 0 && ' · '}
              <a href={`/client/preview/${unit.id}`} target="_blank" rel="noopener">
                {unit.unitNumber}
              </a>
            </span>
          ))}
        </span>
      </div>

      <div className="pg-pi-actions">
        <button
          type="button"
          className="pg-pi-button"
          disabled={!hasChanges || isPending}
          onClick={() =>
            run(
              `Publish ${pending.length} document(s) for /inventory/${slug}? The changes go live on the website right away.`,
              () => publishPropertyAction(slug)
            )
          }
        >
          {isPending ? 'Working…' : 'Approve & Publish'}
        </button>
        <button
          type="button"
          className="pg-pi-button pg-pi-button--danger"
          disabled={!hasChanges || isPending}
          onClick={() =>
            run(
              isPublished
                ? 'Discard all unpublished changes? The live pages stay as they are.'
                : 'Discard all drafts? Nothing is published yet, so the property disappears until you import it again.',
              () => discardChangesAction(slug)
            )
          }
        >
          Discard changes
        </button>
      </div>
      {result && (
        <p className={result.ok ? 'pg-pi-message' : 'pg-pi-message pg-pi-message--error'} role={result.ok ? 'status' : 'alert'}>
          {result.ok ? result.message : result.error}
        </p>
      )}
    </section>
  )
}
