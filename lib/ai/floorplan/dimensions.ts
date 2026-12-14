/**
 * Pure parsing of printed room dimensions: `14'2" x 11'8"`, `16′ × 20′`, `16'-0" X 20'-6"`, `16 x 20`.
 * Numbers are computed here, never by the model. A parse failure returns null and the caller forces
 * the room's confidence to 'low'.
 */

export type ParsedDimensions = {
  widthFeet: number
  lengthFeet: number
  approxSqft: number
  /** Typographic form for display, e.g. 14′2″ × 11′8″ or 16′ × 20′. */
  display: string
}

type FeetInches = { feet: number; inches: number }

const MAX_FEET = 200

/** Straight, curly and doubled primes all mean feet (') or inches ("). */
function normaliseMarks(text: string): string {
  return text
    .replace(/[′’‘`´]/g, "'")
    .replace(/[″“”]/g, '"')
    .replace(/''/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

function parseLength(part: string): FeetInches | null {
  const text = part.trim().toLowerCase()
  // 14'2", 14' 2", 14'-2", 14 ft 2 in, 14', 14, 14.5'
  const match = text.match(
    /^(\d{1,3}(?:\.\d+)?)\s*(?:'|ft\.?|feet)?\s*(?:-?\s*(\d{1,2}(?:\.\d+)?)\s*(?:"|in\.?|inches))?$/
  )
  if (!match) return null
  const feet = Number(match[1])
  const inches = match[2] === undefined ? 0 : Number(match[2])
  if (!Number.isFinite(feet) || !Number.isFinite(inches)) return null
  if (inches >= 12) return null
  if (feet <= 0 || feet > MAX_FEET) return null
  return { feet, inches }
}

function toFeet(value: FeetInches): number {
  return value.feet + value.inches / 12
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

function displayLength(value: FeetInches): string {
  return value.inches === 0 ? `${value.feet}′` : `${value.feet}′${value.inches}″`
}

export function parseDimensions(raw: string): ParsedDimensions | null {
  const text = normaliseMarks(raw)
  if (!text) return null
  const parts = text.split(/\s*[x×X*]\s*/)
  if (parts.length !== 2) return null
  const width = parseLength(parts[0])
  const length = parseLength(parts[1])
  if (!width || !length) return null
  const widthFeet = toFeet(width)
  const lengthFeet = toFeet(length)
  return {
    widthFeet: round2(widthFeet),
    lengthFeet: round2(lengthFeet),
    approxSqft: Math.round(widthFeet * lengthFeet),
    display: `${displayLength(width)} × ${displayLength(length)}`,
  }
}
