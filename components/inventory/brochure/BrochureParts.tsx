import Image from 'next/image'
import { hotspotPosition, type BrochureLink } from '@/lib/inventory'
import type { SanityImage } from '@/types'
import { BrochureDownloadButton } from '../BrochureDownloadButton'
import { InquireButton } from '../InquireButton'

/** Small presentational pieces of the brochure-style property pages (Server Components). */

export type NavLink = { id: string; label: string }

/**
 * Download Brochure (uploaded PDF: asks for an email in the Let's Connect slider, then the browser
 * saves it) or View the Brochure (hosted, new tab).
 */
export function BrochureButton({ brochure, className }: { brochure: BrochureLink; className: string }) {
  return brochure.kind === 'download' ? (
    <BrochureDownloadButton
      href={brochure.href}
      title={brochure.title}
      address={brochure.address}
      label={brochure.label}
      className={className}
    />
  ) : (
    <a href={brochure.href} target="_blank" rel="noopener noreferrer" className={className}>
      {brochure.label}
    </a>
  )
}

/**
 * Sticky navy section nav under the site header. Only sections that render get a link.
 * Contact opens the Let's Connect slider prefilled for this property instead of scrolling.
 */
export function BrochureNav({
  title,
  links,
  contact,
}: {
  title: string
  links: NavLink[]
  contact: { message: string; address: string }
}) {
  return (
    <nav className="pg-bro-nav" aria-label={`${title} sections`}>
      <a href="#top" className="pg-bro-nav-title">
        {title}
      </a>
      <ul>
        {links.map((link) => (
          <li key={link.id}>
            <a href={`#${link.id}`}>{link.label}</a>
          </li>
        ))}
        <li>
          <InquireButton message={contact.message} address={contact.address} label="Contact" className="pg-bro-nav-contact" />
        </li>
      </ul>
    </nav>
  )
}

export type HeroFact = { value: string; label: string }

type BrochureHeroProps = {
  image: SanityImage | null | undefined
  imageAlt: string
  /** A street address split for the display type ("2150" / "North Seminary Ave."), or a plain name. */
  heading: { number: string; street: string } | string
  place: string
  facts: HeroFact[]
  /** Small label above the heading, e.g. a unit's status. */
  eyebrow?: string
  brochure?: BrochureLink | null
}

/** Full-height hero: photo, display heading, "Neighborhood | City, IL", facts row. */
export function BrochureHero({ image, imageAlt, heading, place, facts, eyebrow, brochure }: BrochureHeroProps) {
  return (
    <header className={`pg-bro-hero${image?.asset?.url ? '' : ' pg-bro-hero--plain'}`} id="top">
      {image?.asset?.url && (
        <div className="pg-bro-hero-media">
          <Image
            src={image.asset.url}
            alt={image.alt || imageAlt}
            fill
            priority
            sizes="100vw"
            placeholder={image.asset.metadata?.lqip ? 'blur' : 'empty'}
            blurDataURL={image.asset.metadata?.lqip}
            style={{ objectFit: 'cover', objectPosition: hotspotPosition(image) ?? '50% 40%' }}
          />
        </div>
      )}
      <div className="pg-bro-hero-in">
        {eyebrow && <p className="pg-bro-hero-eyebrow">{eyebrow}</p>}
        <h1>
          {typeof heading === 'string' ? (
            heading
          ) : (
            <>
              {heading.number}
              <span>{heading.street}</span>
            </>
          )}
        </h1>
        {place && <p className="pg-bro-hero-place">{place}</p>}
        {facts.length > 0 && (
          <div className="pg-bro-facts">
            {facts.map((fact) => (
              <div key={fact.label}>
                <b>{fact.value}</b>
                {fact.label}
              </div>
            ))}
          </div>
        )}
        {brochure && <BrochureButton brochure={brochure} className="pg-bro-btn pg-bro-btn--ghost pg-bro-hero-brochure" />}
      </div>
    </header>
  )
}

/** Navy "At a glance" box: label/value rows. */
export function GlanceBox({ title, rows }: { title: string; rows: [string, string][] }) {
  if (rows.length === 0) return null
  return (
    <div className="pg-bro-glance">
      <p className="pg-bro-kick">{title}</p>
      {rows.map(([label, value]) => (
        <div key={label} className="pg-bro-glance-row">
          <span>{label}</span>
          <b>{value}</b>
        </div>
      ))}
    </div>
  )
}

export type FeatureGroup = { title: string; items: string[] }

/** Features & Finishes: column-flowing groups, a gold rule under each title. */
export function FeaturesGrid({ groups }: { groups: FeatureGroup[] }) {
  return (
    <div className="pg-bro-fgrid">
      {groups.map((group) => (
        <div key={group.title} className="pg-bro-fgroup">
          <h3>{group.title}</h3>
          <ul>
            {group.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

/** Narrative copy: the first paragraph set large in the display face, the rest as body text. */
export function Narrative({ paragraphs }: { paragraphs: string[] }) {
  return (
    <div className="pg-bro-narrative">
      {paragraphs.map((paragraph, index) => (
        <p key={paragraph} className={index === 0 ? 'pg-bro-first' : undefined}>
          {paragraph}
        </p>
      ))}
    </div>
  )
}
