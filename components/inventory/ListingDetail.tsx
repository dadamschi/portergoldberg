import Link from 'next/link'
import { PROPERTY_FONT_VARIABLES } from '@/lib/property-fonts'
import {
  LISTING_TYPE_LABEL,
  STATUS_LABEL,
  absoluteUrl,
  availabilityLabel,
  developmentNaming,
  formatPrice,
  heroAddressParts,
  listingFactRows,
  listedAgents,
  placeLine,
  propertyPath,
  residenceType,
  summarizeUnits,
  toGalleryPhotos,
  toParagraphs,
  unitPath,
  brochureLink,
} from '@/lib/inventory'
import type { PropertyExtras, StandaloneListingPageData, UnitPageData } from '@/types'
import { ListingJsonLd } from './ListingJsonLd'
import { PropertyBreadcrumbs } from './PropertyBreadcrumbs'
import { BrochureHero, BrochureNav, FeaturesGrid, GlanceBox, Narrative, type FeatureGroup, type HeroFact, type NavLink } from './brochure/BrochureParts'
import { ContactBand } from './brochure/BrochureBands'
import { PhotoMosaic } from './brochure/PhotoMosaic'
import { PlanPanel } from './brochure/PlanPanel'
import { UnitButtons, type UnitButtonData } from './brochure/UnitButtons'
import { hasPlanContent, toPlanUnit } from './brochure/plan-data'

type ListingDetailProps =
  | { kind: 'unit'; unit: UnitPageData; extras: PropertyExtras }
  | { kind: 'standalone'; listing: StandaloneListingPageData; extras: PropertyExtras }

/**
 * `/inventory/[slug]/[unit]` (a unit; its building is read through `parentDevelopment->`) and
 * `/inventory/[slug]` for a standalone SFH or condo, in the same brochure layout as the development page.
 */
