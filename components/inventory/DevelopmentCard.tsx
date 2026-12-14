'use client'

import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { addUtmParams } from '@/lib/utils/utm'
import { openContactForm } from '@/lib/utils/contact'
import { availabilityLabel, developmentNaming, hotspotPosition, propertyPath, summarizeUnits } from '@/lib/inventory'
import type { DevelopmentCardData } from '@/types'

type DevelopmentCardProps = {
  development: DevelopmentCardData
}

/**
 * One card per development in the listing grids, styled like `ListingCard`. Availability
 * ("N of M available") is computed from the development's units.
 */
export function DevelopmentCard({ development }: DevelopmentCardProps) {
  const [isActive, setIsActive] = useState(false)
  const { slug, address, neighborhood, image, brochureUrl, units } = development
  const naming = developmentNaming(development)
  // Address title: "Neighborhood · City" under it. A distinct name: "Address · Neighborhood".
  const subtitle = naming.nameIsAddress ? naming.place : [address, neighborhood].filter(Boolean).join(' · ')
  const summary = summarizeUnits(units)
  const href = propertyPath(slug)
  const badgeClass = summary.soldOut
    ? 'pg-listing-status--sold'
    : summary.available > 0
      ? 'pg-listing-status--active'
      : 'pg-listing-status--coming'

  const amenities = [
    summary.total > 0 ? `${summary.total} Residence${summary.total === 1 ? '' : 's'}` : null,
    summary.bedsRange ? `${summary.bedsRange} Beds` : null,
  ]
    .filter(Boolean)
    .join(' | ')

  const handleCardClick = (event: React.MouseEvent) => {
    if (window.matchMedia('(hover: none)').matches) {
      if ((event.target as HTMLElement).closest('a, button')) return
      setIsActive(!isActive)
    }
  }

  return (
    <div className={`pg-listing-card ${isActive ? 'pg-listing-card--active' : ''}`} onClick={handleCardClick}>
      <div className="pg-listing-image-wrapper">
        <div className="pg-listing-image">
          {image?.asset?.url ? (
            <Image
              src={image.asset.url}
              alt={image.alt || [naming.title, neighborhood].filter(Boolean).join(', ')}
              fill
              sizes="400px"
              style={{ objectFit: 'cover', objectPosition: hotspotPosition(image) }}
            />
          ) : (
            <div className="pg-listing-placeholder">
              <span>{naming.title}</span>
            </div>
          )}
          <span className={`pg-listing-status ${badgeClass}`}>{availabilityLabel(summary)}</span>
        </div>
        <div className="pg-listing-actions">
          <Link href={href} className="pg-listing-btn">
            View Residences
          </Link>
          {brochureUrl && (
            <a
              href={addUtmParams(brochureUrl, { campaign: 'listing-brochure' })}
              target="_blank"
              rel="noreferrer"
              className="pg-listing-btn"
            >
              Brochure
            </a>
          )}
          <button
            type="button"
            onClick={() => openContactForm(`I'm interested in ${naming.title}.`, address ?? naming.title)}
            className="pg-listing-btn pg-listing-btn--contact"
          >
            Inquire
          </button>
        </div>
      </div>
      <div className="pg-listing-info">
        <div className="pg-listing-price">
          {summary.soldOut ? 'Sold Out' : summary.fromPrice ? `From ${summary.fromPrice}` : 'Inquire for pricing'}
        </div>
        {amenities && <div className="pg-listing-amenities">{amenities}</div>}
        <div className="pg-listing-address">
          <Link href={href} className="pg-listing-address-link">
            {naming.title}
          </Link>
        </div>
        {subtitle && <div className="pg-listing-address">{subtitle}</div>}
      </div>
    </div>
  )
}
