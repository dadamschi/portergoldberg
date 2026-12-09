'use client'

import type { PropertyUnit } from '@/types'
import { SELECT_UNIT_EVENT, unitAnchorId } from './unitAnchors'
import { unitFacts, unitStatusLabel } from './unitDetails'

/** Unit buttons in the residences band: jump to the floor plan viewer and select the unit. */
export function UnitPicker({ units }: { units: PropertyUnit[] }) {
  return (
    <div className="pg-prop-units">
      {units.map((unit) => {
        const detail = [unit.residenceType, unit.summary?.split(' · ').slice(0, 2).join(' · ')].filter(Boolean).join(' · ')
        const facts = unitFacts(unit)
        const status = unitStatusLabel(unit)
        return (
          <a
            key={unit._key}
            href={`#${unitAnchorId(unit.name)}`}
            className={
              [status || facts.length > 0 ? 'pg-prop-unit--detailed' : '', unit.status === 'sold' ? 'pg-prop-unit--sold' : '']
                .filter(Boolean)
                .join(' ') || undefined
            }
            onClick={() => window.dispatchEvent(new CustomEvent(SELECT_UNIT_EVENT, { detail: unit.name }))}
          >
            <b>{unit.name}</b>
            {detail && <span>{detail}</span>}
            {(status || facts.length > 0) && (
              <span className="pg-prop-unit-facts">
                {status && <em className={`pg-prop-unit-badge pg-prop-unit-badge--${unit.status}`}>{status}</em>}
                {facts.length > 0 && <span>{facts.join(' · ')}</span>}
              </span>
            )}
          </a>
        )
      })}
    </div>
  )
}
