import { client } from '@/lib/client'
import { FLIPBOOK_BY_SLUG_QUERY } from '@/lib/queries'
import type { Flipbook } from '@/types'

export async function getFlipbook(slug: string): Promise<Flipbook> {
  const flipbook = await client.fetch<Flipbook | null>(FLIPBOOK_BY_SLUG_QUERY, { slug })
  if (!flipbook) {
    throw new Error(`Flipbook "${slug}" not found in Sanity`)
  }
  return flipbook
}

/** OpenGraph image: the cover page, cropped to 1200x630 around its top. */
export function getFlipbookOgImage(flipbook: Flipbook): { url: string; width: number; height: number; alt: string } {
  const cover = flipbook.pages[0]
  if (!cover) {
    throw new Error(`Flipbook "${flipbook.slug}" has no pages`)
  }
  return {
    url: `${cover.asset.url}?w=1200&h=630&fit=crop&crop=top`,
    width: 1200,
    height: 630,
    alt: cover.alt,
  }
}
