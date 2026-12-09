/** Client-safe helpers for a unit's structured details (UnitPicker, FloorPlanViewer, JSON-LD). */
import type { PropertyUnit, SanityImage } from '@/types'
import { PROPERTY_UNIT_STATUS_LABEL } from '@/lib/property-sections'
import { textToMoney } from '@/lib/utils/text'

/** "1495000" -> "$1,495,000"; ranges and words ("Inquire for pricing") are shown as typed. */
export function unitPrice(unit: PropertyUnit): string | null {
  const price = unit.price?.trim()
  if (!price) return null
  if (price.includes('–') || price.includes(' - ') || !/\d/.test(price) || /[a-z]/i.test(price)) return price
  return textToMoney(price) ?? price
}

/** Short facts for a unit, e.g. ["$1,495,000", "3 bed", "3.5 bath", "2,450 sq ft"]. Empty when none are set. */
export function unitFacts(unit: PropertyUnit): string[] {
  const facts: string[] = []
  const price = unitPrice(unit)
  if (price) facts.push(price)
  if (unit.beds) facts.push(`${unit.beds} bed`)
  if (unit.baths) facts.push(`${unit.baths} bath`)
  if (unit.interiorSqft) facts.push(`${unit.interiorSqft} sq ft`)
  if (unit.outdoorSqft) facts.push(`${unit.outdoorSqft} sq ft outdoor`)
  return facts
}

export function unitStatusLabel(unit: PropertyUnit): string | null {
  return unit.status ? PROPERTY_UNIT_STATUS_LABEL[unit.status] : null
}

export type UnitPlanView = { key: string; image: SanityImage; label: string }

/** The main floor plan followed by the extra plans, in order. */
export function unitPlans(unit: PropertyUnit): UnitPlanView[] {
  const plans: UnitPlanView[] = []
  if (unit.floorPlan?.asset) plans.push({ key: 'main', image: unit.floorPlan, label: unit.level || 'Floor plan' })
  for (const plan of unit.floorPlans ?? []) {
    plans.push({ key: plan._key, image: plan, label: plan.label || `Plan ${plans.length + 1}` })
  }
  return plans
}
