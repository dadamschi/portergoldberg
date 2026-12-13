import Link from 'next/link'
import { STATUS_LABEL, formatPrice, unitPath } from '@/lib/inventory'
import type { UnitSummary } from '@/types'

type UnitAvailabilityTableProps = {
  units: UnitSummary[]
  developmentSlug: string
  /** Highlights the unit whose page this is. */
  currentUnitId?: string
}

/** Every unit of a development with its status. Availability counts come from `summarizeUnits`. */
export function UnitAvailabilityTable({ units, developmentSlug, currentUnitId }: UnitAvailabilityTableProps) {
  if (units.length === 0) {
    return <p className="pg-units-empty">Residences will be listed here soon.</p>
  }
  const showFloor = units.some((unit) => unit.floor)

  return (
    <table className="pg-units-table">
      <caption className="sr-only">Residences and availability</caption>
      <thead>
        <tr>
          <th scope="col">Residence</th>
          <th scope="col">Beds</th>
          <th scope="col">Baths</th>
          <th scope="col">Interior</th>
          {showFloor && <th scope="col">Floor</th>}
          <th scope="col">Price</th>
          <th scope="col">Status</th>
        </tr>
      </thead>
      <tbody>
        {units.map((unit) => {
          const isCurrent = unit._id === currentUnitId
          const name = `Unit ${unit.unitNumber}`
          return (
            <tr
              key={unit._id}
              className={`pg-units-row pg-units-row--${unit.statusType}${isCurrent ? ' pg-units-row--current' : ''}`}
            >
              <th scope="row" data-label="Residence">
                {unit.slug && !isCurrent ? (
                  <Link href={unitPath(developmentSlug, unit.slug)} className="pg-units-link">
                    {name}
                  </Link>
                ) : (
                  <span>{name}</span>
                )}
                {isCurrent && <span className="pg-units-current">Viewing</span>}
              </th>
              <td data-label="Beds">{unit.beds || '—'}</td>
              <td data-label="Baths">{unit.baths || '—'}</td>
              <td data-label="Interior">{unit.sqft || '—'}</td>
              {showFloor && <td data-label="Floor">{unit.floor || '—'}</td>}
              <td data-label="Price" className="pg-units-price">
                {formatPrice(unit.price) ?? 'Inquire'}
              </td>
              <td data-label="Status">
                <span className={`pg-status-pill pg-status-pill--${unit.statusType}`}>
                  {STATUS_LABEL[unit.statusType]}
                </span>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
