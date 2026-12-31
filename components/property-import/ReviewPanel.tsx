'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  discardChangesAction,
  publishPropertyAction,
  removePropertyAction,
  unpublishPropertyAction,
  type ActionResult,
} from '@/app/client/property-import/actions'
import type { PendingChange, PropertyState, UnitRow } from '@/lib/brochure/review'
import { useUnitEdits } from './UnitEdits'

type Props = {
  slug: string
  /** The address, or the web address when the property has no pages yet. Used in the confirm questions. */
  name: string
  developmentId: string
  state: PropertyState
  /** When the property was taken off the website, ready to show (only in the `off the website` state). */
  unpublishedLabel: string | null
  pending: PendingChange[]
  notes: string[]
  units: Pick<UnitRow, 'id' | 'unitNumber'>[]
}

const STATE_LINES: Record<PropertyState, string> = {
  'not imported': 'This property has no pages yet. Import the brochure below.',
  'draft only': 'Not on the website yet. These drafts go live when you click Approve & Publish:',
  published: 'On the website. No unpublished changes: the live pages match the drafts.',
  'unpublished changes': 'On the website, with changes that are not live yet:',
  'off the website': 'Off the website. Everything is kept here as drafts. Approve & Publish puts these pages back:',
}

/**
 * Where the property stands, the change summary, draft previews, and the buttons: Approve & Publish,
 * Discard changes and Take off the website. The property always has drafts (they are kept after
 * publishing), so the summary lists only drafts that differ from the live pages.
 */
export default function ReviewPanel({ slug, name, developmentId, state, unpublishedLabel, pending, notes, units }: Props) {
  const router = useRouter()
  const { unsaved } = useUnitEdits()
  const [result, setResult] = useState<ActionResult | null>(null)
  const [isPending, startTransition] = useTransition()
  const hasChanges = pending.length > 0
  const isLive = state === 'published' || state === 'unpublished changes'
  const hasPages = state !== 'not imported'

  const run = (confirmText: string, action: () => Promise<ActionResult>, after?: () => void) => {
    if (!window.confirm(confirmText)) return
    setResult(null)
    startTransition(async () => {
      const outcome = await action()
      setResult(outcome)
      if (!outcome.ok) return
      if (after) after()
      else router.refresh()
    })
  }

  return (
    <section className="pg-pi-section" aria-labelledby="pg-pi-review-heading">
      <h2 id="pg-pi-review-heading">Review and publish</h2>
      <p className="pg-pi-help">
        <span className={`pg-pi-badge pg-pi-badge--state pg-pi-badge--${state.replaceAll(' ', '-')}`}>
          {isLive ? 'On the website' : state === 'off the website' ? 'Off the website' : state === 'draft only' ? 'Draft' : 'No pages'}
        </span>{' '}
        {STATE_LINES[state]}
        {state === 'off the website' && unpublishedLabel && ` (Taken off ${unpublishedLabel}.)`}
        {isLive && (
          <>
            {' '}
            <a href={`/inventory/${slug}`} target="_blank" rel="noopener">
              Open the live page
            </a>
          </>
        )}
      </p>
      {hasChanges && (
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
      )}
      {notes.length > 0 && (
        <ul className="pg-pi-warnings pg-pi-notes">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}

      {hasPages && (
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
      )}

      {unsaved.length > 0 && (
        <p className="pg-pi-message pg-pi-message--error" role="alert">
          {unsaved.length === 1 ? `Unit ${unsaved[0]} has a change` : `Units ${unsaved.join(', ')} have changes`} that you typed but did not save. Click Save in{' '}
          {unsaved.length === 1 ? 'that row' : 'those rows'} first, so the change is published too.
        </p>
      )}

      <div className="pg-pi-actions">
        {hasPages && (
          <>
            <button
              type="button"
              className="pg-pi-button"
              disabled={!hasChanges || isPending || unsaved.length > 0}
              onClick={() =>
                run(
                  `Publish ${pending.length === 1 ? '1 page' : `${pending.length} pages`} for ${name}? ${isLive ? 'The changes go' : 'The property goes'} live on the website right away.`,
                  () => publishPropertyAction(slug)
                )
              }
            >
              {isPending ? 'Working…' : 'Approve & Publish'}
            </button>
            <button
              type="button"
              className="pg-pi-button pg-pi-button--danger"
              disabled={!hasChanges || isPending || state === 'off the website'}
              title={state === 'off the website' ? 'Not available while the property is off the website: there is no live version to go back to.' : undefined}
              onClick={() =>
                run(
                  isLive
                    ? 'Discard all unpublished changes? The live pages stay as they are.'
                    : 'Discard all drafts? Nothing is published yet, so the pages are deleted and you would have to import the brochure again.',
                  () => discardChangesAction(slug)
                )
              }
            >
              Discard changes
            </button>
          </>
        )}
        {isLive && (
          <button
            type="button"
            className="pg-pi-button pg-pi-button--danger"
            disabled={isPending}
            onClick={() =>
              run(
                `Take ${name} off the website? The building page and its unit pages stop working right away, and its card leaves the inventory page. Nothing is deleted: everything stays here as drafts, and you can publish it again.`,
                () => unpublishPropertyAction(slug)
              )
            }
          >
            Take off the website
          </button>
        )}
        {state === 'not imported' && (
          <button
            type="button"
            className="pg-pi-button pg-pi-button--danger"
            disabled={isPending}
            onClick={() =>
              run(
                `Remove ${name} from Property Import? It has no pages, so only its settings are deleted. You can set it up again later, also under a different web address.`,
                () => removePropertyAction(slug),
                () => router.push('/client/property-import')
              )
            }
          >
            {isPending ? 'Working…' : 'Remove this property'}
          </button>
        )}
      </div>
      {result && (
        <p className={result.ok ? 'pg-pi-message' : 'pg-pi-message pg-pi-message--error'} role={result.ok ? 'status' : 'alert'}>
          {result.ok ? result.message : result.error}
        </p>
      )}
    </section>
  )
}
