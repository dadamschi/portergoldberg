'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { requireClientToolsSession } from '@/lib/auth/require-session'
import { parseListingFormValues, validateValues, type ListingEditorDoc } from '@/lib/listing-editor'
import { createHiddenListing, saveListingValues } from '@/lib/listing-editor-server'
import { propertyPath } from '@/lib/property'

export type SaveListingResult =
  | { ok: true; doc: ListingEditorDoc; changed: string[] }
  | { ok: false; error: string }

export async function saveListing(id: string, rev: string, input: unknown): Promise<SaveListingResult> {
  // Server actions are callable from any page, so the session is checked here too.
  await requireClientToolsSession()
  try {
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('Invalid listing id')
    if (typeof rev !== 'string' || rev === '') throw new Error('Missing revision')
    const values = parseListingFormValues(input)
    const errors = validateValues(values)
    if (errors.length > 0) throw new Error(errors.join(' '))
    const { doc, previousSlug, changed } = await saveListingValues(id, rev, values)

    if (changed.length > 0) {
      revalidatePath('/inventory')
      revalidatePath('/')
      revalidatePath('/halcyon-development')
      revalidatePath('/sitemap.xml')
      for (const slug of new Set([previousSlug, doc.values.slug])) {
        if (!slug) continue
        revalidatePath(propertyPath(slug))
        revalidatePath(`${propertyPath(slug)}/brochure`)
      }
      // Halcyon listings appear in other property pages' "Other Halcyon projects" gallery.
      if (doc.values.isHalcyonProject || changed.includes('isHalcyonProject')) {
        revalidatePath('/properties/[slug]', 'page')
      }
    }
    revalidatePath('/client/listings')

    return { ok: true, doc, changed }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Save failed' }
  }
}

export async function createListing(): Promise<void> {
  await requireClientToolsSession()
  const id = await createHiddenListing()
  revalidatePath('/client/listings')
  redirect(`/client/listings/${id}?created=1`)
}
