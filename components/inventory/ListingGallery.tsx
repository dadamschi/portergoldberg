'use client'

import Image from 'next/image'
import { useCallback, useEffect, useRef, useState } from 'react'
import { sanityImageUrl, type GalleryPhoto } from '@/lib/inventory'

type ListingGalleryProps = {
  photos: GalleryPhoto[]
  /** `hero`: mosaic at the top of a listing page. `grid`: gallery section. */
  variant: 'hero' | 'grid'
  /** Accessible name of the lightbox, e.g. "Unit 1N photos". */
  label: string
}

const GRID_LIMIT = 6

function shownCount(variant: ListingGalleryProps['variant'], total: number): number {
  if (variant === 'grid') return Math.min(total, GRID_LIMIT)
  if (total >= 5) return 5
  if (total >= 3) return 3
  return total
}

export function ListingGallery({ photos, variant, label }: ListingGalleryProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(null)

  if (photos.length === 0) return null

  const shown = photos.slice(0, shownCount(variant, photos.length))
  const hidden = photos.length - shown.length

  return (
    <div className={`pg-gallery pg-gallery--${variant} pg-gallery--count-${shown.length}`}>
      {shown.map((photo, index) => {
        const isLast = index === shown.length - 1
        return (
          <button
            key={photo.key}
            type="button"
            className="pg-gallery-item"
            onClick={() => setOpenIndex(index)}
            aria-label={`Open photo ${index + 1} of ${photos.length}: ${photo.alt}`}
          >
            <Image
              src={photo.src}
              alt={photo.alt}
              fill
              sizes={
                variant === 'hero' && index === 0
                  ? '(max-width: 768px) 100vw, 66vw'
                  : '(max-width: 768px) 50vw, 33vw'
              }
              priority={variant === 'hero' && index === 0}
              placeholder={photo.lqip ? 'blur' : 'empty'}
              blurDataURL={photo.lqip}
              style={{ objectFit: 'cover', objectPosition: photo.position }}
            />
            {variant === 'grid' && isLast && hidden > 0 && (
              <span className="pg-gallery-more">+{hidden} more</span>
            )}
          </button>
        )
      })}

      {variant === 'hero' && photos.length > 1 && (
        <button type="button" className="pg-gallery-all" onClick={() => setOpenIndex(0)}>
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <path
              d="M3 3h6v6H3zM11 3h6v6h-6zM3 11h6v6H3zM11 11h6v6h-6z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            />
          </svg>
          View all {photos.length} photos
        </button>
      )}

      {openIndex !== null && (
        <GalleryLightbox
          photos={photos}
          index={openIndex}
          label={label}
          onChange={setOpenIndex}
          onClose={() => setOpenIndex(null)}
        />
      )}
    </div>
  )
}

type GalleryLightboxProps = {
  photos: GalleryPhoto[]
  index: number
  label: string
  onChange: (index: number) => void
  onClose: () => void
}

function GalleryLightbox({ photos, index, label, onChange, onClose }: GalleryLightboxProps) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const touchStartX = useRef<number | null>(null)

  const go = useCallback(
    (step: number) => onChange((index + step + photos.length) % photos.length),
    [index, onChange, photos.length]
  )

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeRef.current?.focus()
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
      previousFocus?.focus()
    }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowRight') go(1)
      if (event.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, onClose])

  const photo = photos[index]
  if (!photo) throw new Error(`Gallery index ${index} is out of range (${photos.length} photos)`)
  const multiple = photos.length > 1

  return (
    <div
      className="pg-gallery-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onClick={onClose}
      onTouchStart={(event) => {
        touchStartX.current = event.touches[0]?.clientX ?? null
      }}
      onTouchEnd={(event) => {
        const start = touchStartX.current
        const end = event.changedTouches[0]?.clientX
        touchStartX.current = null
        if (start === null || end === undefined || !multiple) return
        if (Math.abs(end - start) > 50) go(end < start ? 1 : -1)
      }}
    >
      <div className="pg-gallery-lightbox-bar" onClick={(event) => event.stopPropagation()}>
        <span className="pg-gallery-lightbox-count">
          {index + 1} / {photos.length}
        </span>
        <button
          ref={closeRef}
          type="button"
          className="pg-gallery-lightbox-close"
          onClick={onClose}
          aria-label="Close gallery"
        >
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>
      </div>

      <figure className="pg-gallery-lightbox-figure" onClick={(event) => event.stopPropagation()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={photo.key}
          src={sanityImageUrl(photo.src, 2000)}
          alt={photo.alt}
          className="pg-gallery-lightbox-image"
        />
        {photo.caption && <figcaption>{photo.caption}</figcaption>}
      </figure>

      {multiple && (
        <>
          <button
            type="button"
            className="pg-gallery-lightbox-nav pg-gallery-lightbox-nav--prev"
            onClick={(event) => {
              event.stopPropagation()
              go(-1)
            }}
            aria-label="Previous photo"
          >
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
          <button
            type="button"
            className="pg-gallery-lightbox-nav pg-gallery-lightbox-nav--next"
            onClick={(event) => {
              event.stopPropagation()
              go(1)
            }}
            aria-label="Next photo"
          >
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
              <path d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </>
      )}
    </div>
  )
}
