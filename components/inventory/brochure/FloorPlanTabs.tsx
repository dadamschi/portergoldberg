'use client'

import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { PlanPanel } from './PlanPanel'
import { SELECT_UNIT_EVENT, type PlanUnit } from './plan-data'

/**
 * Development floor plans: one tab per unit; the residence buttons above select a unit through
 * SELECT_UNIT_EVENT. Arrow keys move between tabs.
 */
export function FloorPlanTabs({ units }: { units: PlanUnit[] }) {
  const [selected, setSelected] = useState(0)
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    const onSelect = (event: Event) => {
      if (!(event instanceof CustomEvent) || typeof event.detail !== 'string') return
      const index = units.findIndex((unit) => unit.id === event.detail)
      if (index >= 0) setSelected(index)
    }
    window.addEventListener(SELECT_UNIT_EVENT, onSelect)
    return () => window.removeEventListener(SELECT_UNIT_EVENT, onSelect)
  }, [units])

  const unit = units[selected]
  if (!unit) throw new Error(`Floor plan viewer has no unit at index ${selected} (${units.length} units)`)

  if (units.length === 1) return <PlanPanel unit={unit} />

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const next = (selected + (event.key === 'ArrowRight' ? 1 : -1) + units.length) % units.length
    setSelected(next)
    tabRefs.current[next]?.focus()
  }

  const tabs = (
    <div className="pg-bro-tabs" role="tablist" aria-label="Choose a unit" onKeyDown={onKeyDown}>
      {units.map((tab, index) => (
        <button
          key={tab.id}
          ref={(element) => {
            tabRefs.current[index] = element
          }}
          id={`pg-bro-tab-${index}`}
          type="button"
          role="tab"
          aria-selected={index === selected}
          aria-controls="pg-bro-plan-panel"
          tabIndex={index === selected ? 0 : -1}
          onClick={() => setSelected(index)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )

  return <PlanPanel unit={unit} tabs={tabs} tabId={`pg-bro-tab-${selected}`} />
}
