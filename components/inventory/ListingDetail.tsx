import Link from 'next/link'
import { ContactBanner } from '@/components/ContactBanner'
import { addUtmParams } from '@/lib/utils/utm'
import {
  LISTING_TYPE_LABEL,
  absoluteUrl,
  availabilityLabel,
  developmentNaming,
  propertyPath,
  summarizeUnits,
  toGalleryPhotos,
  toParagraphs,
  unitPath,
} from '@/lib/inventory'
import type { StandaloneListingPageData, UnitPageData } from '@/types'
import { BuildingFeatures } from './BuildingFeatures'
import { FloorplanViewer } from './FloorplanViewer'
import { ListingFacts } from './ListingFacts'
import { ListingGallery } from './ListingGallery'
import { ListingHeader } from './ListingHeader'
import { ListingJsonLd } from './ListingJsonLd'
import { PropertyBreadcrumbs } from './PropertyBreadcrumbs'
import { RoomsTable } from './RoomsTable'
import { UnitAvailabilityTable } from './UnitAvailabilityTable'

type ListingDetailProps =
  | { kind: 'unit'; unit: UnitPageData }
  | { kind: 'standalone'; listing: StandaloneListingPageData }

/**
 * `/inventory/[slug]/[unit]` (a unit, with its building read through `parentDevelopment->`) and
 * `/inventory/[slug]` for a standalone SFH or condo.
 */
