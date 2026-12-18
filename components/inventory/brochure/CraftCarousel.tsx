'use client'

import type { ReactNode } from 'react'
import { useRef } from 'react'
import Image from 'next/image'
import Link from 'next/link'

export type CraftItem = {
  key: string
  src: string
  width: number
  height: number
  alt: string
  caption: string
  /** The building's page when it has one. */
  href: string | null
}

/** "Halcyon Craftsmanship": a horizontal strip of other Halcyon buildings with arrow buttons. */
export function CraftCarousel({ heading, items }: { heading: ReactNode; items: CraftItem[] }) {
  const stripRef = useRef<HTMLDivElement>(null)
  const step = (direction: number) => {
    const strip = stripRef.current
    if (strip) strip.scrollBy({ left: direction * strip.clientWidth * 0.8, behavior: 'smooth' })
  }

  return (
    <>
      <div className="pg-bro-galbar">
        <div>{heading}</div>
        <div className="pg-bro-arrows">
          <button type="button" onClick={() => step(-1)} aria-label="Previous buildings">
            ‹
          </button>
          <button type="button" onClick={() => step(1)} aria-label="Next buildings">
            ›
          </button>
        </div>
      </div>
      <div
        className="pg-bro-gal"
        ref={stripRef}
        tabIndex={0}
        aria-label="Halcyon buildings"
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight') step(1)
          if (event.key === 'ArrowLeft') step(-1)
        }}
      >
        {items.map((item) => {
          const image = (
            <Image
              src={item.src}
              alt={item.alt}
              width={item.width}
              height={item.height}
              sizes="(max-width: 760px) 70vw, 480px"
              style={{ width: 'auto' }}
            />
          )
          return (
            <figure key={item.key}>
              {item.href ? <Link href={item.href}>{image}</Link> : image}
              <figcaption>{item.caption}</figcaption>
            </figure>
          )
        })}
      </div>
    </>
  )
}
