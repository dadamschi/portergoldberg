'use client'

import type { PropertyUnit } from '@/types'
import { SELECT_UNIT_EVENT, unitAnchorId } from './unitAnchors'

/** Unit buttons in the residences band: jump to the floor plan viewer and select the unit. */
export function UnitPicker({ units }: { units: PropertyUnit[] }) {
  return (
    <div className="pg-prop-units">
      {units.map((unit) => {
        const detail = [unit.residenceType, unit.summary?.split(' · ').slice(0, 2).join(' · ')].filter(Boolean).join(' · ')
        return (
          <a
            key={unit._key}
            href={`#${unitAnchorId(unit.name)}`}
            onClick={() => window.dispatchEvent(new CustomEvent(SELECT_UNIT_EVENT, { detail: unit.name }))}
          >
            <b>{unit.name}</b>
            {detail && <span>{detail}</span>}
          </a>
        )
      })}
    </div>
  )
}
