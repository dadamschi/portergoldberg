import { cache } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getRequestClient, isDraftModeEnabled } from '@/lib/sanity/fetch-client'
import { getPropertyExtras } from '@/lib/sanity/property-extras'
import { UNIT_PAGE_QUERY } from '@/lib/queries'
import { developmentNaming, propertyMetadata, toParagraphs, unitPath } from '@/lib/inventory'
import { ListingDetail } from '@/components/inventory/ListingDetail'
import type { UnitPageData } from '@/types'

// A unit under its development. Building data comes through parentDevelopment->.
// Contract: components/inventory/AGENTS.md
export const revalidate = 86400
// No generateStaticParams: a pre-built route can't render app/not-found.tsx, which reads request
// headers, so unknown slugs returned 500 instead of 404. Pages render on demand instead.

type Params = { slug: string; unit: string }

type Props = {
  params: Promise<Params>
}

const getUnit = cache(async (slug: string, unit: string): Promise<UnitPageData | null> => {
  const sanity = await getRequestClient(unitPath(slug, unit))
  const docs = await sanity.fetch<UnitPageData[]>(UNIT_PAGE_QUERY, { slug, unit })
  if (docs.length > 1) {
    throw new Error(`Unit slug "${slug}/${unit}" is used by ${docs.length} documents: ${docs.map((doc) => doc._id).join(', ')}`)
  }
  const doc = docs[0]
  if (!doc) return null
  // The filter matched on the parent's slug, so a missing parent here is a broken reference.
  if (!doc.parentDevelopment) throw new Error(`Unit ${doc._id} matched "${slug}" but its development did not resolve`)
  return doc
})

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, unit } = await params
  const doc = await getUnit(slug, unit)
  if (!doc) notFound()
  const building = doc.parentDevelopment
  const name = `Unit ${doc.unitNumber} at ${developmentNaming(building).title}`

  return propertyMetadata({
    name,
    seo: doc.seo,
    description:
      toParagraphs(doc.description)[0] ??
      [name, building.neighborhood, [doc.beds && `${doc.beds} beds`, doc.baths && `${doc.baths} baths`, doc.sqft].filter(Boolean).join(', ')]
        .filter(Boolean)
        .join(' · '),
    path: unitPath(building.slug, doc.slug),
    image: doc.image ?? doc.photos?.[0] ?? building.image,
    draft: await isDraftModeEnabled(),
  })
}

export default async function UnitPage({ params }: Props) {
  const { slug, unit } = await params
  const doc = await getUnit(slug, unit)
  if (!doc) notFound()
  const extras = await getPropertyExtras(unitPath(slug, unit), doc.parentDevelopment._id)
  return <ListingDetail kind="unit" unit={doc} extras={extras} />
}
