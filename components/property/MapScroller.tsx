'use client'

import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'

/** On narrow screens the map is wider than the viewport; start the scroll near the property marker. */
export function MapScroller({ children, focusX = 0.44 }: { children: ReactNode; focusX?: number }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const center = () => {
      if (el.scrollWidth > el.clientWidth) {
        el.scrollLeft = Math.max(0, el.scrollWidth * focusX - el.clientWidth / 2)
      }
    }
    const img = el.querySelector('img')
    if (img && !img.complete) {
      img.addEventListener('load', center, { once: true })
      return () => img.removeEventListener('load', center)
    }
    center()
  }, [focusX])

  return (
    <div ref={ref} className="pg-prop-mapscroll">
      {children}
    </div>
  )
}
