'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClientToolsSession } from '@/lib/auth/require-session'
import { deleteUploadedPlan, readUploadedPlan } from '@/lib/brochure/blob'
import { discardChanges, publishProperty, replaceFloorPlan, restoreBrochureFloorPlan, saveUnitDetails } from '@/lib/brochure/review'
import { sanityClient, siteDataset } from '@/lib/brochure/sanity'
import { SLUG_PATTERN, UNIT_STATUSES } from '@/lib/brochure/settings'
import { INVENTORY_PATH, propertyPath } from '@/lib/inventory'

/**
 * Server actions of the property import tool. Each checks the internal-tools session itself, because
 * server actions can be called from any URL. Results are plain objects with a readable error, so the
 * form can show it.
 */

export type ActionResult = { ok: true; message: string } | { ok: false; error: string }

const slugSchema = z.string().regex(SLUG_PATTERN)

const unitIdSchema = z.string().regex(/^listing-brochure-[a-z0-9-]+$/)

const unitDetailsSchema = z
  .object({
    slug: slugSchema,
    unitId: unitIdSchema,
    price: z.string().trim().max(40).nullable(),
    statusType: z.enum(UNIT_STATUSES),
    mlsNumber: z.string().trim().max(40).nullable(),
  })
  .strict()

const replacePlanSchema = z
  .object({
    slug: slugSchema,
    unitId: unitIdSchema,
    /** Blob pathname from the browser upload; blob.ts refuses anything outside property-import/plan-*. */
    pathname: z.string().min(1).max(300),
    fileName: z.string().trim().min(1).max(200),
  })
  .strict()

function failure(error: unknown): ActionResult {
  console.error('[property-import]', error)
  return { ok: false, error: error instanceof Error ? error.message : 'Something went wrong.' }
}

export async function saveUnitDetailsAction(input: z.input<typeof unitDetailsSchema>): Promise<ActionResult> {
  await requireClientToolsSession()
  const parsed = unitDetailsSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: z.prettifyError(parsed.error) }
  const { slug, unitId, price, statusType, mlsNumber } = parsed.data
  try {
    await saveUnitDetails(sanityClient(siteDataset()), slug, unitId, {
      price: price === '' ? null : price,
      statusType,
      mlsNumber: mlsNumber === '' ? null : mlsNumber,
    })
    revalidatePath(`/client/property-import/${slug}`)
    return { ok: true, message: 'Saved as a draft.' }
  } catch (error) {
    return failure(error)
  }
}

export async function replaceFloorPlanAction(input: z.input<typeof replacePlanSchema>): Promise<ActionResult> {
  await requireClientToolsSession()
  const parsed = replacePlanSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: z.prettifyError(parsed.error) }
  const { slug, unitId, pathname, fileName } = parsed.data
  try {
    const bytes = await readUploadedPlan(pathname)
    const message = await replaceFloorPlan(sanityClient(siteDataset()), slug, unitId, { bytes, fileName })
    // Only after Sanity has the image; a failed replacement leaves the upload to expire (1 day).
    await deleteUploadedPlan(pathname)
    revalidatePath(`/client/property-import/${slug}`)
    return { ok: true, message }
  } catch (error) {
    return failure(error)
  }
}

export async function restoreFloorPlanAction(input: { slug: string; unitId: string }): Promise<ActionResult> {
  await requireClientToolsSession()
  const slug = slugSchema.parse(input.slug)
  const unitId = unitIdSchema.parse(input.unitId)
  try {
    await restoreBrochureFloorPlan(sanityClient(siteDataset()), slug, unitId)
    revalidatePath(`/client/property-import/${slug}`)
    return { ok: true, message: 'Brochure plan restored as a draft.' }
  } catch (error) {
    return failure(error)
  }
}

export async function publishPropertyAction(slug: string): Promise<ActionResult> {
  await requireClientToolsSession()
  const parsedSlug = slugSchema.parse(slug)
  try {
    const { published } = await publishProperty(sanityClient(siteDataset()), parsedSlug)
    revalidatePath(INVENTORY_PATH)
    // Cards on the homepage and the Halcyon page (a listing card can link to this property).
    revalidatePath('/')
    revalidatePath('/halcyon-development')
    // The layout covers the development page and every unit page under it.
    revalidatePath(propertyPath(parsedSlug), 'layout')
    revalidatePath(`/client/property-import/${parsedSlug}`)
    revalidatePath('/client/property-import')
    return { ok: true, message: `Published ${published.length} document(s). The live pages are updated, and the drafts are kept for your next changes.` }
  } catch (error) {
    return failure(error)
  }
}

export async function discardChangesAction(slug: string): Promise<ActionResult> {
  await requireClientToolsSession()
  const parsedSlug = slugSchema.parse(slug)
  try {
    const { discarded } = await discardChanges(sanityClient(siteDataset()), parsedSlug)
    revalidatePath(`/client/property-import/${parsedSlug}`)
    revalidatePath('/client/property-import')
    return { ok: true, message: `Discarded the changes in ${discarded.length} document(s). Published documents are back to their live version.` }
  } catch (error) {
    return failure(error)
  }
}
