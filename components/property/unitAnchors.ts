/** Shared by server and client components: anchor ids and the event used to pick a floor plan unit. */
export const SELECT_UNIT_EVENT = 'pg-property-select-unit'

export function unitAnchorId(unitName: string): string {
  const safe = unitName.replace(/[^A-Za-z0-9-]/g, '')
  if (!safe) {
    throw new Error(`Unit name "${unitName}" cannot be used as an anchor`)
  }
  return `plan-${safe}`
}
