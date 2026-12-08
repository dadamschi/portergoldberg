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
  PropertyResidences,
  getPropertyNavLinks,
  getPropertySections,
  getPropertyTabs,
  type PropertyTab,
  type PropertyTabId,
} from '@/components/property/PropertySections'
import { PropertyTabNav } from '@/components/property/PropertyTabNav'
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
  const tabs = getPropertyTabs(property, sections)
  const firstTab = tabs[0]
  if (!firstTab) {
    throw new Error(`Property "${property.address}" has no sections to show`)
  }
  const brochureHref = property.brochure ? `${propertyPath(slug)}/brochure` : null

  // On mobile only the active panel shows (see PropertyTabNav); desktop shows every panel as one long page.
  const Panel = ({ id, children }: { id: PropertyTabId; children: React.ReactNode }) => {
    if (!tabs.some((t: PropertyTab) => t.id === id)) return null
    return (
      <div
        className="pg-prop-panel"
        id={`pg-prop-panel-${id}`}
        role="tabpanel"
        aria-labelledby={`pg-prop-tab-${id}`}
        data-tab-panel={id}
        data-active={id === firstTab.id ? '' : undefined}
      >
        {children}
      </div>
    )
  }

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
      <PropertyTabNav title={property.address} links={getPropertyNavLinks(sections)} tabs={tabs} brochureHref={brochureHref} />
      <PropertyHero property={property} />
      <Panel id="overview">
        <PropertyIntro property={property} />
      </Panel>
      <Panel id="homes">
        <PropertyResidences property={property} />
        <PropertyFloorPlans property={property} />
      </Panel>
      <Panel id="features">
        <PropertyFeatures property={property} />
      </Panel>
      <Panel id="gallery">
        <PropertyGallery property={property} />
        <PropertyDeveloperProjects property={property} />
      </Panel>
      <Panel id="location">
        <PropertyLocation property={property} />
      </Panel>
      <Panel id="contact">
        <PropertyDeveloper property={property} />
        <PropertyContact property={property} />
      </Panel>
    </div>
  )
}
