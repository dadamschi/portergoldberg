import { STATUS_LABEL, formatMoney, formatPrice } from '@/lib/inventory'
import type { ListingStatusType } from '@/types'

type ListingFactsProps = {
  statusType: ListingStatusType
  status?: string | null
  price?: string | null
  beds?: string | null
  baths?: string | null
  sqft?: string | null
  floor?: string | null
  exposure?: string | null
  outdoorSpace?: string | null
  parking?: string | null
  hoaMonthly?: number | null
  annualTaxes?: number | null
  mlsNumber?: string | null
}

/** Key facts for a unit or standalone listing. Only facts that are set are shown. */
export function ListingFacts(props: ListingFactsProps) {
  const facts: [string, string][] = []
  const add = (label: string, value: string | null | undefined) => {
    if (value) facts.push([label, value])
  }

  add('Price', formatPrice(props.price))
  add('Status', props.status || STATUS_LABEL[props.statusType])
  add('Bedrooms', props.beds)
  add('Bathrooms', props.baths)
  add('Interior', props.sqft)
  add('Floor', props.floor)
  add('Exposure', props.exposure)
  add('Outdoor Space', props.outdoorSpace)
  add('Parking', props.parking)
  if (typeof props.hoaMonthly === 'number') add('HOA', `${formatMoney(props.hoaMonthly)} / month`)
  if (typeof props.annualTaxes === 'number') add('Property Taxes', `${formatMoney(props.annualTaxes)} / year`)
  add('MLS #', props.mlsNumber)

  return (
    <dl className="pg-facts">
      {facts.map(([label, value]) => (
        <div key={label} className="pg-facts-row">
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
