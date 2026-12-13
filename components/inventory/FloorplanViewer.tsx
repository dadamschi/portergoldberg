import Image from 'next/image'
import { ImageLightbox } from '@/components/ImageLightbox'
import { formatFileSize, sanityImageUrl } from '@/lib/inventory'
import type { SanityFile, SanityImage } from '@/types'

type FloorplanViewerProps = {
  floorplanImage?: SanityImage | null
  floorplanFile?: SanityFile | null
  /** e.g. "Unit 1N floor plan" */
  title: string
}

/**
 * The floor plan image with a zoomable lightbox. When only the original file exists: an image file is
 * shown the same way, a PDF becomes a link. The original file is offered as a download either way.
 */
export function FloorplanViewer({ floorplanImage, floorplanFile, title }: FloorplanViewerProps) {
  const fileAsset = floorplanFile?.asset
  const fileIsImage = Boolean(fileAsset?.mimeType?.startsWith('image/'))

  if (floorplanImage?.asset?.url) {
    const dimensions = floorplanImage.asset.metadata?.dimensions
    if (!dimensions) throw new Error(`Floor plan image ${floorplanImage.asset._id} has no dimensions`)
    return (
      <div className="pg-floorplan">
        <div className="pg-floorplan-frame">
          <ImageLightbox src={sanityImageUrl(floorplanImage.asset.url, 2400)} alt={floorplanImage.alt || title}>
            <Image
              src={floorplanImage.asset.url}
              alt={floorplanImage.alt || title}
              width={dimensions.width}
              height={dimensions.height}
              sizes="(max-width: 768px) 100vw, 640px"
              className="pg-floorplan-image"
            />
            <span className="pg-floorplan-zoom">Click to enlarge</span>
          </ImageLightbox>
        </div>
        {fileAsset && !fileIsImage && <FloorplanDownload file={fileAsset} label="Download floor plan (PDF)" />}
      </div>
    )
  }

  if (fileAsset && fileIsImage) {
    return (
      <div className="pg-floorplan">
        <div className="pg-floorplan-frame">
          <ImageLightbox src={fileAsset.url} alt={title}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={fileAsset.url} alt={title} className="pg-floorplan-image" />
            <span className="pg-floorplan-zoom">Click to enlarge</span>
          </ImageLightbox>
        </div>
      </div>
    )
  }

  if (fileAsset) {
    return (
      <div className="pg-floorplan">
        <a href={fileAsset.url} target="_blank" rel="noopener noreferrer" className="pg-floorplan-pdf">
          <svg viewBox="0 0 40 48" width="40" height="48" aria-hidden="true" className="pg-floorplan-pdf-icon">
            <path d="M4 2h22l10 10v34H4z" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M26 2v10h10" fill="none" stroke="currentColor" strokeWidth="2" />
            <text x="20" y="35" textAnchor="middle" fontSize="9" fontWeight="700" fill="currentColor">PDF</text>
          </svg>
          <span className="pg-floorplan-pdf-text">
            <span className="pg-floorplan-pdf-title">View the floor plan</span>
            <span className="pg-floorplan-pdf-meta">
              PDF{fileAsset.size ? ` · ${formatFileSize(fileAsset.size)}` : ''} · opens in a new tab
            </span>
          </span>
          <span className="pg-floorplan-pdf-arrow" aria-hidden="true">→</span>
        </a>
      </div>
    )
  }

  return null
}

function FloorplanDownload({ file, label }: { file: SanityFile['asset']; label: string }) {
  return (
    <a href={`${file.url}?dl=`} className="pg-floorplan-download">
      {label}
      {file.size ? ` · ${formatFileSize(file.size)}` : ''}
    </a>
  )
}
