import type { PropertyPage } from '@/types'
import { SITE_URL } from '@/lib/constants'
import { isPropertySectionHidden, propertyDescription, propertyHeroImage, propertyUrl } from '@/lib/property'
import { unitAnchorId } from './unitAnchors'

/** Numeric value of a text field like "2,450" or "3.5"; null for text like "3+" or "TBD". */
function numberOrNull(text: string | undefined): number | null {
  if (!text) return null
  const cleaned = text.replace(/,/g, '').trim()
  return /^\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : null
}

/** schema.org RealEstateListing describing the building (an ApartmentComplex) or a single residence. */
export function PropertyJsonLd({ property }: { property: PropertyPage }) {
  const hero = propertyHeroImage(property)
  const isBuilding = (property.units ?? 0) > 1
  // Hidden sections stay out of structured data; hidden units are already filtered out by the query.
  const gallery = isPropertySectionHidden(property, 'design') ? [] : (property.site.gallery ?? [])
  const images = [hero.asset.url, ...gallery.map((image) => image.asset.url)]
  const units = isPropertySectionHidden(property, 'residences') && isPropertySectionHidden(property, 'plans')
    ? []
    : (property.site.units ?? [])
  const containsPlace = units.map((unit) => {
    const bedrooms = numberOrNull(unit.beds)
    const bathrooms = numberOrNull(unit.baths)
    const sqft = numberOrNull(unit.interiorSqft)
    return {
      '@type': 'Accommodation',
      name: `Unit ${unit.name}`,
      url: `${propertyUrl(property.slug)}#${unitAnchorId(unit.name)}`,
      ...(unit.summary ? { description: unit.summary } : {}),
      ...(bedrooms !== null ? { numberOfBedrooms: bedrooms } : {}),
      ...(bathrooms !== null ? { numberOfBathroomsTotal: bathrooms } : {}),
      ...(sqft !== null ? { floorSize: { '@type': 'QuantitativeValue', value: sqft, unitCode: 'FTK' } } : {}),
    }
  })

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
      ...(containsPlace.length > 0 ? { containsPlace } : {}),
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
