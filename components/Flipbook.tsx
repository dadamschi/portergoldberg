'use client'

import { useRef, useState, useCallback, useEffect, forwardRef } from 'react'
import type { CSSProperties, KeyboardEvent, MouseEvent, TouchEvent } from 'react'
import HTMLFlipBook from 'react-pageflip'
import type { FlipbookPage } from '@/types'
import Image from 'next/image'

type FlipbookProps = {
  pages: FlipbookPage[]
  pdfUrl: string
  title: string
}

/**
 * react-pageflip types its ref as `any`. This is the subset of the `page-flip`
 * PageFlip class (node_modules/page-flip/src/PageFlip.ts) that we call.
 */
type PageFlipApi = {
  flip(page: number): void
  flipPrev(): void
  flipNext(): void
}

type FlipBookHandle = {
  pageFlip(): PageFlipApi
}

type PageProps = {
  page: FlipbookPage
  pageNumber: number
}

const BASE_PAGE_WIDTH = 550
const MIN_PAGE_WIDTH = 315
const MAX_PAGE_WIDTH = 1000
const THUMB_WIDTH = 100
const LOUPE_ZOOM = 2.5
// Lens is a band as wide as the page; its height is a share of the page height
const LOUPE_HEIGHT_RATIO = 0.28
const LOUPE_MIN_HEIGHT = 110
const LOUPE_MAX_HEIGHT = 220
// Gap between a fingertip and the lens so the finger doesn't cover it
const LOUPE_TOUCH_GAP = 24

type Loupe = {
  left: number
  top: number
  width: number
  height: number
  src: string
  bgWidth: number
  bgHeight: number
  bgX: number
  bgY: number
}

const Page = forwardRef<HTMLDivElement, PageProps>(({ page, pageNumber }, ref) => {
  return (
    <div ref={ref} className="pg-flipbook-page" data-zoom-src={page.asset.url} style={{ position: 'relative' }}>
      <Image
        src={page.asset.url}
        alt={page.alt}
        className="pg-flipbook-image"
        fill
        sizes="(max-width: 768px) 100vw, 550px"
      />
      <div className="pg-flipbook-page-number">{pageNumber}</div>
    </div>
  )
})

Page.displayName = 'Page'

function getAspectRatio(page: FlipbookPage): number {
  const dimensions = page.asset.metadata?.dimensions
  if (!dimensions) {
    throw new Error(`Flipbook page "${page.alt}" is missing image dimensions`)
  }
  return dimensions.height / dimensions.width
}

