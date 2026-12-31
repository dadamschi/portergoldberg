'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClientToolsSession } from '@/lib/auth/require-session'
import { deleteUploadedPlan, readUploadedPlan } from '@/lib/brochure/blob'
import {
  discardChanges,
  holdUnit,
  publishProperty,
  releaseUnit,
  removeProperty,
  replaceFloorPlan,
  restoreBrochureFloorPlan,
  saveUnitDetails,
  unpublishProperty,
} from '@/lib/brochure/review'
import { sanityClient, siteDataset } from '@/lib/brochure/sanity'
import { SLUG_PATTERN, UNIT_ID_PATTERN, UNIT_STATUSES } from '@/lib/brochure/settings'
import { INVENTORY_PATH } from '@/lib/inventory'

/**
 * Server actions of the property import tool. Each checks the internal-tools session itself, because
 * server actions can be called from any URL. Results are plain objects with a readable error, so the
 * form can show it.
 */

export type ActionResult = { ok: true; message: string } | { ok: false; error: string }

const slugSchema = z.string().regex(SLUG_PATTERN)

const unitIdSchema = z.string().regex(UNIT_ID_PATTERN)

const unitSchema = z.object({ slug: slugSchema, unitId: unitIdSchema }).strict()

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

/**
 * Checks the session, validates the input and runs the action, so every outcome (bad input included)
 * comes back as a message the tool can show.
 */
async function run<Schema extends z.ZodType>(schema: Schema, input: unknown, action: (data: z.output<Schema>) => Promise<string>): Promise<ActionResult> {
  await requireClientToolsSession()
  const parsed = schema.safeParse(input)
  if (!parsed.success) return { ok: false, error: z.prettifyError(parsed.error) }
  try {
    return { ok: true, message: await action(parsed.data) }
  } catch (error) {
    return failure(error)
  }
}

function revalidateTool(slug: string): void {
  revalidatePath(`/client/property-import/${slug}`)
  revalidatePath('/client/property-import')
}

/**
 * Everything public that shows a property: the grids with its card, every property page and the sitemap.
 * Called whenever something goes on or off the website.
 */
function revalidateWebsite(): void {
  revalidatePath(INVENTORY_PATH)
  // Cards on the homepage and the Halcyon page (a listing card can link to a property).
  revalidatePath('/')
  revalidatePath('/halcyon-development')
  // Every development and unit page, not only this property's: they show each other in the Halcyon
  // carousel. With a type, revalidatePath matches the route, so this must be the route pattern (a real
  // URL plus 'layout' matches nothing).
  revalidatePath(`${INVENTORY_PATH}/[slug]`, 'layout')
  // The sitemap is the one cached route here (a day): without this a removed page stays listed.
  revalidatePath('/sitemap.xml')
}

export async function saveUnitDetailsAction(input: z.input<typeof unitDetailsSchema>): Promise<ActionResult> {
  return run(unitDetailsSchema, input, async ({ slug, unitId, price, statusType, mlsNumber }) => {
    await saveUnitDetails(sanityClient(siteDataset()), slug, unitId, {
      price: price === '' ? null : price,
      statusType,
      mlsNumber: mlsNumber === '' ? null : mlsNumber,
    })
    revalidateTool(slug)
    return 'Saved as a draft.'
  })
}

export async function replaceFloorPlanAction(input: z.input<typeof replacePlanSchema>): Promise<ActionResult> {
  return run(replacePlanSchema, input, async ({ slug, unitId, pathname, fileName }) => {
    const bytes = await readUploadedPlan(pathname)
    const message = await replaceFloorPlan(sanityClient(siteDataset()), slug, unitId, { bytes, fileName })
    // Only after Sanity has the image; a failed replacement leaves the upload to expire (1 day).
    await deleteUploadedPlan(pathname)
    revalidateTool(slug)
    return message
  })
}

export async function restoreFloorPlanAction(input: z.input<typeof unitSchema>): Promise<ActionResult> {
  return run(unitSchema, input, async ({ slug, unitId }) => {
    await restoreBrochureFloorPlan(sanityClient(siteDataset()), slug, unitId)
    revalidateTool(slug)
    return 'Brochure plan restored as a draft.'
  })
}

export async function publishPropertyAction(slug: string): Promise<ActionResult> {
  return run(slugSchema, slug, async (parsedSlug) => {
    const { published, skipped } = await publishProperty(sanityClient(siteDataset()), parsedSlug)
    revalidateWebsite()
    revalidateTool(parsedSlug)
    const pages = published.length === 1 ? '1 page' : `${published.length} pages`
    const held = skipped === 0 ? '' : ` ${skipped === 1 ? '1 unit is' : `${skipped} units are`} still kept off the website.`
    return `Published ${pages}. The website is updated, and the drafts are kept for your next changes.${held}`
  })
}

export async function discardChangesAction(slug: string): Promise<ActionResult> {
  return run(slugSchema, slug, async (parsedSlug) => {
    const { discarded } = await discardChanges(sanityClient(siteDataset()), parsedSlug)
    revalidateTool(parsedSlug)
    const pages = discarded.length === 1 ? '1 page' : `${discarded.length} pages`
    return `Discarded the changes in ${pages}. Pages that are on the website are back to their live version.`
  })
}

/** Takes the whole property (the building page and every unit page) off the website. The drafts stay. */
export async function unpublishPropertyAction(slug: string): Promise<ActionResult> {
  return run(slugSchema, slug, async (parsedSlug) => {
    const { units } = await unpublishProperty(sanityClient(siteDataset()), parsedSlug)
    revalidateWebsite()
    revalidateTool(parsedSlug)
    return `Taken off the website: the building page and ${units === 1 ? '1 unit page' : `${units} unit pages`}. Everything is kept here as drafts. Click Approve & Publish to put it back.`
  })
}

/** Keeps one unit off the website (and takes its page down if it is live). */
export async function holdUnitAction(input: z.input<typeof unitSchema>): Promise<ActionResult> {
  return run(unitSchema, input, async ({ slug, unitId }) => {
    const { wasLive } = await holdUnit(sanityClient(siteDataset()), slug, unitId)
    if (wasLive) revalidateWebsite()
    revalidateTool(slug)
    return wasLive ? 'Taken off the website. Its details are kept here as a draft.' : 'Kept off the website. Approve & Publish skips this unit.'
  })
}

/** Stops keeping a unit off the website. It goes live with the next Approve & Publish. */
export async function releaseUnitAction(input: z.input<typeof unitSchema>): Promise<ActionResult> {
  return run(unitSchema, input, async ({ slug, unitId }) => {
    await releaseUnit(sanityClient(siteDataset()), slug, unitId)
    revalidateTool(slug)
    return 'Ready to publish. Click Approve & Publish to put it on the website.'
  })
}

/** Removes a property that has no pages from the tool (the way out of a wrong web address). */
export async function removePropertyAction(slug: string): Promise<ActionResult> {
  return run(slugSchema, slug, async (parsedSlug) => {
    await removeProperty(sanityClient(siteDataset()), parsedSlug)
    revalidatePath('/client/property-import')
    return 'Removed.'
  })
}
