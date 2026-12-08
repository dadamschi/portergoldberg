import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { BreadcrumbJsonLd } from '@/components/JsonLd'
import {
  PropertyContact,
  PropertyDeveloper,
  PropertyDeveloperProjects,
  PropertyFeatures,
  PropertyFloorPlans,
  PropertyGallery,
  PropertyHero,
  PropertyIntro,
  PropertyLocation,
  PropertyNav,
  PropertyResidences,
  getPropertySections,
} from '@/components/property/PropertySections'
import { PropertyJsonLd } from '@/components/property/PropertyJsonLd'
import { SITE_URL } from '@/lib/constants'
import { createMetadata } from '@/lib/metadata'
import {
  getPropertyPage,
  getPropertySlugs,
  propertyDescription,
  propertyHeroImage,
  propertyPath,
  propertyUrl,
} from '@/lib/property'

export const revalidate = 86400

type PageProps = {
  params: Promise<{ slug: string }>
}

export async function generateStaticParams(): Promise<{ slug: string }[]> {
  const slugs = await getPropertySlugs()
  return slugs.map(({ slug }) => ({ slug }))
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const property = await getPropertyPage(slug)
  if (!property) notFound()

  const hero = propertyHeroImage(property)
  const title = `${property.address}, ${property.neighborhood ?? property.city ?? 'Chicago'}`
  const description = propertyDescription(property)
  return createMetadata({
    title,
    description,
    path: propertyPath(slug),
    openGraph: {
      type: 'website',
      url: propertyUrl(slug),
      title: `${title} | PorterGoldberg Residential`,
      description,
      images: [
        {
          url: `${hero.asset.url}?w=1200&h=630&fit=crop`,
          width: 1200,
          height: 630,
          alt: hero.alt || property.address,
        },
      ],
    },
  })
}

export default async function PropertyPage({ params }: PageProps) {
  const { slug } = await params
  const property = await getPropertyPage(slug)
  if (!property) notFound()

  const sections = getPropertySections(property)

  return (
    <div className="pg-prop">
      <BreadcrumbJsonLd
        items={[
          { name: 'Home', item: SITE_URL },
          { name: 'Inventory', item: `${SITE_URL}/inventory` },
          { name: property.address, item: propertyUrl(slug) },
        ]}
      />
      <PropertyJsonLd property={property} />
      <PropertyNav property={property} sections={sections} />
      <PropertyHero property={property} />
      <PropertyIntro property={property} />
      <PropertyResidences property={property} />
      <PropertyFloorPlans property={property} />
      <PropertyFeatures property={property} />
      <PropertyGallery property={property} />
      <PropertyDeveloperProjects property={property} />
      <PropertyLocation property={property} />
      <PropertyDeveloper property={property} />
      <PropertyContact property={property} />
    </div>
  )
}
