import { ContactBanner } from '@/components/ContactBanner'
import {
  PROJECT_TYPE_LABEL,
  absoluteUrl,
  availabilityLabel,
  developmentNaming,
  formatDeliveryDate,
  propertyPath,
  summarizeUnits,
  toGalleryPhotos,
  toParagraphs,
} from '@/lib/inventory'
import type { DevelopmentPageData } from '@/types'
import { BuildingFeatures } from './BuildingFeatures'
import { DevelopmentHeader } from './DevelopmentHeader'
import { ListingGallery } from './ListingGallery'
import { ListingJsonLd } from './ListingJsonLd'
import { PropertyBreadcrumbs } from './PropertyBreadcrumbs'
import { UnitAvailabilityTable } from './UnitAvailabilityTable'

/** `/inventory/[slug]` for a development: the building and its residences. */
export function DevelopmentDetail({ development }: { development: DevelopmentPageData }) {
  const summary = summarizeUnits(development.units)
  const path = propertyPath(development.slug)
  const paragraphs = toParagraphs(development.architectureNarrative)
  const { title, nameIsAddress } = developmentNaming(development)
  const photos = toGalleryPhotos([development.image, ...(development.photos ?? [])], title)

  const glance: [string, string][] = []
  const addGlance = (label: string, value: string | null | undefined) => {
    if (value) glance.push([label, value])
  }
  addGlance('Address', nameIsAddress ? null : development.address)
  addGlance('Neighborhood', development.neighborhood)
  addGlance('Developer', development.developer)
  addGlance('Construction', development.projectType ? PROJECT_TYPE_LABEL[development.projectType] : null)
  addGlance('Residences', summary.total > 0 ? String(summary.total) : null)
  addGlance('Availability', availabilityLabel(summary))
  addGlance('Bedrooms', summary.bedsRange)
  addGlance('Priced From', summary.fromPrice)
  addGlance(
    'Estimated Delivery',
    development.estimatedDeliveryDate ? formatDeliveryDate(development.estimatedDeliveryDate) : null
  )

  return (
    <main className="pg-property">
      <ListingJsonLd
        kind="development"
        url={absoluteUrl(path)}
        development={development}
        summary={summary}
        description={development.seo?.description || paragraphs[0] || ''}
        photos={photos}
      />
      <DevelopmentHeader development={development} summary={summary} />

      <div className="pg-property-container">
        <PropertyBreadcrumbs trail={[{ name: title, path }]} />
      </div>

      <section
        className={`pg-property-section pg-property-container pg-dev-overview${paragraphs.length === 0 ? ' pg-dev-overview--facts-only' : ''}`}
      >
        {paragraphs.length > 0 && (
          <div className="pg-dev-overview-text">
            <p className="pg-property-kicker">The Building</p>
            <h2 className="pg-property-h2">Architecture &amp; Construction</h2>
            <div className="pg-property-prose">
              {paragraphs.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>
          </div>
        )}
        <aside className="pg-property-card">
          <h2 className="pg-property-card-title">At a Glance</h2>
          <dl className="pg-facts">
            {glance.map(([label, value]) => (
              <div key={label} className="pg-facts-row">
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </aside>
      </section>

      <section id="residences" className="pg-property-section pg-property-container">
        <div className="pg-property-section-head">
          <div>
            <p className="pg-property-kicker">Availability</p>
            <h2 className="pg-property-h2">Residences</h2>
          </div>
          <p className="pg-property-section-meta">{availabilityLabel(summary)}</p>
        </div>
        <UnitAvailabilityTable units={development.units} developmentSlug={development.slug} />
      </section>

      {((development.sharedAmenities?.length ?? 0) > 0 || (development.finishPackages?.length ?? 0) > 0) && (
        <section className="pg-property-band">
          <div className="pg-property-section pg-property-container">
            <p className="pg-property-kicker">Shared by every residence</p>
            <h2 className="pg-property-h2">Amenities &amp; Finishes</h2>
            <BuildingFeatures amenities={development.sharedAmenities} finishPackages={development.finishPackages} />
          </div>
        </section>
      )}

      {photos.length > 1 && (
        <section className="pg-property-section pg-property-container">
          <p className="pg-property-kicker">Gallery</p>
          <h2 className="pg-property-h2">{title}</h2>
          <ListingGallery photos={photos} variant="grid" label={`${title} photos`} />
        </section>
      )}

      <div className="pg-property-container">
        <ContactBanner
          title={`Interested in ${title}?`}
          cta="Reach Out"
          openContactForm
          contactMessage={`I'm interested in ${title}.`}
        />
      </div>
    </main>
  )
}
