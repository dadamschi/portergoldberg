import Image from 'next/image'
import Link from 'next/link'
import { googleMapsUrl, phoneLink } from '@/lib/inventory'
import type { PropertyAgent, PropertyExtras } from '@/types'
import { InquireButton } from '../InquireButton'

/** Location: address and a Google Maps link. There is no map or points-of-interest data yet. */
export function LocationBand({
  address,
  neighborhood,
  city,
}: {
  address: string
  neighborhood?: string | null
  city?: string | null
}) {
  const fullAddress = [address, city, 'IL'].filter(Boolean).join(', ')
  return (
    <section className="pg-bro-band pg-bro-navy" id="location">
      <div className="pg-bro-wrap">
        <p className="pg-bro-kick">LOCATION</p>
        <h2>{neighborhood ? `${neighborhood}, At Your Door` : 'Location'}</h2>
        <p className="pg-bro-lede">{fullAddress}</p>
        <p className="pg-bro-maplink-row">
          <a className="pg-bro-maplink" href={googleMapsUrl(address, city)} target="_blank" rel="noopener noreferrer">
            Open in Google Maps
          </a>
        </p>
      </div>
    </section>
  )
}

/** Developer: the name; for Halcyon also the halcyonPage intro and quote, and a link to its page. */
export function DeveloperBand({
  developer,
  halcyon,
}: {
  developer: string
  halcyon: PropertyExtras['halcyonPage'] | false
}) {
  const intro = halcyon ? (halcyon.intro ?? []).filter(Boolean) : []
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

/** Contact: agents, brochure, inquire, legal note. */
export function ContactBand({
  agents,
  brochureHref,
  inquiryMessage,
  inquiryAddress,
}: {
  agents: PropertyAgent[]
  brochureHref: string | null
  inquiryMessage: string
  inquiryAddress: string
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
          All specifications, features, designs, prices and materials are subject to change without notice. Room
          dimensions are approximate and vary by residence. Depicted floor plans and building images may be
          artist’s impressions. Although information, including measurements, has been obtained from sources
          deemed reliable, accuracy is not guaranteed.
        </p>
      </div>
    </section>
  )
}
