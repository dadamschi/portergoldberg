import Image from 'next/image'
import Link from 'next/link'
import { ImageLightbox } from '@/components/ImageLightbox'
import { googleMapsUrl, phoneLink, sanityImageUrl } from '@/lib/inventory'
import type { LabeledValue, MapLegendGroup, PropertyAgent, PropertyExtras, SanityImage } from '@/types'
import { InquireButton } from '../InquireButton'

/**
 * Location: address, the brochure's neighborhood intro, its numbered map with the legend (when imported)
 * and a Google Maps link.
 */
export function LocationBand({
  address,
  neighborhood,
  city,
  heading,
  intro,
  map,
  mapCredit,
  legend,
}: {
  address: string
  neighborhood?: string | null
  city?: string | null
  heading?: string | null
  intro?: string | null
  map?: SanityImage | null
  mapCredit?: string | null
  legend?: MapLegendGroup[] | null
}) {
  const fullAddress = [address, city, 'IL'].filter(Boolean).join(', ')
  const mapDimensions = map?.asset?.metadata?.dimensions
  if (map?.asset && !mapDimensions) throw new Error(`Map image ${map.asset._id} has no dimensions`)
  const groups = (legend ?? []).filter((group) => group.places.length > 0)
  return (
    <section className="pg-bro-band pg-bro-navy" id="location">
      <div className="pg-bro-wrap">
        <p className="pg-bro-kick">LOCATION</p>
        <h2>{heading || (neighborhood ? `${neighborhood}, At Your Door` : 'Location')}</h2>
        <p className="pg-bro-lede">{intro ? `${fullAddress}. ${intro}` : fullAddress}</p>
        {map?.asset && mapDimensions && (
          <figure className="pg-bro-map">
            <ImageLightbox src={sanityImageUrl(map.asset.url, 2400)} alt={map.alt || `Map of ${neighborhood ?? address}`}>
              <Image
                src={map.asset.url}
                alt={map.alt || `Map of ${neighborhood ?? address}`}
                width={mapDimensions.width}
                height={mapDimensions.height}
                sizes="(max-width: 1240px) 100vw, 1240px"
              />
              <span className="pg-bro-plan-zoom">Enlarge</span>
            </ImageLightbox>
            {mapCredit && <figcaption>{mapCredit}</figcaption>}
          </figure>
        )}
        {groups.length > 0 && (
          <div className="pg-bro-legend">
            {groups.map((group) => (
              <div key={group._key}>
                <h3>{group.title}</h3>
                <ol>
                  {group.places.map((place) => (
                    <li key={place._key}>
                      <span className="pg-bro-legend-num" aria-hidden="true">
                        {place.number}
                      </span>
                      <span className="sr-only">Map number {place.number}: </span>
                      {place.name}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        )}
        <p className="pg-bro-maplink-row">
          <a className="pg-bro-maplink" href={googleMapsUrl(address, city)} target="_blank" rel="noopener noreferrer">
            Open in Google Maps
          </a>
        </p>
      </div>
    </section>
  )
}

/**
 * Developer: the name; the brochure's about copy and stats when imported, else for Halcyon the halcyonPage
 * intro; for Halcyon also the halcyonPage quote and a link to its page.
 */
export function DeveloperBand({
  developer,
  halcyon,
  about,
  stats,
}: {
  developer: string
  halcyon: PropertyExtras['halcyonPage'] | false
  about: string[]
  stats: LabeledValue[]
}) {
  const intro = about.length > 0 ? about : halcyon ? (halcyon.intro ?? []).filter(Boolean) : []
  const quote = halcyon && halcyon.quote?.text ? halcyon.quote : null
  return (
    <section className="pg-bro-band" id="developer">
      <div className={`pg-bro-wrap${quote ? ' pg-bro-dev' : ''}`}>
        <div>
          <p className="pg-bro-kick pg-bro-kick--gold">DEVELOPER</p>
          <h2>{developer}</h2>
          {intro.map((paragraph) => (
            <p key={paragraph} className="pg-bro-dev-copy">
              {paragraph}
            </p>
          ))}
          {stats.length > 0 && (
            <dl className="pg-bro-stats">
              {stats.map((stat) => (
                <div key={stat._key}>
                  <dt>{stat.value}</dt>
                  <dd>{stat.label}</dd>
                </div>
              ))}
            </dl>
          )}
          {halcyon !== false && (
            <Link href="/halcyon-development" className="pg-bro-textlink">
              See all Halcyon developments →
            </Link>
          )}
        </div>
        {quote && (
          <blockquote className="pg-bro-quote">
            “{quote.text}”{quote.attribution && <cite>{quote.attribution}</cite>}
          </blockquote>
        )}
      </div>
    </section>
  )
}

const STANDARD_DISCLAIMER =
  'All specifications, features, designs, prices and materials are subject to change without notice. Room ' +
  'dimensions are approximate and vary by residence. Depicted floor plans and building images may be ' +
  'artist’s impressions. Although information, including measurements, has been obtained from sources ' +
  'deemed reliable, accuracy is not guaranteed.'

function AgentCard({ agent }: { agent: PropertyAgent }) {
  const phone = phoneLink(agent.phone)
  return (
    <div className="pg-bro-agent">
      {agent.photo?.asset?.url && (
        <Image
          className="pg-bro-agent-photo"
          src={agent.photo.asset.url}
          alt={agent.photo.alt || agent.name}
          width={400}
          height={500}
          sizes="(max-width: 640px) 104px, 360px"
        />
      )}
      <h3>{agent.name}</h3>
      <div className="pg-bro-agent-org">PorterGoldberg Residential</div>
      <div>
        <a href={phone.href}>{phone.display}</a>
      </div>
      <div>
        <a href={`mailto:${agent.email}`}>{agent.email}</a>
      </div>
    </div>
  )
}

/** Contact: agents, brochure, inquire, legal note (the brochure's disclaimer when imported). */
export function ContactBand({
  agents,
  brochureHref,
  inquiryMessage,
  inquiryAddress,
  disclaimer,
}: {
  agents: PropertyAgent[]
  brochureHref: string | null
  inquiryMessage: string
  inquiryAddress: string
  disclaimer?: string | null
}) {
  return (
    <section className="pg-bro-band pg-bro-navy pg-bro-contact" id="contact">
      <div className="pg-bro-wrap">
        <h2>
          Exclusively Listed By
          <br />
          PorterGoldberg Residential
        </h2>
        {agents.length > 0 && (
          <div className="pg-bro-agents">
            {agents.map((agent) => (
              <AgentCard key={agent._id} agent={agent} />
            ))}
          </div>
        )}
        <div className="pg-bro-contact-actions">
          <InquireButton message={inquiryMessage} address={inquiryAddress} className="pg-bro-btn" />
          {brochureHref && (
            <a href={brochureHref} target="_blank" rel="noopener noreferrer" className="pg-bro-btn pg-bro-btn--ghost">
              View the Brochure
            </a>
          )}
        </div>
        <div className="pg-bro-logos">
          <Image
            src="/images/logo/pgr-logo-2026-horizontal-white.svg"
            alt="PorterGoldberg Residential"
            width={240}
            height={26}
          />
          <span>Jameson | Sotheby’s International Realty</span>
        </div>
        <p className="pg-bro-legal">
          {disclaimer || STANDARD_DISCLAIMER}
        </p>
      </div>
    </section>
  )
}
