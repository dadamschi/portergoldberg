import { STATUS_LABEL, formatPrice, pluralize } from '@/lib/inventory'
import type { ListingStatusType } from '@/types'
import { InquireButton } from './InquireButton'

type ListingHeaderProps = {
  eyebrow?: string
  title: string
  addressLine?: string | null
  statusType: ListingStatusType
  status?: string | null
  price?: string | null
  beds?: string | null
  baths?: string | null
  sqft?: string | null
  inquiryMessage: string
  inquiryAddress: string
  brochureHref?: string | null
}

const INQUIRY_LABEL: Record<ListingStatusType, string> = {
  active: 'Schedule a Showing',
  underContract: 'Schedule a Showing',
  coming: 'Request Details',
  sold: 'Inquire',
}

/** Title block for a unit or standalone listing: name, status, price and the headline facts. */
export function ListingHeader(props: ListingHeaderProps) {
  const price = formatPrice(props.price)
  const headline = [
    props.beds ? pluralize(props.beds, 'Bed') : null,
    props.baths ? pluralize(props.baths, 'Bath') : null,
    props.sqft,
  ].filter((value): value is string => Boolean(value))

  return (
    <header className="pg-listing-head">
      <div className="pg-listing-head-main">
        {props.eyebrow && <p className="pg-property-eyebrow pg-property-eyebrow--dark">{props.eyebrow}</p>}
        <h1 className="pg-listing-head-title">{props.title}</h1>
        {props.addressLine && <p className="pg-listing-head-address">{props.addressLine}</p>}
        <span className={`pg-status-pill pg-status-pill--${props.statusType}`}>
          {props.status || STATUS_LABEL[props.statusType]}
        </span>
      </div>
      <div className="pg-listing-head-side">
        <p className="pg-listing-head-price">{price ?? 'Price upon request'}</p>
        {headline.length > 0 && (
          <ul className="pg-listing-head-facts">
            {headline.map((fact) => (
              <li key={fact}>{fact}</li>
            ))}
          </ul>
        )}
        <div className="pg-listing-head-actions">
          <InquireButton message={props.inquiryMessage} address={props.inquiryAddress} label={INQUIRY_LABEL[props.statusType]} />
          {props.brochureHref && (
            <a
              href={props.brochureHref}
              target="_blank"
              rel="noopener noreferrer"
              className="pg-property-btn pg-property-btn--outline"
            >
              Brochure
            </a>
          )}
        </div>
      </div>
    </header>
  )
}
