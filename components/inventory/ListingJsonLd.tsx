import { BUSINESS_INFO, SITE_URL } from '@/lib/constants'
import { absoluteUrl, developmentNaming, parsePrice, propertyPath, type GalleryPhoto, type UnitsSummary } from '@/lib/inventory'
import type { DevelopmentPageData, ListingStatusType, StandaloneListingPageData, UnitPageData } from '@/types'

type ListingJsonLdProps =
  | {
      kind: 'development'
      url: string
      development: DevelopmentPageData
      summary: UnitsSummary
      description: string
      photos: GalleryPhoto[]
    }
  | {
      kind: 'unit'
      url: string
      unit: UnitPageData
      description: string
      photos: GalleryPhoto[]
    }
  | {
      kind: 'standalone'
      url: string
      listing: StandaloneListingPageData
      description: string
      photos: GalleryPhoto[]
    }

const AVAILABILITY: Record<ListingStatusType, string> = {
  active: 'https://schema.org/InStock',
  coming: 'https://schema.org/PreOrder',
  underContract: 'https://schema.org/LimitedAvailability',
  sold: 'https://schema.org/SoldOut',
}

const PROVIDER = {
  '@type': 'RealEstateAgent',
  name: BUSINESS_INFO.name,
  url: SITE_URL,
  telephone: BUSINESS_INFO.phone,
}

function postalAddress(streetAddress: string | undefined | null, city: string | undefined | null) {
  return {
    '@type': 'PostalAddress',
    streetAddress: streetAddress || undefined,
    addressLocality: city || undefined,
    addressRegion: BUSINESS_INFO.state,
    addressCountry: 'US',
  }
}

/** Only plain numbers ("3", "2.5"); text like "3+" or "2/1" is left out rather than guessed. */
function exactNumber(value: string | undefined | null): number | undefined {
  if (!value || !/^\d+(\.\d+)?$/.test(value.trim())) return undefined
  return Number(value)
}

function floorSize(sqft: string | undefined | null) {
  const digits = sqft?.replace(/[^\d]/g, '')
  if (!digits) return undefined
  return { '@type': 'QuantitativeValue', value: Number(digits), unitCode: 'FTK' }
}

function offer(price: string | undefined | null, statusType: ListingStatusType, url: string) {
  const amount = parsePrice(price)
  return {
    '@type': 'Offer',
    url,
    price: amount ?? undefined,
    priceCurrency: amount ? 'USD' : undefined,
    availability: AVAILABILITY[statusType],
  }
}

function buildJsonLd(props: ListingJsonLdProps) {
  const base = {
    '@context': 'https://schema.org',
    '@type': 'RealEstateListing',
    url: props.url,
    description: props.description || undefined,
    image: props.photos.length > 0 ? props.photos.map((photo) => photo.src) : undefined,
    provider: PROVIDER,
  }

  if (props.kind === 'development') {
    const { development, summary } = props
    const { title } = developmentNaming(development)
    return {
      ...base,
      name: title,
      dateModified: development._updatedAt,
      about: {
        '@type': 'ApartmentComplex',
        name: title,
        address: postalAddress(development.address, development.city),
        numberOfAccommodationUnits: summary.total,
        numberOfAvailableAccommodationUnits: summary.available,
        amenityFeature: development.sharedAmenities?.map((name) => ({
          '@type': 'LocationFeatureSpecification',
          name,
          value: true,
        })),
      },
    }
  }

  if (props.kind === 'unit') {
    const { unit } = props
    const building = unit.parentDevelopment
    const buildingTitle = developmentNaming(building).title
    const name = `Unit ${unit.unitNumber}, ${buildingTitle}`
    return {
      ...base,
      name,
      dateModified: unit._updatedAt,
      about: {
        '@type': 'Apartment',
        name,
        address: postalAddress(unit.address || `${building.address ?? building.name} Unit ${unit.unitNumber}`, unit.city || building.city),
        numberOfBedrooms: exactNumber(unit.beds),
        numberOfBathroomsTotal: exactNumber(unit.baths),
        floorSize: floorSize(unit.sqft),
        containedInPlace: {
          '@type': 'ApartmentComplex',
          name: buildingTitle,
          url: absoluteUrl(propertyPath(building.slug)),
        },
      },
      offers: offer(unit.price, unit.statusType, props.url),
    }
  }

  const { listing } = props
  return {
    ...base,
    name: listing.address,
    dateModified: listing._updatedAt,
    about: {
      // Website Listing Type is optional: no type is a generic Accommodation.
      '@type': listing.listingType === 'condo' ? 'Apartment' : listing.listingType === 'sfh' ? 'SingleFamilyResidence' : 'Accommodation',
      name: listing.address,
      address: postalAddress(listing.address, listing.city),
      numberOfBedrooms: exactNumber(listing.beds),
      numberOfBathroomsTotal: exactNumber(listing.baths),
      floorSize: floorSize(listing.sqft),
    },
    offers: offer(listing.price, listing.statusType, props.url),
  }
}

/** RealEstateListing JSON-LD for a development (ApartmentComplex), a unit (Apartment) or a standalone home. */
export function ListingJsonLd(props: ListingJsonLdProps) {
  const json = JSON.stringify(buildJsonLd(props)).replace(/</g, '\\u003c')
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />
}