export function ListingDetail(props: ListingDetailProps) {
  const listing = props.kind === 'unit' ? props.unit : props.listing
  const building = props.kind === 'unit' ? props.unit.parentDevelopment : null
  const buildingTitle = building ? developmentNaming(building).title : null

  const title = props.kind === 'unit' ? `Unit ${props.unit.unitNumber}` : props.listing.address
  const path =
    props.kind === 'unit' ? unitPath(props.unit.parentDevelopment.slug, props.unit.slug) : propertyPath(props.listing.slug)
  const trail =
    building && buildingTitle
      ? [
          { name: buildingTitle, path: propertyPath(building.slug) },
          { name: title, path },
        ]
      : [{ name: title, path }]
  const navTitle = buildingTitle ? `${title} · ${buildingTitle}` : title

  const heading =
    props.kind === 'unit'
      ? { number: title, street: buildingTitle ?? '' }
      : (heroAddressParts(props.listing.address) ?? props.listing.address)
  const place = placeLine(listing.neighborhood || building?.neighborhood, listing.city || building?.city)

  const unitPhotos = toGalleryPhotos([listing.image, ...(listing.photos ?? [])], building ? `${title}, ${buildingTitle}` : title)
  const heroImage = listing.image ?? listing.photos?.[0] ?? building?.image
  const galleryPhotos = toGalleryPhotos(listing.photos ?? [], building ? `${title}, ${buildingTitle}` : title)
  const paragraphs = toParagraphs(listing.description)
  const buildingParagraphs = toParagraphs(building?.architectureNarrative).slice(0, 2)
  const price = formatPrice(listing.price)

  const facts: HeroFact[] = []
  if (price) facts.push({ value: price, label: listing.statusType === 'sold' ? 'sold' : 'list price' })
  if (listing.beds) facts.push({ value: listing.beds, label: listing.beds === '1' ? 'bedroom' : 'bedrooms' })
  if (listing.baths) facts.push({ value: listing.baths, label: listing.baths === '1' ? 'bathroom' : 'bathrooms' })
  if (listing.sqft) facts.push({ value: listing.sqft, label: 'interior' })

  const planUnit = hasPlanContent(listing)
    ? toPlanUnit(listing, { label: props.kind === 'unit' ? props.unit.unitNumber : title, title, href: null })
    : null

  const featureGroups: FeatureGroup[] = building
    ? [
        { title: 'The Building', items: building.sharedAmenities ?? [] },
        ...(building.finishPackages ?? []).map((pkg) => ({ title: pkg.title, items: pkg.items ?? [] })),
      ].filter((group) => group.items.length > 0)
    : []

  const siblings: UnitButtonData[] =
    props.kind === 'unit'
      ? props.unit.parentDevelopment.units.map((unit) => ({
          id: unit._id,
          label: unit.unitNumber,
          summary: [residenceType(unit), unit.beds ? `${unit.beds} bed` : null, unit.baths ? `${unit.baths} bath` : null]
            .filter(Boolean)
            .join(' · '),
          statusType: unit.statusType,
          statusLabel: STATUS_LABEL[unit.statusType],
          href: unit.slug ? unitPath(props.unit.parentDevelopment.slug, unit.slug) : null,
          hasPlan: false,
          current: unit._id === props.unit._id,
        }))
      : []

  const inquiryAddress = building ? `${building.address ?? building.name} Unit ${listing.unitNumber}` : listing.address
  const brochure = brochureLink(building?.brochureFile, listing.brochureUrl || building?.brochureUrl, {
    title: buildingTitle ?? title,
    address: inquiryAddress,
    campaign: 'listing-brochure',
  })
  const inquiryName = building ? `${title} at ${buildingTitle}` : listing.address
  const inquiryMessage = `I'm interested in ${inquiryName}.`

  const links: NavLink[] = [
    { id: 'overview', label: 'Overview' },
    planUnit ? { id: 'plans', label: 'Floor Plan' } : null,
    galleryPhotos.length > 0 ? { id: 'gallery', label: 'Gallery' } : null,
    building ? { id: 'building', label: 'The Building' } : null,
    siblings.length > 0 ? { id: 'residences', label: 'Residences' } : null,
  ].filter((link): link is NavLink => link !== null)

  const typeLabel = building ? null : listing.listingType ? LISTING_TYPE_LABEL[listing.listingType] : null

  return (
    <main className={`pg-bro ${PROPERTY_FONT_VARIABLES}`}>
      {props.kind === 'unit' ? (
        <ListingJsonLd
          kind="unit"
          url={absoluteUrl(path)}
          unit={props.unit}
          description={listing.seo?.description || paragraphs[0] || ''}
          photos={unitPhotos}
        />
      ) : (
        <ListingJsonLd
          kind="standalone"
          url={absoluteUrl(path)}
          listing={props.listing}
          description={listing.seo?.description || paragraphs[0] || ''}
          photos={unitPhotos}
        />
      )}
      <BrochureNav title={navTitle} links={links} contact={{ message: inquiryMessage, address: inquiryAddress }} />
      <BrochureHero
        image={heroImage}
        imageAlt={building ? `${title}, ${buildingTitle}` : title}
        heading={heading}
        place={place}
        facts={facts}
        eyebrow={[listing.status || STATUS_LABEL[listing.statusType], typeLabel].filter(Boolean).join(' · ')}
        brochure={brochure}
      />
      <div className="pg-bro-crumbs">
        <PropertyBreadcrumbs trail={trail} />
      </div>

      <section className="pg-bro-band pg-bro-band--intro" id="overview">
        <div className={`pg-bro-wrap pg-bro-intro${paragraphs.length === 0 ? ' pg-bro-intro--single' : ''}`}>
          <div>
            <h2>{props.kind === 'unit' ? 'About This Residence' : 'About This Home'}</h2>
            <GlanceBox title="PROPERTY DETAILS" rows={listingFactRows(listing)} />
            {!listing.price && building?.pricingNote && <p className="pg-bro-note">{building.pricingNote}</p>}
          </div>
          {paragraphs.length > 0 && <Narrative paragraphs={paragraphs} />}
        </div>
      </section>

      {planUnit && (
        <section className="pg-bro-band pg-bro-card" id="plans">
          <div className="pg-bro-wrap">
            <h2>Floor Plan</h2>
            <PlanPanel unit={planUnit} />
          </div>
        </section>
      )}

      {galleryPhotos.length > 0 && (
        <section className="pg-bro-band" id="gallery">
          <div className="pg-bro-wrap">
            <h2>Gallery</h2>
            <PhotoMosaic photos={galleryPhotos} label={`${title} photos`} />
          </div>
        </section>
      )}

      {building && buildingTitle && (
        <section className="pg-bro-band pg-bro-card" id="building">
          <div className="pg-bro-wrap">
            <p className="pg-bro-kick pg-bro-kick--gold">THE BUILDING</p>
            <h2>{buildingTitle}</h2>
            {buildingParagraphs.length > 0 && (
              <div className="pg-bro-building-copy">
                {buildingParagraphs.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
              </div>
            )}
            {featureGroups.length > 0 && <FeaturesGrid groups={featureGroups} />}
            <Link href={propertyPath(building.slug)} className="pg-bro-textlink">
              View the building →
            </Link>
          </div>
        </section>
      )}

      {props.kind === 'unit' && siblings.length > 0 && (
        <section className="pg-bro-band pg-bro-navy" id="residences">
          <div className="pg-bro-wrap">
            <h2>All Residences</h2>
            <p className="pg-bro-lede">
              {props.unit.parentDevelopment.pricingNote ||
                `${availabilityLabel(summarizeUnits(props.unit.parentDevelopment.units))}.`}
            </p>
            <UnitButtons units={siblings} mode="links" />
          </div>
        </section>
      )}

      <ContactBand
        agents={listedAgents(props.extras.agents, building?.listingAgentIds)}
        disclaimer={building?.disclaimer}
        brochure={brochure}
        inquiryMessage={inquiryMessage}
        inquiryAddress={inquiryAddress}
      />
    </main>
  )
}
