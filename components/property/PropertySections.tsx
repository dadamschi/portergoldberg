import type { CSSProperties } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import type { PropertyLegendColor, PropertyPage } from '@/types'
import {
  DEFAULT_PROPERTY_DISCLAIMER,
  PROPERTY_STATUS_LABEL,
  displayPhone,
  googleMapsUrl,
  isPortrait,
  propertyFacts,
  propertyHeroImage,
  propertyLocationLine,
  propertyPath,
  splitAddress,
  telHref,
} from '@/lib/property'
import { addUtmParams } from '@/lib/utils/utm'
import { FloorPlanViewer } from './FloorPlanViewer'
import { UnitPicker } from './UnitPicker'
import { DeveloperGallery } from './DeveloperGallery'
import { MapScroller } from './MapScroller'
import { InquireButton } from './InquireButton'

type SectionProps = { property: PropertyPage }

export type PropertySectionId =
  | 'residences'
  | 'plans'
  | 'features'
  | 'design'
  | 'craftsmanship'
  | 'location'
  | 'developer'
  | 'contact'

const NAV_LABELS: Record<PropertySectionId, string> = {
  residences: 'Residences',
  plans: 'Floor Plans',
  features: 'Features',
  design: 'Design',
  craftsmanship: 'Craftsmanship',
  location: 'Location',
  developer: 'Developer',
  contact: 'Contact',
}

// Sections hidden from the nav to keep it short; they are still reachable by scrolling.
const NAV_HIDDEN: PropertySectionId[] = ['craftsmanship']

/** Which optional sections have enough content to render, in page order. */
export function getPropertySections(property: PropertyPage): PropertySectionId[] {
  const s = property.site
  const sections: PropertySectionId[] = []
  if (s.residenceTypes?.length || s.units?.length) sections.push('residences')
  if (s.units?.some((u) => u.floorPlan?.asset || u.dimensions?.length)) sections.push('plans')
  if (s.featureGroups?.length) sections.push('features')
  if (s.gallery?.length) sections.push('design')
  if (property.developerProjects?.length) sections.push('craftsmanship')
  if (s.mapImage?.asset || s.legendGroups?.length || s.locationIntro) sections.push('location')
  if (s.developerName && (s.developerBio?.length || s.developerQuote)) sections.push('developer')
  sections.push('contact')
  return sections
}

export function PropertyNav({ property, sections }: SectionProps & { sections: PropertySectionId[] }) {
  const links = sections.filter((id) => !NAV_HIDDEN.includes(id))
  return (
    <nav className="pg-prop-nav" aria-label={`${property.address} sections`}>
      <a href="#top" className="pg-prop-nav-title">
        {property.address}
      </a>
      <ul>
        {links.map((id) => (
          <li key={id}>
            <a href={`#${id}`}>{NAV_LABELS[id]}</a>
          </li>
        ))}
        {property.brochure && (
          <li>
            <Link href={`${propertyPath(property.slug)}/brochure`}>Brochure</Link>
          </li>
        )}
      </ul>
    </nav>
  )
}

export function PropertyHero({ property }: SectionProps) {
  const hero = propertyHeroImage(property)
  const { number, street } = splitAddress(property.address)
  const facts = propertyFacts(property)
  const dimensions = hero.asset.metadata?.dimensions
  const objectPosition = hero.hotspot ? `${hero.hotspot.x * 100}% ${hero.hotspot.y * 100}%` : '50% 40%'

  return (
    <header className="pg-prop-hero" id="top">
      <div
        className="pg-prop-hero-media"
        style={dimensions ? ({ '--pg-prop-hero-ratio': `${dimensions.width} / ${dimensions.height}` } as CSSProperties) : undefined}
      >
        <Image
          src={hero.asset.url}
          alt={hero.alt || `${property.address}, ${property.neighborhood ?? 'Chicago'}`}
          fill
          priority
          sizes="100vw"
          quality={85}
          style={{ objectFit: 'cover', objectPosition }}
        />
        {property.site.heroImage?.label && <span className="pg-prop-tag">{property.site.heroImage.label}</span>}
      </div>
      <div className="pg-prop-hero-in">
        <h1>
          {number ?? street}
          {number && <span>{street.toUpperCase()}</span>}
        </h1>
        <p className="pg-prop-hero-loc">{propertyLocationLine(property)}</p>
        {property.site.tagline && <p className="pg-prop-hero-tagline">{property.site.tagline}</p>}
        {facts.length > 0 && (
          <div className="pg-prop-facts">
            {facts.map((fact) => (
              <div key={fact._key}>
                <b>{fact.value}</b>
                {fact.label}
              </div>
            ))}
          </div>
        )}
      </div>
    </header>
  )
}

