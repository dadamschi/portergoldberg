import Image from 'next/image'
import { addUtmParams } from '@/lib/utils/utm'
import {
  PROJECT_TYPE_LABEL,
  availabilityLabel,
  developmentNaming,
  formatDeliveryDate,
  hotspotPosition,
  type UnitsSummary,
} from '@/lib/inventory'
import type { DevelopmentPageData } from '@/types'
import { InquireButton } from './InquireButton'

type DevelopmentHeaderProps = {
  development: DevelopmentPageData
  summary: UnitsSummary
}

/**
 * Full-bleed hero for a development: title, place, "N of M available", delivery, actions.
 * When the name is the street address (the usual case) the address is shown once, as the title.
 */
export function DevelopmentHeader({ development, summary }: DevelopmentHeaderProps) {
  const { address, neighborhood, projectType, estimatedDeliveryDate, image } = development
  const naming = developmentNaming(development)
  const projectLabel = projectType ? PROJECT_TYPE_LABEL[projectType] : null
  // With an address title the neighborhood moves to the line under it, so it isn't repeated here.
  const eyebrow = (naming.nameIsAddress ? [projectLabel] : [neighborhood, projectLabel]).filter(Boolean).join(' · ')
  const brochureHref =
    development.brochureFile?.asset?.url ??
    (development.brochureUrl ? addUtmParams(development.brochureUrl, { campaign: 'development-brochure' }) : null)

  return (
    <header className={`pg-dev-hero${image?.asset?.url ? '' : ' pg-dev-hero--plain'}`}>
      {image?.asset?.url && (
        <Image
          src={image.asset.url}
          alt={image.alt || naming.title}
          fill
          priority
          sizes="100vw"
          placeholder={image.asset.metadata?.lqip ? 'blur' : 'empty'}
          blurDataURL={image.asset.metadata?.lqip}
          className="pg-dev-hero-image"
          style={{ objectFit: 'cover', objectPosition: hotspotPosition(image) }}
        />
      )}
      <div className="pg-dev-hero-shade" aria-hidden="true" />
      <div className="pg-dev-hero-inner pg-property-container">
        {eyebrow && <p className="pg-property-eyebrow">{eyebrow}</p>}
        <h1 className="pg-dev-hero-title">{naming.title}</h1>
        {naming.subtitle && <p className="pg-dev-hero-address">{naming.subtitle}</p>}
        <ul className="pg-dev-hero-chips">
          <li className="pg-dev-chip pg-dev-chip--accent">{availabilityLabel(summary)}</li>
          {summary.fromPrice && <li className="pg-dev-chip">From {summary.fromPrice}</li>}
          {estimatedDeliveryDate && (
            <li className="pg-dev-chip">Delivery {formatDeliveryDate(estimatedDeliveryDate)}</li>
          )}
        </ul>
        <div className="pg-dev-hero-actions">
          <a href="#residences" className="pg-property-btn pg-property-btn--light">
            View Residences
          </a>
          <InquireButton
            message={`I'm interested in ${naming.title}${naming.nameIsAddress || !address ? '' : ` at ${address}`}.`}
            address={address ?? naming.title}
            variant="ghost"
          />
          {brochureHref && (
            <a
              href={brochureHref}
              target="_blank"
              rel="noopener noreferrer"
              className="pg-property-btn pg-property-btn--ghost"
            >
              Brochure
            </a>
          )}
        </div>
      </div>
    </header>
  )
}
