'use client'

import Image from 'next/image'
import { useCallback, useEffect, useRef, useState } from 'react'
import { mosaicLayout, sanityImageUrl, type GalleryPhoto, type MosaicSlot } from '@/lib/inventory'

const SLOT_SIZES: Record<MosaicSlot, string> = {
  tall: '(max-width: 760px) 100vw, 33vw',
  wide: '(max-width: 760px) 100vw, 66vw',
  small: '(max-width: 760px) 50vw, 33vw',
  landscape: '(max-width: 760px) 100vw, 66vw',
  full: '100vw',
}

/** Photo mosaic with captions (6-column rows); a photo opens a full-screen lightbox. */
export function PhotoMosaic({ photos, label }: { photos: GalleryPhoto[]; label: string }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null)
  if (photos.length === 0) return null
  const slots = mosaicLayout(photos.length)

  return (
    <div className="pg-bro-mosaic">
      {photos.map((photo, index) => {
        const slot = slots[index]
        if (!slot) throw new Error(`No mosaic slot for photo ${index}`)
        return (
          <figure key={photo.key} className={`pg-bro-mosaic-${slot}`}>
            <button type="button" onClick={() => setOpenIndex(index)} aria-label={`Open photo: ${photo.alt}`}>
              <Image
                src={photo.src}
                alt={photo.alt}
                fill
                sizes={SLOT_SIZES[slot]}
                placeholder={photo.lqip ? 'blur' : 'empty'}
                blurDataURL={photo.lqip}
                style={{ objectFit: 'cover', objectPosition: photo.position }}
              />
            </button>
            {photo.caption && <figcaption>{photo.caption}</figcaption>}
          </figure>
        )
      })}
      {openIndex !== null && (
        <Lightbox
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

type LightboxProps = {
  photos: GalleryPhoto[]
  index: number
  label: string
  onChange: (index: number) => void
  onClose: () => void
}

function Lightbox({ photos, index, label, onChange, onClose }: LightboxProps) {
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
      className="pg-bro-lightbox"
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
      <div className="pg-bro-lightbox-bar" onClick={(event) => event.stopPropagation()}>
        <span>
          {index + 1} / {photos.length}
        </span>
        <button ref={closeRef} type="button" onClick={onClose} aria-label="Close gallery">
          ×
        </button>
      </div>
      <figure onClick={(event) => event.stopPropagation()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={photo.key} src={sanityImageUrl(photo.src, 2000)} alt={photo.alt} />
        {photo.caption && <figcaption>{photo.caption}</figcaption>}
      </figure>
      {multiple && (
        <>
          <button
            type="button"
            className="pg-bro-lightbox-nav pg-bro-lightbox-nav--prev"
            onClick={(event) => {
              event.stopPropagation()
              go(-1)
            }}
            aria-label="Previous photo"
          >
            ‹
          </button>
          <button
            type="button"
            className="pg-bro-lightbox-nav pg-bro-lightbox-nav--next"
            onClick={(event) => {
              event.stopPropagation()
              go(1)
            }}
            aria-label="Next photo"
          >
            ›
          </button>
        </>
      )}
    </div>
  )
}
