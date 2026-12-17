/**
 * Copy corrections from the property's import settings, applied to every string the import writes.
 * A match followed by one of `skipWhenFollowedBy` (after any spaces) is left alone, so a rename such as
 * "Halcyon Development" → "Halcyon Development Group" (skip when followed by "Group" or "and Design Group")
 * never doubles up and never touches "Halcyon Development and Design Group".
 */
import type { Correction } from './settings'

export type CorrectionCount = { from: string; to: string; replaced: number; skipped: number }

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function applyCorrection(text: string, correction: Correction, count: CorrectionCount): string {
  const pattern = new RegExp(escapeRegExp(correction.from), 'g')
  return text.replace(pattern, (match, offset: number, whole: string) => {
    const rest = whole.slice(offset + match.length).trimStart()
    if (correction.skipWhenFollowedBy.some((suffix) => rest.startsWith(suffix.trim()))) {
      count.skipped++
      return match
    }
    count.replaced++
    return correction.to
  })
}

/** Deep-copies `value`, applying every correction to every string. Keys listed in `skipKeys` are copied as is. */
export function applyCorrections<T>(value: T, corrections: Correction[], skipKeys: ReadonlySet<string>): { value: T; counts: CorrectionCount[] } {
  const counts: CorrectionCount[] = corrections.map((c) => ({ from: c.from, to: c.to, replaced: 0, skipped: 0 }))
  const walk = (node: unknown, key: string | null): unknown => {
    if (key !== null && skipKeys.has(key)) return node
    if (typeof node === 'string') {
      return corrections.reduce((text, correction, index) => applyCorrection(text, correction, counts[index]), node)
    }
    if (Array.isArray(node)) return node.map((item) => walk(item, null))
    if (node !== null && typeof node === 'object') {
      return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walk(v, k)]))
    }
    return node
  }
  // walk preserves the shape of T: it only replaces strings with strings.
  return { value: walk(value, null) as T, counts }
}
