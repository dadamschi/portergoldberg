'use client'

import Link from 'next/link'
import type { ListingStatusType } from '@/types'
import { SELECT_UNIT_EVENT } from './plan-data'

export type UnitButtonData = {
  id: string
  label: string
  /** e.g. "Duplex · 3 bed · 3.5 bath" */
  summary: string
  statusType: ListingStatusType
  statusLabel: string
  /** The unit's page, or null when it has none yet. */
  href: string | null
  /** The development page's floor plan viewer can open this unit. */
  hasPlan: boolean
  current?: boolean
}

type UnitButtonsProps = {
  units: UnitButtonData[]
  /** `plans`: open the unit in the floor plan viewer (development page). `links`: go to the unit page. */
  mode: 'plans' | 'links'
}

function Content({ unit }: { unit: UnitButtonData }) {
  return (
    <>
      <b>{unit.label}</b>
      <span>
        {unit.summary}
        <em className={`pg-bro-status pg-bro-status--${unit.statusType}`}>
          {unit.current ? 'Viewing' : unit.statusLabel}
        </em>
      </span>
    </>
  )
}

/** The grid of residences. Selecting one opens its floor plan, or its page on unit pages. */
export function UnitButtons({ units, mode }: UnitButtonsProps) {
  return (
    <ul className="pg-bro-units">
      {units.map((unit) => {
        const className = `pg-bro-unit${unit.current ? ' pg-bro-unit--current' : ''}`
        if (mode === 'plans' && unit.hasPlan) {
          return (
            <li key={unit.id}>
              <button
                type="button"
                className={className}
                onClick={() => {
                  window.dispatchEvent(new CustomEvent(SELECT_UNIT_EVENT, { detail: unit.id }))
                  document.getElementById('plans')?.scrollIntoView()
                }}
              >
                <Content unit={unit} />
              </button>
            </li>
          )
        }
        if (unit.href && !unit.current) {
          return (
            <li key={unit.id}>
              <Link href={unit.href} className={className}>
                <Content unit={unit} />
              </Link>
            </li>
          )
        }
        return (
          <li key={unit.id}>
            <div className={className} aria-current={unit.current ? 'page' : undefined}>
              <Content unit={unit} />
            </div>
          </li>
        )
      })}
    </ul>
  )
}
