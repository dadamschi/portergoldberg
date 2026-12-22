import Link from 'next/link'
import { PROPERTY_FONT_VARIABLES } from '@/lib/property-fonts'
import {
  PROJECT_TYPE_LABEL,
  STATUS_LABEL,
  absoluteUrl,
  availabilityLabel,
  bedroomsSummary,
  brochureLink,
  developmentNaming,
  formatDeliveryDate,
  groupByResidenceType,
  heroAddressParts,
  interiorLevels,
  joinAnd,
  listingCardPath,
  listedAgents,
  placeLine,
  propertyPath,
  residenceType,
  sentence,
  sharedValue,
  summarizeUnits,
  toGalleryPhotos,
  toParagraphs,
  unitPath,
  type ResidenceGroup,
  type ResidenceType,
} from '@/lib/inventory'
import type { DevelopmentPageData, DevelopmentPageUnit, PropertyExtras } from '@/types'
import { ListingJsonLd } from './ListingJsonLd'
import { PropertyBreadcrumbs } from './PropertyBreadcrumbs'
import { BrochureHero, BrochureNav, FeaturesGrid, GlanceBox, Narrative, type FeatureGroup, type HeroFact, type NavLink } from './brochure/BrochureParts'
import { ContactBand, DeveloperBand, LocationBand } from './brochure/BrochureBands'
import { CraftCarousel, type CraftItem } from './brochure/CraftCarousel'
import { FloorPlanTabs } from './brochure/FloorPlanTabs'
import { PhotoMosaic } from './brochure/PhotoMosaic'
import { UnitButtons, type UnitButtonData } from './brochure/UnitButtons'
import { hasPlanContent, toPlanUnit } from './brochure/plan-data'

type DevelopmentDetailProps = {
  development: DevelopmentPageData
  extras: PropertyExtras
}

const TYPE_INTRO: Record<ResidenceType, string> = {
  Duplex: 'Living on two levels',
  Simplex: 'Single-level living',
  Penthouse: 'Top-floor living',
}

/** Derived bullets for a residence-type box: levels, roof deck, outdoor spaces. */
function typeBullets(group: ResidenceGroup<DevelopmentPageUnit>): string[] {
  const bullets: string[] = []
  const levels = interiorLevels(group.units.flatMap((unit) => unit.levels ?? []))
  if (group.type && levels.length > 0) bullets.push(`${TYPE_INTRO[group.type]}: ${joinAnd(levels)}`)
  const outdoor = new Map<string, string>()
  for (const unit of group.units) {
    const value = unit.outdoorSpace?.trim()
    if (value) outdoor.set(value.toLowerCase(), value)
  }
  const hasRoofDeck = group.units.some((unit) => unit.levels?.includes('Roof Deck'))
  if (hasRoofDeck && ![...outdoor.keys()].some((value) => value.includes('roof'))) bullets.push('Roof deck')
  bullets.push(...outdoor.values())
  return bullets
}