export function Flipbook({ pages, pdfUrl, title }: FlipbookProps) {
  const flipBookRef = useRef<FlipBookHandle | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [currentPage, setCurrentPage] = useState(0)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [isMagnifying, setIsMagnifying] = useState(false)
  const [loupe, setLoupe] = useState<Loupe | null>(null)
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const totalPages = pages.length

  if (totalPages === 0) {
    throw new Error(`Flipbook "${title}" has no pages`)
  }
  if (!pdfUrl) {
    throw new Error(`Flipbook "${title}" is missing its PDF`)
  }

  const ratio = getAspectRatio(pages[0])
  const pageWidth = BASE_PAGE_WIDTH
  const pageHeight = Math.round(BASE_PAGE_WIDTH * ratio)

  useEffect(() => {
    const onChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current)
      // page-flip only re-measures its parent on window resize
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const getApi = useCallback((): PageFlipApi => {
    if (!flipBookRef.current) throw new Error('Flipbook is not initialized')
    return flipBookRef.current.pageFlip()
  }, [])

  const onFlip = useCallback((e: { data: number }) => {
    setCurrentPage(e.data)
  }, [])

  const goToPage = useCallback((pageIndex: number) => getApi().flip(pageIndex), [getApi])
  const goToPrev = useCallback(() => getApi().flipPrev(), [getApi])
  const goToNext = useCallback(() => getApi().flipNext(), [getApi])

  const toggleFullscreen = useCallback(async () => {
    const container = containerRef.current
    if (!container) throw new Error('Flipbook container is not mounted')
    if (document.fullscreenElement) {
      await document.exitFullscreen()
    } else {
      await container.requestFullscreen()
    }
  }, [])

  const toggleMagnifier = useCallback(() => {
    setIsMagnifying((on) => !on)
    setLoupe(null)
  }, [])

  /** Find the visible page under the pointer and point the lens at that spot. */
  const updateLoupe = useCallback((clientX: number, clientY: number, isTouch: boolean) => {
    const wrapper = wrapperRef.current
    if (!wrapper) throw new Error('Flipbook wrapper is not mounted')
    const wrapperRect = wrapper.getBoundingClientRect()

    const pageEls = Array.from(wrapper.querySelectorAll<HTMLElement>('.pg-flipbook-page'))
    const pageEl = pageEls.reverse().find((el) => {
      if (getComputedStyle(el).display === 'none') return false
      const r = el.getBoundingClientRect()
      return r.width > 0 && clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom
    })
    if (!pageEl) {
      setLoupe(null)
      return
    }

    const src = pageEl.dataset.zoomSrc
    if (!src) throw new Error('Flipbook page is missing data-zoom-src')
    const r = pageEl.getBoundingClientRect()
    const width = r.width
    const height = Math.min(LOUPE_MAX_HEIGHT, Math.max(LOUPE_MIN_HEIGHT, r.height * LOUPE_HEIGHT_RATIO))
    const bgWidth = r.width * LOUPE_ZOOM
    const bgHeight = r.height * LOUPE_ZOOM
    const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

    // Mouse: band centered on the pointer. Touch: band just above the finger,
    // or just below it when there's no room above.
    let top = clientY - height / 2
    if (isTouch) {
      top = clientY - LOUPE_TOUCH_GAP - height
      if (top < r.top) top = clientY + LOUPE_TOUCH_GAP
    }
    top = clamp(top, r.top, r.bottom - height)

    setLoupe({
      left: r.left - wrapperRect.left,
      top: top - wrapperRect.top,
      width,
      height,
      src,
      bgWidth,
      bgHeight,
      // Keep the magnified spot centered in the band, without running past the page edges
      bgX: clamp(width / 2 - (clientX - r.left) * LOUPE_ZOOM, width - bgWidth, 0),
      bgY: clamp(height / 2 - (clientY - r.top) * LOUPE_ZOOM, height - bgHeight, 0),
    })
  }, [])

  // Stop propagation so page-flip's window listeners don't fold page corners.
  const onLoupeMouseMove = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      e.stopPropagation()
      updateLoupe(e.clientX, e.clientY, false)
    },
    [updateLoupe],
  )

  const onLoupeTouch = useCallback(
    (e: TouchEvent<HTMLDivElement>) => {
      e.stopPropagation()
      const t = e.touches[0]
      if (!t) return
      updateLoupe(t.clientX, t.clientY, true)
    },
    [updateLoupe],
  )

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        goToPrev()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        goToNext()
      }
    },
    [goToPrev, goToNext],
  )

  // Escape turns the magnifier off wherever focus is
  useEffect(() => {
    if (!isMagnifying) return
    const onEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setIsMagnifying(false)
      setLoupe(null)
    }
    document.addEventListener('keydown', onEscape)
    return () => document.removeEventListener('keydown', onEscape)
  }, [isMagnifying])

  const containerStyle = { '--pg-flip-ratio': String(1 / ratio) } as CSSProperties

  return (
    <div
      ref={containerRef}
      className={`pg-flipbook-container ${isFullscreen ? 'pg-flipbook-container--fullscreen' : ''}`}
      style={containerStyle}
      tabIndex={0}
      onKeyDown={onKeyDown}
      role="group"
      aria-label={`${title} flip book`}
    >
      {/* Thumbnail Sidebar */}
      <div className="pg-flipbook-sidebar">
        {pages.map((page, index) => (
          <button
            key={page.asset._id}
            type="button"
            className={`pg-flipbook-thumbnail ${currentPage === index ? 'pg-flipbook-thumbnail--active' : ''}`}
            onClick={() => goToPage(index)}
            aria-label={`Go to page ${index + 1}`}
          >
            <Image
              src={page.asset.url}
              alt={page.alt}
              width={THUMB_WIDTH}
              height={Math.round(THUMB_WIDTH * ratio)}
              sizes="100px"
            />
            <span className="pg-flipbook-thumbnail-number">{index + 1}</span>
          </button>
        ))}
      </div>

      {/* Main Flipbook Area */}
      <div className="pg-flipbook-main">
        <div ref={wrapperRef} className="pg-flipbook-wrapper">
          <HTMLFlipBook
            ref={flipBookRef}
            width={pageWidth}
            height={pageHeight}
            size="stretch"
            minWidth={MIN_PAGE_WIDTH}
            maxWidth={MAX_PAGE_WIDTH}
            minHeight={Math.round(MIN_PAGE_WIDTH * ratio)}
            maxHeight={Math.round(MAX_PAGE_WIDTH * ratio)}
            maxShadowOpacity={0.5}
            showCover={true}
            mobileScrollSupport={true}
            onFlip={onFlip}
            className="pg-flipbook"
            style={{}}
            startPage={0}
            drawShadow={true}
            flippingTime={1000}
            usePortrait={true}
            startZIndex={0}
            autoSize={true}
            clickEventForward={true}
            useMouseEvents={true}
            swipeDistance={30}
            showPageCorners={true}
            disableFlipByClick={false}
          >
            {pages.map((page, index) => (
              <Page key={page.asset._id} page={page} pageNumber={index + 1} />
            ))}
          </HTMLFlipBook>

          {isMagnifying && (
            <div
              className="pg-flipbook-loupe-layer"
              onMouseMove={onLoupeMouseMove}
              onMouseLeave={() => setLoupe(null)}
              onMouseDown={(e) => e.stopPropagation()}
              onMouseUp={(e) => e.stopPropagation()}
              onTouchStart={onLoupeTouch}
              onTouchMove={onLoupeTouch}
              onTouchEnd={(e) => {
                e.stopPropagation()
                setLoupe(null)
              }}
            >
              {loupe && (
                <div
                  className="pg-flipbook-loupe"
                  aria-hidden="true"
                  style={{
                    width: loupe.width,
                    height: loupe.height,
                    left: loupe.left,
                    top: loupe.top,
                    backgroundImage: `url("${loupe.src}")`,
                    backgroundSize: `${loupe.bgWidth}px ${loupe.bgHeight}px`,
                    backgroundPosition: `${loupe.bgX}px ${loupe.bgY}px`,
                  }}
                />
              )}
            </div>
          )}
        </div>

        <div className="pg-flipbook-controls">
          <button
            type="button"
            className="pg-flipbook-btn"
            onClick={goToPrev}
            disabled={currentPage === 0}
            aria-label="Previous page"
          >
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>

          <span className="pg-flipbook-pagination">
            {currentPage === 0 ? 'Cover' : `Page ${currentPage + 1}`} / {totalPages}
          </span>

          <button
            type="button"
            className="pg-flipbook-btn"
            onClick={goToNext}
            disabled={currentPage >= totalPages - 1}
            aria-label="Next page"
          >
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M9 18l6-6-6-6" />
            </svg>
          </button>
        </div>

        <div className="pg-flipbook-actions">
          <button
            type="button"
            className={`pg-flipbook-action ${isMagnifying ? 'pg-flipbook-action--active' : ''}`}
            onClick={toggleMagnifier}
            aria-pressed={isMagnifying}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M21 21l-4.35-4.35M11 8v6M8 11h6" />
            </svg>
            {isMagnifying ? 'Magnifier on' : 'Magnify'}
          </button>
          <button type="button" className="pg-flipbook-action" onClick={toggleFullscreen}>
            {isFullscreen ? 'Exit full screen' : 'Full screen'}
          </button>
          <a className="pg-flipbook-action" href={pdfUrl} download target="_blank" rel="noopener noreferrer">
            Download PDF
          </a>
        </div>
      </div>
    </div>
  )
}
