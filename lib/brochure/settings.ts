/**
 * Per-property import settings, stored in Sanity as `propertyImport.<slug>`.
 *
 * The dotted id keeps the doc private: the production dataset is public, and dotted ids are only returned
 * to authenticated requests. The doc holds decisions that are not brochure copy (default unit status,
 * Halcyon flag, copy corrections) and the last AI answer, so importing the same PDFs again costs nothing
 * and changes nothing.
 */
import type { SanityClient } from '@sanity/client'
import { z } from 'zod'

export const UNIT_STATUSES = ['active', 'coming', 'underContract', 'sold'] as const
export type UnitStatus = (typeof UNIT_STATUSES)[number]

export const UNIT_STATUS_LABELS: Record<UnitStatus, string> = {
  active: 'Active',
  coming: 'Coming soon',
  underContract: 'Under contract',
  sold: 'Sold',
}

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export const correctionSchema = z
  .object({
    /** Exact text to replace (case-sensitive). */
    from: z.string().trim().min(1, 'Each correction needs the text to replace'),
    to: z.string().trim().min(1, 'Each correction needs the replacement text'),
    /** Leave a match alone when the next words start with one of these, e.g. "Group". */
    skipWhenFollowedBy: z.array(z.string().trim().min(1)),
    reason: z.string().trim().min(1, 'Each correction needs a reason'),
  })
  .strict()

export type Correction = z.infer<typeof correctionSchema>

export const importSettingsSchema = z
  .object({
    slug: z.string().regex(SLUG_PATTERN, 'The web address may use lowercase letters, digits and single hyphens only'),
    /** Status given to units the first time they are imported. After that, the status is edited per unit. */
    unitStatus: z.enum(UNIT_STATUSES),
    /** Shows the Halcyon craftsmanship carousel and the Halcyon page quote. */
    isHalcyonProject: z.boolean(),
    corrections: z.array(correctionSchema),
  })
  .strict()

export type ImportSettings = z.infer<typeof importSettingsSchema>

export type ExtractionCache = { key: string; model: string; json: string; createdAt: string }

export type SettingsDoc = ImportSettings & {
  _id: string
  _type: 'propertyImport'
  extractionCache?: ExtractionCache
}

export function settingsId(slug: string): string {
  if (!SLUG_PATTERN.test(slug)) throw new Error(`Invalid slug "${slug}"`)
  return `propertyImport.${slug}`
}

type StoredCorrection = Correction & { _key: string }
type StoredSettings = Omit<SettingsDoc, 'corrections'> & { corrections?: StoredCorrection[] }

export async function loadSettings(client: SanityClient, slug: string): Promise<SettingsDoc | null> {
  const doc = await client.getDocument<StoredSettings>(settingsId(slug))
  if (!doc) return null
  const parsed = importSettingsSchema.safeParse({
    slug: doc.slug,
    unitStatus: doc.unitStatus,
    isHalcyonProject: doc.isHalcyonProject,
    corrections: (doc.corrections ?? []).map(({ from, to, skipWhenFollowedBy, reason }) => ({ from, to, skipWhenFollowedBy: skipWhenFollowedBy ?? [], reason })),
  })
  if (!parsed.success) throw new Error(`Import settings ${doc._id} are invalid:\n${z.prettifyError(parsed.error)}`)
  return { _id: doc._id, _type: 'propertyImport', ...parsed.data, extractionCache: doc.extractionCache }
}

/** Just the settings (no id, no cached answer). */
export function importSettingsOf(doc: SettingsDoc): ImportSettings {
  return { slug: doc.slug, unitStatus: doc.unitStatus, isHalcyonProject: doc.isHalcyonProject, corrections: doc.corrections }
}

/** The doc to store: settings plus the cache, with stable `_key`s for the corrections. */
export function settingsDoc(settings: ImportSettings, extractionCache: ExtractionCache | undefined): SettingsDoc & { corrections: StoredCorrection[] } {
  return {
    _id: settingsId(settings.slug),
    _type: 'propertyImport',
    slug: settings.slug,
    unitStatus: settings.unitStatus,
    isHalcyonProject: settings.isHalcyonProject,
    corrections: settings.corrections.map((correction, index) => ({ _key: `correction${index}`, ...correction })),
    ...(extractionCache ? { extractionCache } : {}),
  }
}

/** All properties set up for import, newest first. */
export async function listSettings(client: SanityClient): Promise<{ slug: string; updatedAt: string }[]> {
  return client.fetch<{ slug: string; updatedAt: string }[]>(
    `*[_type == "propertyImport" && _id in path("propertyImport.*")] | order(_updatedAt desc){ slug, "updatedAt": _updatedAt }`
  )
}
