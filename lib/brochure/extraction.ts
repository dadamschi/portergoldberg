/**
 * The AI step: reads the brochure (and the renderings PDF) and fills fixed fields with text copied from
 * the PDF. It extracts and normalizes only; it never writes or rewrites copy. `verify.ts` then checks every
 * string against the PDF text and fails the import on anything the PDF does not contain.
 */
import type { UserContent } from 'ai'
import sharp from 'sharp'
import { z } from 'zod'
import { generateStructured, type UsageLedger } from '@/lib/ai/gateway'
import { isContentImage, type PdfDocument } from './pdf'

/** Same model as the pipeline (lib/ai/gateway.ts): Gemini reads images and long text well. */
export const EXTRACTION_MODEL = 'google/gemini-2.5-flash'

const text = z.string().min(1)
const optionalText = text.nullable()
const labeled = z.object({ value: text, label: text })

export const RESIDENCE_TYPE_VALUES = ['Duplex', 'Simplex', 'Penthouse'] as const

export const extractionSchema = z.object({
  building: z.object({
    address: text.describe('Street address as the body copy (a sentence) prints it, e.g. "1658 N. Burling". Never the all-caps page footer or cover title'),
    neighborhood: text,
    city: text.describe('City only, without the state or zip, e.g. "Chicago"'),
    developer: text.describe('Developer company name as printed, e.g. "Halcyon Development"'),
    projectType: z.enum(['newConstruction', 'gutRehab']).nullable().describe('Only when the brochure says so'),
    totalResidences: z.number().int().positive().describe('Number of residences the brochure states'),
    deliveryLabel: optionalText.describe('Delivery as printed in title case, e.g. "Spring 2027"; null if not printed'),
  }),
  headline: optionalText.describe('Main heading of the collection/overview page, verbatim'),
  narrative: z.array(text).describe('Overview body paragraphs, verbatim, in order'),
  heroFacts: z.array(labeled).describe('Cover/overview stat row: big value + label, verbatim'),
  atAGlance: z.array(z.object({ label: text, value: text })).describe('"At a glance" box rows, verbatim'),
  pricingNote: optionalText.describe('Sentence(s) about pricing/availability, verbatim, e.g. "... on request."'),
  residenceTypes: z
    .array(
      z.object({
        type: z.enum(RESIDENCE_TYPE_VALUES),
        printedName: text.describe('Type name as the residences table prints it, e.g. "Duplex Downs"'),
        unitNumbers: z.array(text).describe('Every unit of this type, one per item, e.g. ["1N","1S"]'),
        beds: text.describe('Bedrooms as printed, e.g. "3"'),
        baths: text.describe('Bathrooms as printed, e.g. "3.5"'),
        outdoorSpace: optionalText.describe('Outdoor space column, verbatim'),
        summary: optionalText.describe(
          'The whole subline under the type heading on its floor plan page, verbatim, including its "Units ..." part'
        ),
        note: optionalText.describe('Footnote of its floor plan page about included spaces, verbatim, without the generic disclaimers'),
      })
    )
    .describe('One item per residence type in the residences table'),
  units: z
    .array(
      z.object({
        unitNumber: text,
        rooms: z
          .array(z.object({ name: text, dimensions: text.describe('As printed in the room table, e.g. "16′ × 20′" or "Full roof"') }))
          .describe("Rows of this unit's room table in the page text, in order. Never rooms seen only on a floor plan image"),
        floorPlanImageId: optionalText.describe('Id of the embedded image that is this unit\'s floor plan'),
      })
    )
    .describe('Every unit individually, even when one table covers several units'),
  featureGroups: z
    .array(z.object({ title: text, items: z.array(text) }))
    .describe('Features & finishes groups with their bullet items, verbatim, in page order'),
  featuresNote: optionalText.describe('Fine print under the features, verbatim'),
  interiorHighlights: z.array(z.object({ title: text, text })).describe('Short titled blurbs on the interiors page'),
  galleryNote: optionalText.describe('Fine print on the interiors/renderings page, verbatim'),
  gallery: z
    .array(z.object({ imageId: text, caption: text.describe('Room name as printed, e.g. "Fireplace / Living Room"') }))
    .describe('Interior renderings: from the renderings PDF when provided (its page title is the caption), else from the brochure'),
  heroImageId: text.describe('Id of the cover photo or rendering of the building'),
  neighborhood: z.object({
    heading: optionalText,
    intro: optionalText,
    mapImageId: optionalText,
    mapCredit: optionalText,
    legend: z.array(
      z.object({
        title: text.describe('Category as printed, in title case, e.g. "Dining"'),
        places: z.array(z.object({ number: z.number().int().positive(), name: text })),
      })
    ),
  }),
  developerSection: z.object({
    paragraphs: z.array(text),
    stats: z.array(labeled).describe('Developer stat callouts, e.g. value "110+", label "developments completed"'),
  }),
  agents: z.array(z.object({ name: text, phone: text, email: text })),
  disclaimer: optionalText.describe('Legal fine print on the contact page, verbatim'),
})

