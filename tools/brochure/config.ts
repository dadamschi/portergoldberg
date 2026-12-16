/**
 * Per-property settings for the brochure import: tools/properties/<slug>.json.
 * Facts that are decisions rather than brochure copy live here (unit status, Halcyon flag, copy corrections).
 */
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'

const correctionSchema = z.object({
  /** Exact text to replace (case-sensitive). */
  from: z.string().min(1),
  to: z.string().min(1),
  /** Leave a match alone when the text right after it starts with one of these, e.g. " Group". */
  skipWhenFollowedBy: z.array(z.string().min(1)).default([]),
  reason: z.string().min(1),
})

export const propertyConfigSchema = z
  .object({
    slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'lowercase letters, digits and single hyphens'),
    /** Status of every unit on the website. The brochure says "availability on request", so it is a decision. */
    unitStatus: z.enum(['active', 'coming', 'underContract', 'sold']),
    /** Shows the Halcyon craftsmanship carousel and the Halcyon page quote. */
    isHalcyonProject: z.boolean(),
    corrections: z.array(correctionSchema),
  })
  .strict()

export type PropertyConfig = z.infer<typeof propertyConfigSchema>
export type Correction = PropertyConfig['corrections'][number]

export const PROPERTIES_DIR = path.join(process.cwd(), 'tools', 'properties')

export async function loadPropertyConfig(slug: string): Promise<{ config: PropertyConfig; file: string }> {
  const file = path.join(PROPERTIES_DIR, `${slug}.json`)
  let raw: string
  try {
    raw = await readFile(file, 'utf8')
  } catch (error) {
    throw new Error(`No property config at ${file}. Create it first (see README, "Importing a property brochure").`, {
      cause: error,
    })
  }
  const parsed = propertyConfigSchema.safeParse(JSON.parse(raw))
  if (!parsed.success) throw new Error(`${file} is invalid:\n${z.prettifyError(parsed.error)}`)
  if (parsed.data.slug !== slug) throw new Error(`${file} has slug "${parsed.data.slug}", expected "${slug}"`)
  return { config: parsed.data, file }
}
