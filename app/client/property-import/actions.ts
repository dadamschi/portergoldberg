'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClientToolsSession } from '@/lib/auth/require-session'
import { discardChanges, publishProperty, saveUnitDetails } from '@/lib/brochure/review'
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

const unitDetailsSchema = z
  .object({
    slug: slugSchema,
    unitId: z.string().regex(/^listing-brochure-[a-z0-9-]+$/),
    price: z.string().trim().max(40).nullable(),
    statusType: z.enum(UNIT_STATUSES),
    mlsNumber: z.string().trim().max(40).nullable(),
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

export async function publishPropertyAction(slug: string): Promise<ActionResult> {
  await requireClientToolsSession()
  const parsedSlug = slugSchema.parse(slug)
  try {
    const { published } = await publishProperty(sanityClient(siteDataset()), parsedSlug)
    revalidatePath(INVENTORY_PATH)
    // The layout covers the development page and every unit page under it.
    revalidatePath(propertyPath(parsedSlug), 'layout')
    revalidatePath(`/client/property-import/${parsedSlug}`)
    revalidatePath('/client/property-import')
    return { ok: true, message: `Published ${published.length} document(s). The live pages are updated.` }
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
    return { ok: true, message: `Discarded ${discarded.length} draft(s).` }
  } catch (error) {
    return failure(error)
  }
}
