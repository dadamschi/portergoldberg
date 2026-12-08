'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import Image from 'next/image'
import type { PropertyUnit } from '@/types'
import { SELECT_UNIT_EVENT, unitAnchorId } from './unitAnchors'

type FloorPlanViewerProps = {
  units: PropertyUnit[]
  note?: string
}

export function FloorPlanViewer({ units, note }: FloorPlanViewerProps) {
  const [selected, setSelected] = useState(0)
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])

  const selectByName = useCallback(
    (name: string) => {
      const index = units.findIndex((u) => u.name === name)
      if (index >= 0) setSelected(index)
    },
    [units]
  )

  useEffect(() => {
    const fromHash = () => {
      const match = units.find((u) => `#${unitAnchorId(u.name)}` === window.location.hash)
      if (match) selectByName(match.name)
    }
    const onSelect = (event: Event) => {
      if (event instanceof CustomEvent && typeof event.detail === 'string') selectByName(event.detail)
    }
    fromHash()
    window.addEventListener('hashchange', fromHash)
    window.addEventListener(SELECT_UNIT_EVENT, onSelect)
    return () => {
      window.removeEventListener('hashchange', fromHash)
      window.removeEventListener(SELECT_UNIT_EVENT, onSelect)
    }
  }, [units, selectByName])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const next = (selected + (event.key === 'ArrowRight' ? 1 : -1) + units.length) % units.length
    setSelected(next)
    tabRefs.current[next]?.focus()
  }

  const unit = units[selected]
  const plan = unit.floorPlan
  const dimensions = plan?.asset.metadata?.dimensions

  return (
    <div className="pg-prop-plans">
      {units.map((u) => (
        <span key={u._key} id={unitAnchorId(u.name)} className="pg-prop-anchor" aria-hidden="true" />
      ))}
      <div className="pg-prop-plans-info">
        {units.length > 1 && (
          <div className="pg-prop-tabs" role="tablist" aria-label="Choose a unit" onKeyDown={onKeyDown}>
            {units.map((u, i) => (
              <button
                key={u._key}
                ref={(el) => {
                  tabRefs.current[i] = el
                }}
                type="button"
                role="tab"
                id={`pg-prop-tab-${u._key}`}
                aria-selected={i === selected}
                aria-controls="pg-prop-plan-panel"
                tabIndex={i === selected ? 0 : -1}
                onClick={() => setSelected(i)}
              >
                {u.name}
              </button>
            ))}
          </div>
        )}
        <div id="pg-prop-plan-panel" role="tabpanel" aria-labelledby={`pg-prop-tab-${unit._key}`}>
          <h3>Unit {unit.name}</h3>
          {(unit.residenceType || unit.summary) && (
            <div className="pg-prop-plans-sub">{[unit.residenceType, unit.summary].filter(Boolean).join(' · ')}</div>
          )}
          {unit.dimensions && unit.dimensions.length > 0 && (
            <table className="pg-prop-dims">
              <tbody>
                {unit.dimensions.map((d) => (
                  <tr key={d._key}>
                    <td>{d.room}</td>
                    <td>{d.size}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {plan && (
        <div>
          <figure className="pg-prop-plan">
            {!dimensions ? null : (
              <Image
                key={plan.asset._id}
                src={plan.asset.url}
                alt={plan.alt || `Floor plan of unit ${unit.name}`}
                width={dimensions.width}
                height={dimensions.height}
                sizes="(max-width: 860px) 100vw, 740px"
              />
            )}
          </figure>
          {note && <p className="pg-prop-note">{note}</p>}
        </div>
      )}
    </div>
  )
}