export function PropertyIntro({ property }: SectionProps) {
  const { introHeading, introParagraphs, glance } = property.site
  if (!introHeading && !introParagraphs?.length && !glance?.length) return null
  const [lead, ...rest] = introParagraphs ?? []

  return (
    <section className="pg-prop-band pg-prop-band--plain">
      <div className="pg-prop-wrap pg-prop-intro">
        <div>
          {introHeading && <h2>{introHeading}</h2>}
          {glance && glance.length > 0 && (
            <div className="pg-prop-glance">
              <p className="pg-prop-kick">AT A GLANCE</p>
              {glance.map((row) => (
                <div key={row._key}>
                  <span>{row.label}</span>
                  <b>{row.value}</b>
                </div>
              ))}
            </div>
          )}
        </div>
        {lead && (
          <div>
            <p className="pg-prop-lead">{lead}</p>
            {rest.map((paragraph, i) => (
              <p key={i}>{paragraph}</p>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

export function PropertyResidences({ property }: SectionProps) {
  const { residencesHeading, residencesIntro, residenceTypes, units } = property.site
  if (!residenceTypes?.length && !units?.length) return null
  const hasPlans = units?.some((u) => u.floorPlan?.asset || u.dimensions?.length)

  return (
    <section className="pg-prop-band pg-prop-navy" id="residences">
      <div className="pg-prop-wrap">
        <h2>{residencesHeading || 'The Residences'}</h2>
        {residencesIntro && <p className="pg-prop-lede">{residencesIntro}</p>}
        {residenceTypes && residenceTypes.length > 0 && (
          <div className={`pg-prop-types pg-prop-types--${Math.min(residenceTypes.length, 3)}`}>
            {residenceTypes.map((type) => (
              <div key={type._key} className="pg-prop-type">
                <h3>{type.name}</h3>
                {type.summary && <div className="pg-prop-type-units">{type.summary}</div>}
                {type.highlights && type.highlights.length > 0 && (
                  <ul>
                    {type.highlights.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
        {units && units.length > 0 && hasPlans && <UnitPicker units={units} />}
      </div>
    </section>
  )
}

export function PropertyFloorPlans({ property }: SectionProps) {
  const units = property.site.units?.filter((u) => u.floorPlan?.asset || u.dimensions?.length)
  if (!units?.length) return null
  return (
    <section className="pg-prop-band pg-prop-band--plain" id="plans">
      <div className="pg-prop-wrap">
        <h2>Floor Plans</h2>
        <FloorPlanViewer units={units} note={property.site.floorPlanNote} />
      </div>
    </section>
  )
}

export function PropertyFeatures({ property }: SectionProps) {
  const groups = property.site.featureGroups
  if (!groups?.length) return null
  return (
    <section className="pg-prop-band pg-prop-card" id="features">
      <div className="pg-prop-wrap">
        <h2>Features &amp; Finishes</h2>
        <div className="pg-prop-fgrid">
          {groups.map((group) => (
            <div key={group._key} className="pg-prop-fgroup">
              <h3>{group.title}</h3>
              {group.items && group.items.length > 0 && (
                <ul>
                  {group.items.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

export function PropertyGallery({ property }: SectionProps) {
  const { gallery, galleryHeading, galleryIntro, galleryNote } = property.site
  if (!gallery?.length) return null
  return (
    <section className="pg-prop-band pg-prop-band--plain" id="design">
      <div className="pg-prop-wrap">
        <h2>{galleryHeading || 'Gallery'}</h2>
        {galleryIntro && <p className="pg-prop-lede">{galleryIntro}</p>}
        <div className="pg-prop-mosaic-frame">
        <div className="pg-prop-mosaic">
          {gallery.map((image) => {
            const portrait = isPortrait(image)
            return (
              <figure key={image._key} className={portrait ? 'pg-prop-mosaic-portrait' : 'pg-prop-mosaic-landscape'}>
                <Image
                  src={image.asset.url}
                  alt={image.alt || image.caption || property.address}
                  fill
                  sizes={portrait ? '(max-width: 760px) 50vw, 400px' : '(max-width: 760px) 100vw, 820px'}
                  style={{ objectFit: 'cover' }}
                />
                {image.caption && <figcaption>{image.caption}</figcaption>}
              </figure>
            )
          })}
        </div>
        </div>
        {galleryNote && <p className="pg-prop-note">{galleryNote}</p>}
      </div>
    </section>
  )
}

export function PropertyDeveloperProjects({ property }: SectionProps) {
  const projects = property.developerProjects
  if (!projects?.length) return null
  return (
    <section className="pg-prop-band pg-prop-band--plain" id="craftsmanship">
      <div className="pg-prop-wrap">
        <DeveloperGallery
          heading={
            <>
              <h2>Halcyon Craftsmanship</h2>
              <p className="pg-prop-lede">
                Buildings from Halcyon’s current and past projects across Chicago. None of these are {property.address}.{' '}
                <Link href="/halcyon-development" className="pg-prop-gold-link">
                  See all Halcyon developments
                </Link>
              </p>
            </>
          }
        >
          {projects.map((project) => {
            const dims = project.image.asset.metadata?.dimensions
            if (!dims) {
              throw new Error(`Listing image for ${project.address} is missing dimensions`)
            }
            const caption = [
              [project.address, project.neighborhood].filter(Boolean).join(', '),
              PROPERTY_STATUS_LABEL[project.statusType],
            ].join(' · ')
            return (
              <figure key={project._id}>
                <Image
                  src={project.image.asset.url}
                  alt={project.image.alt || `${project.address}, Halcyon Development`}
                  width={dims.width}
                  height={dims.height}
                  sizes="(max-width: 760px) 70vw, 480px"
                />
                <figcaption>{caption}</figcaption>
              </figure>
            )
          })}
        </DeveloperGallery>
      </div>
    </section>
  )
}

const LEGEND_CLASS: Record<PropertyLegendColor, string> = {
  gold: 'pg-prop-mk--gold',
  navy: 'pg-prop-mk--navy',
  green: 'pg-prop-mk--green',
}

export function PropertyLocation({ property }: SectionProps) {
  const { mapImage, legendGroups, locationHeading, locationIntro } = property.site
  if (!mapImage?.asset && !legendGroups?.length && !locationIntro) return null
  const mapDims = mapImage?.asset.metadata?.dimensions
  let marker = 0

  return (
    <section className="pg-prop-band pg-prop-navy" id="location">
      <div className="pg-prop-wrap">
        <p className="pg-prop-kick">LOCATION</p>
        <h2>{locationHeading || property.neighborhood || 'Location'}</h2>
        {locationIntro && <p className="pg-prop-lede">{locationIntro}</p>}
        {mapImage?.asset && mapDims && (
          <figure className="pg-prop-map">
            <MapScroller>
              <Image
                src={mapImage.asset.url}
                alt={mapImage.alt || `Neighborhood map around ${property.address}`}
                width={mapDims.width}
                height={mapDims.height}
                sizes="(max-width: 700px) 760px, 1240px"
              />
            </MapScroller>
            {mapImage.credit && (
              <figcaption>
                <span className="pg-prop-maphint">Swipe to explore the map · </span>
                {mapImage.credit}
              </figcaption>
            )}
          </figure>
        )}
        {legendGroups && legendGroups.length > 0 && (
          <div className="pg-prop-legend">
            {legendGroups.map((group) => (
              <div key={group._key}>
                <h3>{group.title}</h3>
                <ul>
                  {(group.places ?? []).map((place, i) => {
                    marker += 1
                    return (
                      <li key={i}>
                        <span className={`pg-prop-mk ${LEGEND_CLASS[group.color ?? 'gold']}`}>{marker}</span>
                        {place}
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
        <p className="pg-prop-maplink-row">
          <a className="pg-prop-maplink" href={googleMapsUrl(property)} target="_blank" rel="noopener noreferrer">
            Open in Google Maps
          </a>
        </p>
      </div>
    </section>
  )
}

export function PropertyDeveloper({ property }: SectionProps) {
  const { developerName, developerBio, developerQuote, developerQuoteAttribution } = property.site
  if (!developerName || (!developerBio?.length && !developerQuote)) return null
  return (
    <section className="pg-prop-band pg-prop-band--plain" id="developer">
      <div className="pg-prop-wrap pg-prop-dev">
        <div>
          <h2>{developerName}</h2>
          {developerBio?.map((paragraph, i) => (
            <p key={i}>{paragraph}</p>
          ))}
        </div>
        {developerQuote && (
          <blockquote className="pg-prop-quote">
            “{developerQuote}”
            {developerQuoteAttribution && <cite>{developerQuoteAttribution}</cite>}
          </blockquote>
        )}
      </div>
    </section>
  )
}

export function PropertyContact({ property }: SectionProps) {
  const brochureHref = property.brochure ? `${propertyPath(property.slug)}/brochure` : null
  return (
    <section className="pg-prop-band pg-prop-navy pg-prop-contact" id="contact">
      <div className="pg-prop-wrap">
        <h2>
          Exclusively Listed By
          <br />
          PorterGoldberg Residential
        </h2>
        <div className={`pg-prop-agents${property.agents.length === 1 ? ' pg-prop-agents--one' : ''}`}>
          {property.agents.map((agent) => {
            const photoDims = agent.photo?.asset.metadata?.dimensions
            return (
              <div key={agent._id} className="pg-prop-agent">
                {agent.photo?.asset && photoDims && (
                  <Image
                    className="pg-prop-agent-photo"
                    src={agent.photo.asset.url}
                    alt={agent.photo.alt || agent.name}
                    width={photoDims.width}
                    height={photoDims.height}
                    sizes="(max-width: 640px) 104px, 330px"
                  />
                )}
                <h3>{agent.name}</h3>
                <div className="pg-prop-agent-title">PorterGoldberg Residential</div>
                <div>
                  <a href={telHref(agent.phone)}>{displayPhone(agent.phone)}</a>
                </div>
                <div>
                  <a href={`mailto:${agent.email}`}>{agent.email}</a>
                </div>
              </div>
            )
          })}
        </div>
        <div className="pg-prop-cta-row">
          <InquireButton address={property.address} neighborhood={property.neighborhood} label="Schedule a Showing" />
          {brochureHref && (
            <Link href={brochureHref} className="pg-prop-btn pg-prop-btn--ghost">
              View the Brochure
            </Link>
          )}
          {!brochureHref && property.brochureUrl && (
            <a
              href={addUtmParams(property.brochureUrl, { campaign: 'property-page-brochure' })}
              target="_blank"
              rel="noopener noreferrer"
              className="pg-prop-btn pg-prop-btn--ghost"
            >
              View the Brochure
            </a>
          )}
        </div>
        <div className="pg-prop-logos">
          <Link href="/" aria-label="PorterGoldberg Residential home">
            <Image src="/PorterGoldberg-Residential.webp" alt="PorterGoldberg Residential" width={220} height={24} />
          </Link>
          <span>Jameson | Sotheby’s International Realty</span>
        </div>
        <p className="pg-prop-legal">{property.site.legalDisclaimer || DEFAULT_PROPERTY_DISCLAIMER}</p>
      </div>
    </section>
  )
}
