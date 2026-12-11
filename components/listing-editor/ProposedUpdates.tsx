'use client'

import { useState } from 'react'
import type { ListingFormValues } from '@/lib/listing-editor'
import {
  describeListingUpdates,
  isPatchFieldKey,
  patchFieldLabel,
  selectListingUpdates,
  type ListingPatch,
  type ListingUpdate,
} from '@/lib/listing-patch'

/**
 * The one review step for every AI suggestion in the editor (source material, interview, floor plans):
 * suggestions change nothing until Apply, and Apply changes only the form, never the saved listing.
 */
export const APPLY_NOTE = 'Fills in the form only. Click Save changes to keep it.'
export const APPLIED_NOTE = 'Applied to the form. Review it, then click Save changes to keep it.'

/** A field key as the agent knows it ("propertySite.tagline" → "Tagline"). */
export function fieldName(key: string): string {
  return isPatchFieldKey(key) ? patchFieldLabel(key) : key
}

/** `announce` = false where the panel already announces the apply (the interview's live region). */
export function AppliedNote({ announce = true }: { announce?: boolean }) {
  return (
    <p className="pg-le-review-applied" role={announce ? 'status' : undefined}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
        <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {APPLIED_NOTE}
    </p>
  )
}

/** Suggestions that failed validation, collapsed by default. */
export function PatchProblems({ problems }: { problems: string[] }) {
  if (problems.length === 0) return null
  return (
    <details className="pg-le-review-problems">
      <summary>{problems.length === 1 ? '1 suggestion' : `${problems.length} suggestions`} couldn&apos;t be used</summary>
      <p>The editor can&apos;t fill these in, so they were left out:</p>
      <ul>
        {problems.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </details>
  )
}

/**
 * Before/after rows for a patch, each with a tick box (all ticked to start); "Apply" applies the ticked
 * ones. Rows whose value is already in the form are shown as "Already set" and never applied.
 * Remount (change `key`) for a new patch.
 */
export function ProposedUpdates({
  id,
  values,
  patch,
  sources = {},
  onApply,
}: {
  id: string
  values: ListingFormValues
  patch: ListingPatch
  /** Where each suggestion came from, by field key (e.g. { price: "MLS sheet.pdf, page 1" }) */
  sources?: Record<string, string>
  onApply: (updates: ListingUpdate[]) => void
}) {
  const rows = describeListingUpdates(values, patch.updates)
  const changing = rows.filter((r) => r.before !== r.after)
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set())
  const ticked = changing.filter((r) => !unticked.has(r.key))

  if (rows.length === 0) return null

  function toggle(key: string, on: boolean) {
    setUnticked((prev) => {
      const next = new Set(prev)
      if (on) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const sourceOf = (key: string) => sources[key] ?? sources[key.split(':')[0]]

  return (
    <section className="pg-le-review-card" aria-labelledby={`${id}-title`} data-testid="proposed-updates">
      <header className="pg-le-review-card-head">
        <h3 id={`${id}-title`} className="pg-le-review-card-title">
          Proposed updates
        </h3>
        <span className="pg-le-review-card-count">
          {changing.length} {changing.length === 1 ? 'change' : 'changes'}
          {changing.length < rows.length && ` · ${rows.length - changing.length} already set`}
        </span>
      </header>
      <ul className="pg-le-review-changes">
        {rows.map((r) => {
          const changes = r.before !== r.after
          const source = sourceOf(r.key)
          return (
            <li key={r.key} className={changes && unticked.has(r.key) ? 'pg-le-review-row--off' : undefined}>
              {changes ? (
                <label className="pg-le-review-change-label" htmlFor={`${id}-${r.key}`}>
                  <input
                    id={`${id}-${r.key}`}
                    type="checkbox"
                    checked={!unticked.has(r.key)}
                    onChange={(e) => toggle(r.key, e.target.checked)}
                  />
                  {r.label}
                </label>
              ) : (
                <span className="pg-le-review-change-label">{r.label}</span>
              )}
              {r.before && changes && (
                <span className="pg-le-review-before">
                  <span className="sr-only">Was: </span>
                  {r.before}
                </span>
              )}
              <span className="pg-le-review-after">
                <span className="sr-only">{!changes ? 'Unchanged: ' : r.before ? 'Becomes: ' : 'New: '}</span>
                {r.after}
                {!changes && <span className="pg-le-review-same"> Already set</span>}
              </span>
              {source && <span className="pg-le-review-source">From {source}</span>}
            </li>
          )
        })}
      </ul>
      {changing.length === 0 ? (
        <p className="pg-le-review-card-note">Everything suggested is already in the form.</p>
      ) : (
        <>
          <button
            type="button"
            className="pg-le-btn pg-le-btn--primary pg-le-review-apply"
            disabled={ticked.length === 0}
            onClick={() => onApply(selectListingUpdates(patch.updates, new Set(ticked.map((r) => r.key))))}
          >
            {ticked.length === changing.length
              ? 'Apply updates to listing'
              : `Apply ${ticked.length} ticked ${ticked.length === 1 ? 'update' : 'updates'}`}
          </button>
          <p className="pg-le-review-card-note">{APPLY_NOTE}</p>
        </>
      )}
    </section>
  )
}
