/**
 * Zod contracts for model output. Model-facing shapes stay small and flat: every key is required and
 * the model answers '' for unknown strings, so a missing key is always invalid output (it throws).
 * Numbers are computed in code, never asked of the model.
 */

import { z } from 'zod'
import type { RoomConfidence, RoomLevel } from '../../types'

/** Stored exactly as these strings (studio/schemas/room.js ROOM_LEVELS). Order = display order. */
export const ROOM_LEVELS = ['Lower Level', 'Main Level', '2nd Floor', '3rd Floor', 'Roof Deck'] as const satisfies readonly RoomLevel[]
export const ROOM_CONFIDENCES = ['high', 'medium', 'low'] as const satisfies readonly RoomConfidence[]

// Compile-time check that the tuples above cover the Sanity unions exactly.
type Exactly<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
const levelsMatch: Exactly<(typeof ROOM_LEVELS)[number], RoomLevel> = true
const confidencesMatch: Exactly<(typeof ROOM_CONFIDENCES)[number], RoomConfidence> = true
void levelsMatch
void confidencesMatch

// ---------------------------------------------------------------------------------------------
// Floor plans
// ---------------------------------------------------------------------------------------------

export const ModelRoom = z.strictObject({
  name: z.string().describe('Room or space name exactly as printed, e.g. "Primary Bedroom", "Terrace".'),
  drawing: z.string().describe('Name of the drawing this room is in (one of drawings[].name).'),
  level: z.enum(ROOM_LEVELS).describe('Level the room is on. Roof decks are "Roof Deck".'),
  dimensionsRaw: z.string().describe('Dimensions exactly as printed, e.g. 14\'2" x 11\'8". "" when none printed.'),
  features: z.string().describe('Short printed note such as "fireplace" or "vaulted ceiling". "" when none.'),
  confidence: z.enum(ROOM_CONFIDENCES).describe('high: clearly legible; medium: partly legible; low: guessed.'),
})
export type ModelRoom = z.infer<typeof ModelRoom>

export const FloorplanDrawing = z.strictObject({
  name: z.string().describe('Printed title of the drawing, or a short description when untitled.'),
  kind: z.enum(['interior', 'outdoor']).describe('outdoor: only a roof deck, terrace, yard or garage roof.'),
})
export type FloorplanDrawing = z.infer<typeof FloorplanDrawing>

export const FloorplanReading = z.strictObject({
  canReadPlan: z.boolean().describe('false when the file is not a floor plan or is illegible.'),
  drawings: z.array(FloorplanDrawing),
  rooms: z.array(ModelRoom),
  printedInteriorSqft: z.string().describe('Total interior square feet printed on the plan, digits only. "" when not printed.'),
  bedroomsShown: z.string().describe('Bedroom count printed as a summary (e.g. "3 BR"), digits only. "" when not printed.'),
  bathroomsShown: z.string().describe('Bathroom count printed as a summary, e.g. "2.5". "" when not printed.'),
  notes: z.string().describe('Anything uncertain about the reading. "" when none.'),
})
export type FloorplanReading = z.infer<typeof FloorplanReading>

export const FloorplanCorrections = z.strictObject({
  corrections: z.array(
    z.strictObject({
      room: z.string().describe('Room name exactly as listed in <current_rooms>.'),
      dimensionsRaw: z.string().describe('Corrected dimensions as the agent wrote them, e.g. 17\' x 15\'.'),
    })
  ),
})
export type FloorplanCorrections = z.infer<typeof FloorplanCorrections>

// ---------------------------------------------------------------------------------------------
// Copy. Homes in Sanity: development.headline / architectureNarrative / finishPackages / seo, listing.description /
// seo, photos[].alt / caption. SEO lengths mirror the Studio warnings (title 60, description 160). Word limits for
// the headline and captions are enforced in code (copy/prompts.ts), since structured output cannot count words.
// ---------------------------------------------------------------------------------------------

const SeoTitle = z.string().describe('SEO title, at most 60 characters.')
const SeoDescription = z.string().describe('SEO meta description, at most 160 characters.')

export const DevelopmentCopy = z.strictObject({
  headline: z
    .string()
    .describe('Marketing headline for the building page: 6 to 12 words, title case, no ending punctuation.'),
  architectureNarrative: z
    .string()
    .describe('Two or three paragraphs about the building, separated by a blank line.'),
  finishPackages: z.array(
    z.strictObject({
      title: z.string().describe('Room or area, e.g. "Kitchen", "Primary Bath", "Throughout".'),
      items: z.array(z.string()).describe('Finish items taken from the finish data, one per entry.'),
    })
  ),
  seoTitle: SeoTitle,
  seoDescription: SeoDescription,
})
export type DevelopmentCopy = z.infer<typeof DevelopmentCopy>

export const UnitCopy = z.strictObject({
  description: z.string().describe('One or two short paragraphs about this unit only, separated by a blank line.'),
  seoTitle: SeoTitle,
  seoDescription: SeoDescription,
})
export type UnitCopy = z.infer<typeof UnitCopy>

export const ListingCopy = z.strictObject({
  description: z.string().describe('Three paragraphs about the property, separated by a blank line.'),
  seoTitle: SeoTitle,
  seoDescription: SeoDescription,
})
export type ListingCopy = z.infer<typeof ListingCopy>

export const AltTextBatch = z.strictObject({
  photos: z.array(
    z.strictObject({
      photoNumber: z.number().int().describe('1-based number of the photo, in the order given.'),
      alt: z.string().describe('Alt text, at most 125 characters, describing what the photo shows.'),
      caption: z.string().describe('Visible caption: 1 to 6 words naming the room or view, e.g. "Primary bath and shower".'),
    })
  ),
})
export type AltTextBatch = z.infer<typeof AltTextBatch>
