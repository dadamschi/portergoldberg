'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

export type ListingGalleryItem = {
  key: string
  url: string
  alt: string
  width: number
  height: number
}

type ListingGalleryProps = {
  items: ListingGalleryItem[]
  /** Used for the dialog's accessible name, e.g. "Gallery" or "Floor plans" */
  label: string
}

function sized(url: string, width: number): string {
  return `${url}?w=${width}&auto=format`
}

/** Thumbnail grid with an accessible lightbox (reuses the pg-lightbox-* styles). */
export function ListingGallery({ items, label }: ListingGalleryProps) {
  const [index, setIndex] = useState<number | null>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const triggerRef = useRef<HTMLElement | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)

  const close = useCallback(() => {
    setIndex(null)
    triggerRef.current?.focus()
  }, [])

  const step = useCallback(
    (delta: number) => {
      setIndex((current) => (current === null ? current : (current + delta + items.length) % items.length))
    },
    [items.length]
  )

  useEffect(() => {
    if (index === null) return
    closeRef.current?.focus()
    document.body.style.overflow = 'hidden'

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      else if (e.key === 'ArrowRight') step(1)
      else if (e.key === 'ArrowLeft') step(-1)
      else if (e.key === 'Tab' && dialogRef.current) {
        // Keep focus inside the dialog
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled])')
        if (focusable.length === 0) return
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = ''
      window.removeEventListener('keydown', onKey)
    }
  }, [index, close, step])

  const current = index === null ? null : items[index]

  return (
    <>
      <ul className="pg-ld-gallery">
        {items.map((item, i) => (
          <li key={item.key}>
            <button
              type="button"
              className="pg-lightbox-trigger pg-ld-gallery-btn"
              aria-label={`Open ${label} image ${i + 1} of ${items.length}: ${item.alt}`}
              onClick={(e) => {
                triggerRef.current = e.currentTarget
                setIndex(i)
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={sized(item.url, 640)}
                alt={item.alt}
                width={item.width}
                height={item.height}
                loading="lazy"
                className="pg-ld-gallery-img"
              />
            </button>
          </li>
        ))}
      </ul>

      {current && (
        <div className="pg-lightbox-overlay" onClick={close}>
          <div
            ref={dialogRef}
            className="pg-lightbox-modal pg-ld-lightbox"
            role="dialog"
            aria-modal="true"
            aria-label={`${label}, image ${(index ?? 0) + 1} of ${items.length}`}
            onClick={(e) => e.stopPropagation()}
          >
            <button ref={closeRef} type="button" className="pg-lightbox-close" onClick={close} aria-label="Close">
              <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>

            <div className="pg-lightbox-image-wrapper pg-ld-lightbox-wrapper">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={sized(current.url, 2000)} alt={current.alt} className="pg-lightbox-image" />
            </div>

            <p className="pg-lightbox-zoom-tip pg-ld-lightbox-caption" aria-live="polite">
              {current.alt} ({(index ?? 0) + 1} / {items.length})
            </p>

            {items.length > 1 && (
              <>
                <button type="button" className="pg-ld-lightbox-nav pg-ld-lightbox-nav--prev" onClick={() => step(-1)} aria-label="Previous image">
                  &#8249;
                </button>
                <button type="button" className="pg-ld-lightbox-nav pg-ld-lightbox-nav--next" onClick={() => step(1)} aria-label="Next image">
                  &#8250;
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  )
}