export function ListingDetail(props: ListingDetailProps) {
  const listing = props.kind === 'unit' ? props.unit : props.listing
  const building = props.kind === 'unit' ? props.unit.parentDevelopment : null
  // The building's display title: its address when the name is the address (the usual case).
  const buildingNaming = building ? developmentNaming(building) : null
  const buildingTitle = buildingNaming?.title ?? null

  const title = props.kind === 'unit' ? `Unit ${props.unit.unitNumber}` : props.listing.address
  const path =
    props.kind === 'unit'
      ? unitPath(props.unit.parentDevelopment.slug, props.unit.slug)
      : propertyPath(props.listing.slug)
  const trail =
    props.kind === 'unit'
      ? [
          { name: developmentNaming(props.unit.parentDevelopment).title, path: propertyPath(props.unit.parentDevelopment.slug) },
          { name: title, path },
        ]
      : [{ name: title, path }]

  const eyebrow = building
    ? [buildingTitle, building.neighborhood].filter(Boolean).join(' · ')
    : [listing.neighborhood, listing.listingType ? LISTING_TYPE_LABEL[listing.listingType] : null]
        .filter(Boolean)
        .join(' · ')
  const city = listing.city || building?.city
  // When the building's title is its address the kicker already shows it, so no address line.
  const addressLine = building
    ? buildingNaming?.nameIsAddress
      ? null
      : [listing.address || building.address, city].filter(Boolean).join(', ')
    : city ?? null

  const photos = toGalleryPhotos(
    [listing.image, ...(listing.photos ?? []), building?.image, ...(building?.photos ?? [])],
    building ? `${title}, ${buildingTitle}` : title
  )
  const paragraphs = toParagraphs(listing.description)
  const buildingParagraphs = toParagraphs(building?.architectureNarrative).slice(0, 2)
  const rooms = listing.rooms ?? []
  const hasFloorplan = Boolean(listing.floorplanImage?.asset || listing.floorplanFile?.asset)
  const externalBrochure = listing.brochureUrl || building?.brochureUrl
  const brochureHref =
    building?.brochureFile?.asset?.url ??
    (externalBrochure ? addUtmParams(externalBrochure, { campaign: 'listing-brochure' }) : null)
  const inquiryAddress = building ? `${building.address ?? building.name} Unit ${listing.unitNumber}` : listing.address
  const descriptionHeading = props.kind === 'unit' ? 'About this residence' : 'About this home'

  return (
    <main className="pg-property pg-property--listing">
      {props.kind === 'unit' ? (
        <ListingJsonLd
          kind="unit"
          url={absoluteUrl(path)}
          unit={props.unit}
          description={listing.seo?.description || paragraphs[0] || ''}
          photos={photos}
        />
      ) : (
        <ListingJsonLd
          kind="standalone"
          url={absoluteUrl(path)}
          listing={props.listing}
          description={listing.seo?.description || paragraphs[0] || ''}
          photos={photos}
        />
      )}

      <div className="pg-property-container">
        <PropertyBreadcrumbs trail={trail} />
        <ListingGallery photos={photos} variant="hero" label={`${title} photos`} />
        <ListingHeader
          eyebrow={eyebrow || undefined}
          title={title}
          addressLine={addressLine}
          statusType={listing.statusType}
          status={listing.status}
          price={listing.price}
          beds={listing.beds}
          baths={listing.baths}
          sqft={listing.sqft}
          inquiryMessage={`I'm interested in ${building ? `${title} at ${buildingTitle}` : listing.address}.`}
          inquiryAddress={inquiryAddress}
          brochureHref={brochureHref}
        />
      </div>

      <section
        className={`pg-property-section pg-property-container pg-listing-body${paragraphs.length === 0 ? ' pg-listing-body--facts-only' : ''}`}
      >
        {paragraphs.length > 0 && (
          <div className="pg-listing-body-main">
            <h2 className="pg-property-h2">{descriptionHeading}</h2>
            <div className="pg-property-prose">
              {paragraphs.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>
          </div>
        )}
        <aside className="pg-property-card">
          <h2 className="pg-property-card-title">Property Details</h2>
          <ListingFacts
            statusType={listing.statusType}
            status={listing.status}
            price={listing.price}
            beds={listing.beds}
            baths={listing.baths}
            sqft={listing.sqft}
            floor={listing.floor}
            exposure={listing.exposure}
            outdoorSpace={listing.outdoorSpace}
            parking={listing.parking}
            hoaMonthly={listing.hoaMonthly}
            annualTaxes={listing.annualTaxes}
            mlsNumber={listing.mlsNumber}
          />
        </aside>
      </section>

      {(hasFloorplan || rooms.length > 0) && (
        <section id="floor-plan" className="pg-property-band">
          <div
            className={`pg-property-section pg-property-container pg-plan-grid${hasFloorplan && rooms.length > 0 ? '' : ' pg-plan-grid--single'}`}
          >
            {hasFloorplan && (
              <div className="pg-plan-grid-plan">
                <p className="pg-property-kicker">Layout</p>
                <h2 className="pg-property-h2">Floor Plan</h2>
                <FloorplanViewer
                  floorplanImage={listing.floorplanImage}
                  floorplanFile={listing.floorplanFile}
                  title={`${title} floor plan`}
                />
              </div>
            )}
            {rooms.length > 0 && (
              <div className="pg-plan-grid-rooms">
                <p className="pg-property-kicker">By level</p>
                <h2 className="pg-property-h2">Rooms &amp; Dimensions</h2>
                <RoomsTable rooms={rooms} />
              </div>
            )}
          </div>
        </section>
      )}

      {building && props.kind === 'unit' && (
        <>
          <section className="pg-property-section pg-property-container pg-unit-building">
            <div className="pg-property-section-head">
              <div>
                <p className="pg-property-kicker">The Building</p>
                <h2 className="pg-property-h2">{buildingTitle}</h2>
              </div>
              <Link href={propertyPath(building.slug)} className="pg-property-link">
                View the building →
              </Link>
            </div>
            {buildingParagraphs.length > 0 && (
              <div className="pg-property-prose pg-unit-building-prose">
                {buildingParagraphs.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
              </div>
            )}
            <BuildingFeatures amenities={building.sharedAmenities} finishPackages={building.finishPackages} />
          </section>

          <section className="pg-property-section pg-property-container">
            <div className="pg-property-section-head">
              <div>
                <p className="pg-property-kicker">Availability</p>
                <h2 className="pg-property-h2">All Residences</h2>
              </div>
              <p className="pg-property-section-meta">{availabilityLabel(summarizeUnits(building.units))}</p>
            </div>
            <UnitAvailabilityTable
              units={building.units}
              developmentSlug={building.slug}
              currentUnitId={props.unit._id}
            />
          </section>
        </>
      )}

      <div className="pg-property-container">
        <ContactBanner
          title={`Interested in ${building ? `${title} at ${buildingTitle}` : listing.address}?`}
          cta="Reach Out"
          openContactForm
          contactMessage={`I'm interested in ${building ? `${title} at ${buildingTitle}` : listing.address}.`}
        />
      </div>
    </main>
  )
}