function groupLine(group: ResidenceGroup<DevelopmentPageUnit>): string {
  const numbers = group.units.map((unit) => unit.unitNumber)
  const beds = sharedValue(group.units.map((unit) => unit.beds))
  const baths = sharedValue(group.units.map((unit) => unit.baths))
  return [
    `Unit${numbers.length === 1 ? '' : 's'} ${joinAnd(numbers)}`,
    beds ? `${beds} bed` : null,
    baths ? `${baths} bath` : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** `/inventory/[slug]` for a development, laid out like the property brochure site. */
export function DevelopmentDetail({ development, extras }: DevelopmentDetailProps) {
  const naming = developmentNaming(development)
  const { title } = naming
  const path = propertyPath(development.slug)
  const units = development.units
  const summary = summarizeUnits(units)
  const paragraphs = toParagraphs(development.architectureNarrative)
  const photos = toGalleryPhotos(development.photos ?? [], title)
  const projectLabel = development.projectType ? PROJECT_TYPE_LABEL[development.projectType] : null
  const sharedBeds = sharedValue(units.map((unit) => unit.beds))
  const beds = bedroomsSummary(units.map((unit) => unit.beds))
  const parking = sharedValue(units.map((unit) => unit.parking))
  const delivery =
    development.deliveryLabel ||
    (development.estimatedDeliveryDate ? formatDeliveryDate(development.estimatedDeliveryDate) : null)
  const groups = groupByResidenceType(units)
  const types = groups.map((group) => group.type).filter((type): type is ResidenceType => type !== null)
  const place = placeLine(development.neighborhood, development.city)

  const heading =
    naming.nameIsAddress && development.address
      ? (heroAddressParts(development.address) ?? development.address)
      : development.name
  const heroPlace = naming.nameIsAddress ? place : [development.address, place].filter(Boolean).join(' | ')

  // The brochure's own facts and At a Glance rows win over the computed ones (tools/import-brochure.ts).
  const facts: HeroFact[] = (development.heroFacts ?? []).map(({ value, label }) => ({ value, label }))
  if (facts.length === 0 && summary.total > 0) facts.push({ value: String(summary.total), label: summary.total === 1 ? 'residence' : 'residences' })
  if (!development.heroFacts?.length) {
    if (beds) facts.push(beds)
    if (parking) facts.push({ value: 'Parking', label: parking })
    if (delivery) facts.push({ value: delivery, label: 'expected delivery' })
  }

  const glance: [string, string][] = (development.atAGlance ?? []).map(({ label, value }) => [label, value])
  const computedGlance = glance.length === 0
  const addGlance = (label: string, value: string | null | undefined) => {
    if (computedGlance && value) glance.push([label, value])
  }
  addGlance('Residences', summary.total > 0 ? String(summary.total) : null)
  addGlance('Availability', summary.total > 0 ? availabilityLabel(summary) : null)
  addGlance('Bedrooms', sharedBeds ? `${sharedBeds} in every home` : beds?.value)
  addGlance('Residence types', types.length > 0 ? types.join(', ') : null)
  addGlance('Parking', parking)
  addGlance('Priced from', summary.fromPrice)
  addGlance('Construction', projectLabel)
  addGlance('Delivery', delivery)

  const unitHref = (slug: string | null) => (slug ? unitPath(development.slug, slug) : null)
  const planUnits = units
    .filter(hasPlanContent)
    .map((unit) => toPlanUnit(unit, { label: unit.unitNumber, title: `Unit ${unit.unitNumber}`, href: unitHref(unit.slug) }))
  const unitButtons: UnitButtonData[] = units.map((unit) => ({
    id: unit._id,
    label: unit.unitNumber,
    summary: [residenceType(unit), unit.beds ? `${unit.beds} bed` : null, unit.baths ? `${unit.baths} bath` : null]
      .filter(Boolean)
      .join(' · '),
    statusType: unit.statusType,
    statusLabel: STATUS_LABEL[unit.statusType],
    href: unitHref(unit.slug),
    hasPlan: hasPlanContent(unit),
  }))

  const featureGroups: FeatureGroup[] = [
    { title: 'The Building', items: development.sharedAmenities ?? [] },
    ...(development.finishPackages ?? []).map((pkg) => ({ title: pkg.title, items: pkg.items ?? [] })),
  ].filter((group) => group.items.length > 0)

  // The query caps the list at 15: developments first, then listings by halcyonOrder.
  const craftItems: CraftItem[] = development.isHalcyonProject
    ? extras.halcyonCraft.map((item) => {
        const dimensions = item.image.asset.metadata?.dimensions
        if (!dimensions) throw new Error(`Image ${item.image.asset._id} has no dimensions`)
        if (item.kind === 'development') {
          const otherTitle = developmentNaming(item).title
          return {
            key: item._id,
            src: item.image.asset.url,
            width: dimensions.width,
            height: dimensions.height,
            alt: item.image.alt || `${otherTitle}, Halcyon Development Group`,
            caption: [
              [otherTitle, item.neighborhood].filter(Boolean).join(', '),
              availabilityLabel(summarizeUnits(item.units)),
            ].join(' · '),
            href: propertyPath(item.slug),
          }
        }
        return {
          key: item._id,
          src: item.image.asset.url,
          width: dimensions.width,
          height: dimensions.height,
          alt: item.image.alt || `${item.address}, Halcyon Development Group`,
          caption: [[item.address, item.neighborhood].filter(Boolean).join(', '), STATUS_LABEL[item.statusType]].join(' · '),
          href: listingCardPath(item),
        }
      })
    : []

  const inquiryMessage = `I'm interested in ${title}.`
  const inquiryAddress = development.address ?? title

  const brochure = brochureLink(development.brochureFile, development.brochureUrl, {
    title,
    address: inquiryAddress,
    campaign: 'development-brochure',
  })

  const featuresId = featureGroups.length > 0 ? 'features' : 'gallery'
  const links: NavLink[] = [
    units.length > 0 ? { id: 'residences', label: 'Residences' } : null,
    planUnits.length > 0 ? { id: 'plans', label: 'Floor Plans' } : null,
    featureGroups.length > 0 || photos.length > 0 ? { id: featuresId, label: 'Features' } : null,
    development.address ? { id: 'location', label: 'Location' } : null,
    development.developer ? { id: 'developer', label: 'Developer' } : null,
  ].filter((link): link is NavLink => link !== null)

  return (
    <main className={`pg-bro ${PROPERTY_FONT_VARIABLES}`}>
      <ListingJsonLd
        kind="development"
        url={absoluteUrl(path)}
        development={development}
        summary={summary}
        description={development.seo?.description || paragraphs[0] || ''}
        photos={toGalleryPhotos([development.image, ...(development.photos ?? [])], title)}
      />
      <BrochureNav title={title} links={links} contact={{ message: inquiryMessage, address: inquiryAddress }} />
      <BrochureHero image={development.image} imageAlt={title} heading={heading} place={heroPlace} facts={facts} brochure={brochure} />
      <div className="pg-bro-crumbs">
        <PropertyBreadcrumbs trail={[{ name: title, path }]} />
      </div>

      <section className="pg-bro-band pg-bro-band--intro">
        <div className={`pg-bro-wrap pg-bro-intro${paragraphs.length === 0 ? ' pg-bro-intro--single' : ''}`}>
          <div>
            {/* AI headline (lib/ai); a development without one has no intro heading. */}
            {development.headline && <h2>{development.headline}</h2>}
            <GlanceBox title="AT A GLANCE" rows={glance} />
          </div>
          {paragraphs.length > 0 && <Narrative paragraphs={paragraphs} />}
        </div>
      </section>

      {units.length > 0 && (
        <section className="pg-bro-band pg-bro-navy" id="residences">
          <div className="pg-bro-wrap">
            <h2>The Residences</h2>
            <p className="pg-bro-lede">
              {[
                sharedBeds ? `Every home has ${sharedBeds} bedroom${sharedBeds === '1' ? '' : 's'}.` : null,
                // The brochure's pricing note ("... availability on request") replaces the computed count.
                development.pricingNote || (summary.total > 0 ? `${availabilityLabel(summary)}.` : null),
                planUnits.length > 0 ? 'Choose a unit to open its floor plan.' : null,
              ]
                .filter(Boolean)
                .join(' ')}
            </p>
            {types.length > 0 && (
              <div className={`pg-bro-types pg-bro-types--${groups.length}`}>
                {groups.map((group) => {
                  const bullets = typeBullets(group)
                  const plural = group.units.length > 1 ? 's' : ''
                  const info = development.residenceTypes?.find((item) => item.type === group.type)
                  return (
                    <div key={group.type ?? 'other'} className="pg-bro-type">
                      <h3>{group.type ? `${group.type} Residence${plural}` : `Residence${plural}`}</h3>
                      <div className="pg-bro-type-units">{info?.summary || groupLine(group)}</div>
                      {bullets.length > 0 && (
                        <ul>
                          {bullets.map((bullet) => (
                            <li key={bullet}>{bullet}</li>
                          ))}
                        </ul>
                      )}
                      {info?.note && <p className="pg-bro-type-note">{info.note}</p>}
                    </div>
                  )
                })}
              </div>
            )}
            <UnitButtons units={unitButtons} mode="plans" />
          </div>
        </section>
      )}

      {planUnits.length > 0 && (
        <section className="pg-bro-band" id="plans">
          <div className="pg-bro-wrap">
            <h2>Floor Plans</h2>
            <FloorPlanTabs units={planUnits} />
          </div>
        </section>
      )}

      {featureGroups.length > 0 && (
        <section className="pg-bro-band pg-bro-card" id="features">
          <div className="pg-bro-wrap">
            <h2>Features &amp; Finishes</h2>
            <FeaturesGrid groups={featureGroups} />
          </div>
        </section>
      )}

      {photos.length > 0 && (
        <section className="pg-bro-band" id="gallery">
          <div className="pg-bro-wrap">
            <h2>Gallery</h2>
            <p className="pg-bro-lede">
              {development.galleryNote || `${sentence(`Photos and renderings of ${title}`)} Final selections may vary by residence.`}
            </p>
            {(development.interiorHighlights?.length ?? 0) > 0 && (
              <div className="pg-bro-highlights">
                {development.interiorHighlights?.map((item) => (
                  <div key={item._key}>
                    <h3>{item.title}</h3>
                    <p>{item.text}</p>
                  </div>
                ))}
              </div>
            )}
            <PhotoMosaic photos={photos} label={`${title} photos`} />
          </div>
        </section>
      )}

      {craftItems.length > 0 && (
        <section className="pg-bro-band" id="craft">
          <div className="pg-bro-wrap">
            <CraftCarousel
              items={craftItems}
              heading={
                <>
                  <h2>Halcyon Craftsmanship</h2>
                  <p className="pg-bro-lede">
                    Buildings from Halcyon’s current and past projects across Chicago. {sentence(`None of these are ${title}`)}{' '}
                    <Link href="/halcyon-development" className="pg-bro-goldlink">
                      See all Halcyon developments
                    </Link>
                  </p>
                </>
              }
            />
          </div>
        </section>
      )}

      {development.address && (
        <LocationBand
          address={development.address}
          neighborhood={development.neighborhood}
          city={development.city}
          heading={development.neighborhoodHeading}
          intro={development.neighborhoodIntro}
          map={development.neighborhoodMap}
          mapCredit={development.mapCredit}
          legend={development.mapLegend}
        />
      )}

      {development.developer && (
        <DeveloperBand
          developer={development.developer}
          halcyon={development.isHalcyonProject ? extras.halcyonPage : false}
          about={toParagraphs(development.developerAbout)}
          stats={development.developerStats ?? []}
        />
      )}

      <ContactBand
        agents={listedAgents(extras.agents, development.listingAgentIds)}
        disclaimer={development.disclaimer}
        brochure={brochure}
        inquiryMessage={inquiryMessage}
        inquiryAddress={inquiryAddress}
      />
    </main>
  )
}
