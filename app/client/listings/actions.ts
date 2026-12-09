'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { requireClientToolsSession } from '@/lib/auth/require-session'
import { parseListingFormValues, type ListingEditorDoc } from '@/lib/listing-editor'
import { createHiddenListing, saveListingValues } from '@/lib/listing-editor-server'

export type SaveListingResult =
  | { ok: true; doc: ListingEditorDoc; changed: string[] }
  | { ok: false; error: string }

export async function saveListing(id: string, rev: string, input: unknown): Promise<SaveListingResult> {
  await requireClientToolsSession()
  try {
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('Invalid listing id')
    if (typeof rev !== 'string' || rev === '') throw new Error('Missing revision')
    const values = parseListingFormValues(input)
    const { doc, previousSlug, changed } = await saveListingValues(id, rev, values)

    revalidatePath('/inventory')
    revalidatePath('/')
    revalidatePath('/halcyon-development')
    revalidatePath('/sitemap.xml')
    for (const slug of new Set([previousSlug, doc.values.slug])) {
      if (slug) revalidatePath(`/inventory/${slug}`)
    }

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
