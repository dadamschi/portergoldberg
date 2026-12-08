import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { BreadcrumbJsonLd } from '@/components/JsonLd'
import { ContentTemplate } from '@/components/contentTemplate'
import { Flipbook } from '@/components/Flipbook'
import { SITE_URL } from '@/lib/constants'
import { getFlipbook, getFlipbookOgImage } from '@/lib/flipbook'
import { createMetadata } from '@/lib/metadata'
import { getPropertyBrochurePage, getPropertySlugs, propertyPath, propertyUrl } from '@/lib/property'

export const revalidate = 86400

type PageProps = {
  params: Promise<{ slug: string }>
}

export async function generateStaticParams(): Promise<{ slug: string }[]> {
  const slugs = await getPropertySlugs()
  const withBrochure = await Promise.all(
    slugs.map(async ({ slug }) => ((await getPropertyBrochurePage(slug))?.brochure ? slug : null))
  )
  return withBrochure.filter((slug): slug is string => slug !== null).map((slug) => ({ slug }))
}

async function getBrochure(slug: string) {
  const property = await getPropertyBrochurePage(slug)
  if (!property?.brochure) notFound()
  const flipbook = await getFlipbook(property.brochure.slug)
  return { property, flipbook }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const { property, flipbook } = await getBrochure(slug)
  const title = `${property.address} Brochure`
  const description = `Flip through the ${property.address}${property.neighborhood ? `, ${property.neighborhood}` : ''} property brochure from PorterGoldberg Residential.`
  return createMetadata({
    title,
    description,
    path: `${propertyPath(slug)}/brochure`,
    openGraph: { title: `${title} | PorterGoldberg Residential`, description, images: [getFlipbookOgImage(flipbook)] },
  })
}

export default async function PropertyBrochurePage({ params }: PageProps) {
  const { slug } = await params
  const { property, flipbook } = await getBrochure(slug)

  return (
    <>
      <BreadcrumbJsonLd
        items={[
          { name: 'Home', item: SITE_URL },
          { name: 'Inventory', item: `${SITE_URL}/inventory` },
          { name: property.address, item: propertyUrl(slug) },
          { name: 'Brochure', item: `${propertyUrl(slug)}/brochure` },
        ]}
      />
      <ContentTemplate
        title={`${property.address} Brochure`}
        heroData={{ heroIntro: flipbook.description ?? `The ${property.address} property brochure.` }}
      >
        <section className="pg-buy-flipbook">
          <Flipbook pages={flipbook.pages} pdfUrl={flipbook.pdfUrl} title={flipbook.title} />
          <p className="pg-prop-brochure-back">
            <Link href={propertyPath(slug)}>← Back to {property.address}</Link>
          </p>
        </section>
      </ContentTemplate>
    </>
  )
}
