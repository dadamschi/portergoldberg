/**
 * Deterministic clean-up of the AI answer, before verification:
 * - Restores hyphens the model dropped at line breaks: when the model writes "threebedroom" and the PDF's
 *   text layer prints "three-" at the end of a line followed by "bedroom", it becomes "three-bedroom".
 * - Puts the gallery in document order (renderings PDF page order), whatever order the model listed it in.
 */
import type { BrochureExtraction } from './extraction'
import type { PdfDocument } from './pdf'

/** "threebedroom" → "three-bedroom" for every word the PDFs hyphenate across a line break. */
export function lineBreakJoins(docs: PdfDocument[]): Map<string, string> {
  const joins = new Map<string, string>()
  for (const page of docs.flatMap((doc) => doc.pages)) {
    for (const match of page.rawText.matchAll(/([A-Za-z]+)-[ \t]*\r?\n[ \t]*([A-Za-z]+)/g)) {
      const [, head, tail] = match
      joins.set(`${head}${tail}`.toLowerCase(), `${head}-${tail}`.toLowerCase())
    }
  }
  return joins
}

function restoreHyphens(text: string, joins: Map<string, string>): string {
  return text.replace(/[A-Za-z]{4,}/g, (word) => {
    const hyphenated = joins.get(word.toLowerCase())
    if (!hyphenated) return word
    // Keep the model's capitalization: copy it letter by letter around the restored hyphen.
    let index = 0
    return [...hyphenated].map((char) => (char === '-' ? '-' : word[index++])).join('')
  })
}

function imageOrder(id: string, docs: PdfDocument[]): number {
  const match = /^([a-z])(\d+)-(\d+)$/.exec(id)
  if (!match) throw new Error(`Unexpected image id "${id}"`)
  const docIndex = docs.findIndex((doc) => doc.images.some((image) => image.id === id))
  return docIndex * 1_000_000 + Number(match[2]) * 1000 + Number(match[3])
}

const ID_FIELDS = new Set(['heroImageId', 'floorPlanImageId', 'mapImageId', 'imageId', 'email', 'phone', 'unitNumbers', 'unitNumber'])

export function normalizeExtraction(data: BrochureExtraction, docs: PdfDocument[]): { data: BrochureExtraction; hyphensRestored: number } {
  const joins = lineBreakJoins(docs)
  let hyphensRestored = 0
  const walk = (node: unknown, key: string | null): unknown => {
    if (key !== null && ID_FIELDS.has(key)) return node
    if (typeof node === 'string') {
      const fixed = restoreHyphens(node, joins)
      if (fixed !== node) hyphensRestored++
      return fixed
    }
    if (Array.isArray(node)) return node.map((item) => walk(item, null))
    if (node !== null && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walk(v, k)]))
    return node
  }
  // walk only replaces strings with strings, so the shape is unchanged.
  const fixed = walk(data, null) as BrochureExtraction
  const gallery = [...fixed.gallery].sort((a, b) => imageOrder(a.imageId, docs) - imageOrder(b.imageId, docs))
  return { data: { ...fixed, gallery }, hyphensRestored }
}
