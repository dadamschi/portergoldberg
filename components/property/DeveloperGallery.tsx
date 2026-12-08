'use client'

import { useRef } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'

/** Horizontal scroll-snap strip with previous/next buttons. Figures are rendered by the server. */
export function DeveloperGallery({ heading, children }: { heading: ReactNode; children: ReactNode }) {
  const stripRef = useRef<HTMLDivElement>(null)

  const step = (direction: 1 | -1) => {
    const strip = stripRef.current
    if (!strip) return
    strip.scrollBy({ left: direction * strip.clientWidth * 0.8, behavior: 'smooth' })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight') step(1)
    if (event.key === 'ArrowLeft') step(-1)
  }

  return (
    <>
      <div className="pg-prop-galbar">
        <div>{heading}</div>
        <div className="pg-prop-arrows">
          <button type="button" aria-label="Previous photo" onClick={() => step(-1)}>
            ‹
          </button>
          <button type="button" aria-label="Next photo" onClick={() => step(1)}>
            ›
          </button>
        </div>
      </div>
      <div ref={stripRef} className="pg-prop-strip" tabIndex={0} role="region" aria-label="Other Halcyon buildings" onKeyDown={onKeyDown}>
        {children}
      </div>
    </>
  )
}
