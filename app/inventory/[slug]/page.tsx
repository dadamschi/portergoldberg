import { cache } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { client } from '@/lib/client'
import { getRequestClient, isDraftModeEnabled } from '@/lib/sanity/fetch-client'
import { getPropertyExtras } from '@/lib/sanity/property-extras'
import { INVENTORY_PAGE_PARAMS_QUERY, INVENTORY_PAGE_QUERY } from '@/lib/queries'
import { developmentNaming, propertyMetadata, propertyPath, toParagraphs } from '@/lib/inventory'
import { DevelopmentDetail } from '@/components/inventory/DevelopmentDetail'
import { ListingDetail } from '@/components/inventory/ListingDetail'
import type { InventoryPageData } from '@/types'

// A development or a standalone SFH/condo: one slug namespace. Contract: components/inventory/AGENTS.md
export const revalidate = 86400

type Props = {
  params: Promise<{ slug: string }>
}

export async function generateStaticParams(): Promise<{ slug: string }[]> {
  const slugs = await client.fetch<string[]>(INVENTORY_PAGE_PARAMS_QUERY)
  return slugs.map((slug) => ({ slug }))
}

const getProperty = cache(async (slug: string): Promise<InventoryPageData | null> => {
  const sanity = await getRequestClient(propertyPath(slug))
  const docs = await sanity.fetch<InventoryPageData[]>(INVENTORY_PAGE_QUERY, { slug })
  if (docs.length > 1) {
    throw new Error(`Slug "${slug}" is used by ${docs.length} documents: ${docs.map((doc) => doc._id).join(', ')}`)
  }
  return docs[0] ?? null
})

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const property = await getProperty(slug)
  if (!property) notFound()
  const draft = await isDraftModeEnabled()

  if (property._type === 'development') {
    const narrative = toParagraphs(property.architectureNarrative)[0]
    const { title } = developmentNaming(property)
    return propertyMetadata({
      name: title,
      seo: property.seo,
      description:
        narrative ??
        `${title}${property.neighborhood ? `, ${property.neighborhood}` : ''}: residences presented by PorterGoldberg Residential.`,
      path: propertyPath(property.slug),
      image: property.image,
      draft,
    })
  }

  const description = toParagraphs(property.description)[0]
  return propertyMetadata({
    name: property.address,
    seo: property.seo,
    description:
      description ??
      [property.address, property.neighborhood, [property.beds && `${property.beds} beds`, property.baths && `${property.baths} baths`, property.sqft].filter(Boolean).join(', ')]
        .filter(Boolean)
        .join(' · '),
    path: propertyPath(property.slug),
    image: property.image ?? property.photos?.[0],
    draft,
  })
}

export default async function InventoryPropertyPage({ params }: Props) {
  const { slug } = await params
  const property = await getProperty(slug)
  if (!property) notFound()

  const extras = await getPropertyExtras(propertyPath(slug), property._id)
  if (property._type === 'development') {
    return <DevelopmentDetail development={property} extras={extras} />
  }
  return <ListingDetail kind="standalone" listing={property} extras={extras} />
}
