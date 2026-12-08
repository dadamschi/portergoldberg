import type { PropertyPage } from '@/types'
import { SITE_URL } from '@/lib/constants'
import { propertyDescription, propertyHeroImage, propertyUrl } from '@/lib/property'

/** schema.org RealEstateListing describing the building (an ApartmentComplex) or a single residence. */
export function PropertyJsonLd({ property }: { property: PropertyPage }) {
  const hero = propertyHeroImage(property)
  const isBuilding = (property.units ?? 0) > 1
  const images = [hero.asset.url, ...(property.site.gallery ?? []).map((image) => image.asset.url)]

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'RealEstateListing',
    name: `${property.address}, ${property.neighborhood ?? property.city ?? 'Chicago'}`,
    description: propertyDescription(property),
    url: propertyUrl(property.slug),
    image: images,
    dateModified: property._updatedAt,
    provider: {
      '@type': 'RealEstateAgent',
      name: 'PorterGoldberg Residential',
      url: SITE_URL,
    },
    about: {
      '@type': isBuilding ? 'ApartmentComplex' : 'Residence',
      name: property.address,
      ...(isBuilding ? { numberOfAccommodationUnits: property.units } : {}),
      address: {
        '@type': 'PostalAddress',
        streetAddress: property.address,
        addressLocality: property.city || 'Chicago',
        addressRegion: 'IL',
        ...(property.site.postalCode ? { postalCode: property.site.postalCode } : {}),
        addressCountry: 'US',
      },
      ...(property.neighborhood
        ? { containedInPlace: { '@type': 'Place', name: `${property.neighborhood}, Chicago` } }
        : {}),
    },
  }

  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
}
