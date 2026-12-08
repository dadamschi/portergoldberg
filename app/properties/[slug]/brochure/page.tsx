import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { BreadcrumbJsonLd } from '@/components/JsonLd'
import { ContentTemplate } from '@/components/contentTemplate'
import { Flipbook } from '@/components/Flipbook'
import { SITE_URL } from '@/lib/constants'
import { getFlipbook, getFlipbookOgImage } from '@/lib/flipbook'
import { createMetadata } from '@/lib/metadata'
import { getPropertyBrochurePage, propertyPath, propertyUrl } from '@/lib/property'

export const revalidate = 86400

type PageProps = {
  params: Promise<{ slug: string }>
}

// No generateStaticParams: brochures render on first request and are cached for `revalidate`.
// (An empty static params list would make Next treat the route as fully static, and the
// redirect for listings without a brochure would then fail at runtime.)

async function getBrochure(slug: string) {
  const property = await getPropertyBrochurePage(slug)
  // No brochure (or no property): send visitors to the property page, which 404s if it doesn't exist
  if (!property?.brochure) redirect(propertyPath(slug))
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
