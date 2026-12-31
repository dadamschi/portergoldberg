'use client'

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'

/**
 * Which unit rows hold typed changes that are not saved yet. The units table reports them and the review
 * panel reads them, so Approve & Publish can't go ahead while a typed price would be left behind.
 */
type UnitEdits = {
  /** Unit numbers with unsaved input, in the order they were touched. */
  unsaved: string[]
  setUnsaved: (unitNumber: string, unsaved: boolean) => void
}

const UnitEditsContext = createContext<UnitEdits | null>(null)

export function UnitEditsProvider({ children }: { children: ReactNode }) {
  const [unsaved, setList] = useState<string[]>([])
  const setUnsaved = useCallback((unitNumber: string, isUnsaved: boolean) => {
    setList((list) => {
      if (list.includes(unitNumber) === isUnsaved) return list
      return isUnsaved ? [...list, unitNumber] : list.filter((item) => item !== unitNumber)
    })
  }, [])
  const value = useMemo(() => ({ unsaved, setUnsaved }), [unsaved, setUnsaved])
  return <UnitEditsContext.Provider value={value}>{children}</UnitEditsContext.Provider>
}

export function useUnitEdits(): UnitEdits {
  const value = useContext(UnitEditsContext)
  if (!value) throw new Error('useUnitEdits needs a UnitEditsProvider above it')
  return value
}
