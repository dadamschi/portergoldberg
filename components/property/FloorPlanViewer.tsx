'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import Image from 'next/image'
import type { PropertyUnit } from '@/types'
import { ImageLightbox } from '@/components/ImageLightbox'
import { SELECT_UNIT_EVENT, unitAnchorId } from './unitAnchors'
import { unitFacts, unitPlans, unitStatusLabel } from './unitDetails'

type FloorPlanViewerProps = {
  units: PropertyUnit[]
  note?: string
}

export function FloorPlanViewer({ units, note }: FloorPlanViewerProps) {
  const [selected, setSelected] = useState(0)
  const [planIndex, setPlanIndex] = useState(0)
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])

  const selectUnit = useCallback((index: number) => {
    setSelected(index)
    setPlanIndex(0)
  }, [])

  const selectByName = useCallback(
    (name: string) => {
      const index = units.findIndex((u) => u.name === name)
      if (index >= 0) selectUnit(index)
    },
    [units, selectUnit]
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
    selectUnit(next)
    tabRefs.current[next]?.focus()
  }

  const unit = units[selected]
  if (!unit) {
    throw new Error(`Floor plan viewer has no unit at index ${selected}`)
  }
  const plans = unitPlans(unit)
  const plan = plans[Math.min(planIndex, plans.length - 1)]
  const dimensions = plan?.image.asset.metadata?.dimensions
  const facts = unitFacts(unit)
  const status = unitStatusLabel(unit)
  const photos = unit.photos ?? []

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
                onClick={() => selectUnit(i)}
              >
                {u.name}
              </button>
            ))}
          </div>
        )}
        <div id="pg-prop-plan-panel" role="tabpanel" aria-labelledby={`pg-prop-tab-${unit._key}`}>
          <h3>
            Unit {unit.name}
            {status && <em className={`pg-prop-unit-badge pg-prop-unit-badge--${unit.status}`}>{status}</em>}
          </h3>
          {(unit.residenceType || unit.summary) && (
            <div className="pg-prop-plans-sub">{[unit.residenceType, unit.summary].filter(Boolean).join(' · ')}</div>
          )}
          {(facts.length > 0 || unit.level) && (
            <p className="pg-prop-plans-facts">{[...facts, unit.level].filter(Boolean).join(' · ')}</p>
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
      {(plan || photos.length > 0) && (
        <div>
          {plans.length > 1 && (
            <div className="pg-prop-plan-switch" role="group" aria-label={`Unit ${unit.name} floor plans`}>
              {plans.map((p, i) => (
                <button
                  key={p.key}
                  type="button"
                  aria-pressed={p.key === plan?.key}
                  onClick={() => setPlanIndex(i)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
          {plan && (
            <figure className="pg-prop-plan">
              {!dimensions ? null : (
                <Image
                  key={plan.image.asset._id}
                  src={plan.image.asset.url}
                  alt={plan.image.alt || `${plan.label} of unit ${unit.name}`}
                  width={dimensions.width}
                  height={dimensions.height}
                  sizes="(max-width: 860px) 100vw, 740px"
                />
              )}
            </figure>
          )}
          {plan && note && <p className="pg-prop-note">{note}</p>}
          {photos.length > 0 && (
            <ul className="pg-prop-unit-photos" aria-label={`Unit ${unit.name} photos`}>
              {photos.map((photo) => {
                const alt = photo.alt || photo.caption || `Unit ${unit.name}`
                return (
                  <li key={photo._key}>
                    <ImageLightbox src={`${photo.asset.url}?w=2000&fit=max&auto=format`} alt={alt}>
                      <Image src={photo.asset.url} alt={alt} width={320} height={240} sizes="(max-width: 760px) 45vw, 240px" />
                    </ImageLightbox>
                    {photo.caption && <span>{photo.caption}</span>}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