export type BrochureExtraction = z.infer<typeof extractionSchema>

const INSTRUCTIONS = `You extract data from a real-estate development brochure PDF into JSON fields.

Rules:
- Copy text exactly as printed. Do not summarize, reword, fix, shorten, translate or add words. Keep the PDF's
  punctuation and symbols (’ ′ ″ × · –).
- Rejoin words split by line breaks: "three-" + "bedroom" is "three-bedroom". The text layer sometimes drops
  the hyphen at a line break ("fullextension", "threebedroom"): keep the hyphen ("full-extension"). Undo letter-spacing: "N O RT H" is "NORTH". Write all-caps headings and labels in
  title case.
- Never invent a fact. A field the brochure does not print is null (or an empty list). Price, square footage
  and availability are usually not printed: do not fill them from anywhere else.
- List every unit separately, even when a table or plan covers several units ("2N & 3N" means units 2N and 3N
  share that column). Units of a residence type are listed in its residences-table row.
- Room tables: one item per row of the room table in the page text, name and dimensions exactly as printed.
  Every room has printed dimensions. Do not add rooms that only appear on a floor plan image or in footnotes.
- Images: pick ids only from the "Embedded images" list. Match floor plans to units by reading the plan
  (room names and dimensions) against the unit's room table; units that share a plan share the id.
- The page text comes from the PDF's text layer and may interleave columns. Each embedded image is labelled
  with its page; look at the images to see plans, maps and photos.`

/** A message's content parts (UserContent may also be a plain string). */
type ContentParts = Exclude<UserContent, string>

async function thumbnail(bytes: Buffer): Promise<Buffer> {
  return sharp(bytes).resize({ width: 512, height: 512, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 70 }).toBuffer()
}

async function pdfContent(doc: PdfDocument, label: string): Promise<ContentParts> {
  const parts: ContentParts = [{ type: 'text', text: `=== ${label}: ${doc.fileName} (${doc.pages.length} pages) ===` }]
  for (const page of doc.pages) {
    parts.push({ type: 'text', text: `--- ${label} page ${page.number}: text layer ---\n${page.text.trim()}` })
  }
  const images = doc.images.filter(isContentImage)
  parts.push({ type: 'text', text: `--- ${label}: embedded images (id, page, original size) ---` })
  for (const image of images) {
    parts.push({ type: 'text', text: `Embedded image ${image.id} (page ${image.page}, ${image.width}×${image.height}):` })
    parts.push({ type: 'file', data: await thumbnail(image.bytes), mediaType: 'image/jpeg' })
  }
  return parts
}

export async function extractBrochure(
  brochure: PdfDocument,
  renderings: PdfDocument | null,
  ledger: UsageLedger
): Promise<BrochureExtraction> {
  const content: ContentParts = [
    ...(await pdfContent(brochure, 'BROCHURE')),
    ...(renderings ? await pdfContent(renderings, 'RENDERINGS') : []),
    { type: 'text', text: 'Fill every field from the documents above, following the rules.' },
  ]
  return generateStructured({
    purpose: `brochure:${brochure.sha256.slice(0, 12)}`,
    model: EXTRACTION_MODEL,
    instructions: INSTRUCTIONS,
    content,
    schema: extractionSchema,
    timeoutMs: 240_000,
    ledger,
  })
}
