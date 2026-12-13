import type { EventItem, Agent } from '@/types'
import { toPlainText } from '@/lib/utils/text'
import { SITE_URL, EMAIL_INFO, BUSINESS_INFO } from '@/lib/constants'

export function LocalBusinessJsonLd({ agents }: { agents?: Agent[] } = {}) {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'RealEstateAgent',
    name: 'PorterGoldberg Residential',
    description: 'Boutique Chicago real estate expertise for buying, selling, and building homes. Samantha Porter & Lauren Goldberg at Jameson Sotheby\'s International Realty.',
    url: SITE_URL,
    logo: `${SITE_URL}/images/logo/pgr-logo-2026-horizontal-navy.png`,
    image: `${SITE_URL}/Lauren-and-Samantha-Oval.webp`,
    telephone: '+1-312-944-8900',
    email: EMAIL_INFO,
    address: {
      '@type': 'PostalAddress',
      streetAddress: BUSINESS_INFO.address,
      addressLocality: BUSINESS_INFO.city,
      addressRegion: BUSINESS_INFO.state,
      postalCode: BUSINESS_INFO.zip,
      addressCountry: 'US',
    },
    geo: {
      '@type': 'GeoCoordinates',
      latitude: 41.9103,
      longitude: -87.6390,
    },
    areaServed: {
      '@type': 'City',
      name: 'Chicago',
      sameAs: 'https://en.wikipedia.org/wiki/Chicago',
    },
    priceRange: '$$$',
    openingHoursSpecification: {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
      opens: '09:00',
      closes: '18:00',
    },
    sameAs: [
      'https://www.instagram.com/portergoldberg/',
      'https://www.linkedin.com/company/porter-goldberg-residential/',
    ],
    parentOrganization: {
      '@type': 'RealEstateAgent',
      name: 'Jameson Sotheby\'s International Realty',
      url: 'https://www.jamesonsir.com/',
    },
    employee: agents?.length
      ? agents.map((agent) => ({
          '@type': 'RealEstateAgent',
          name: agent.name,
          jobTitle: 'Broker',
          email: agent.email,
          telephone: agent.phone,
          image: agent.photo?.asset?.url,
          description: agent.biography?.summary || `${agent.name} is a Chicago real estate broker at PorterGoldberg Residential`,
          url: `${SITE_URL}/about-us`,
          knowsAbout: [
            'Real Estate',
            'Chicago Real Estate',
            'Luxury Homes',
            'Residential Real Estate',
            'Property Sales',
            'Buyer Representation',
            'Seller Representation',
          ],
          worksFor: {
            '@type': 'Organization',
            name: 'PorterGoldberg Residential',
          },
        }))
      : [
          {
            '@type': 'RealEstateAgent',
            name: 'Samantha Porter',
            jobTitle: 'Broker',
            email: 'samantha@portergoldberg.com',
            telephone: '+1-312-944-8900',
            url: `${SITE_URL}/about-us`,
            knowsAbout: [
              'Real Estate',
              'Chicago Real Estate',
              'Luxury Homes',
              'Residential Real Estate',
              'Property Sales',
            ],
            worksFor: {
              '@type': 'Organization',
              name: 'PorterGoldberg Residential',
            },
          },
          {
            '@type': 'RealEstateAgent',
            name: 'Lauren Goldberg',
            jobTitle: 'Broker',
            email: 'lauren@portergoldberg.com',
            telephone: '+1-773-576-0053',
            url: `${SITE_URL}/about-us`,
            knowsAbout: [
              'Real Estate',
              'Chicago Real Estate',
              'Luxury Homes',
              'Residential Real Estate',
              'Property Sales',
            ],
            worksFor: {
              '@type': 'Organization',
              name: 'PorterGoldberg Residential',
            },
          },
        ],
  }

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
    />
  )
}

export function WebsiteJsonLd() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'PorterGoldberg Residential',
    url: SITE_URL,
    description: 'Chicago real estate expertise for buying, selling, and building homes.',
    publisher: {
      '@type': 'Organization',
      name: 'PorterGoldberg Residential',
      logo: {
        '@type': 'ImageObject',
        url: `${SITE_URL}/images/logo/pgr-logo-2026-horizontal-navy.png`,
      },
    },
  }

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
    />
  )
}

type FAQItem = {
  question: string
  answer: string
}

export function FAQJsonLd({ faqs }: { faqs: FAQItem[] }) {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  }

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
    />
  )
}

export function EventsJsonLd({ events }: { events: EventItem[] }) {
  const eventSchemas = events.map((event) => ({
    '@type': 'Event',
    name: event.title,
    description: toPlainText(event.description),
    startDate: event.date,
    endDate: event.endDate || event.date,
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: event.location
      ? 'https://schema.org/OfflineEventAttendanceMode'
      : 'https://schema.org/OnlineEventAttendanceMode',
    location: event.location
      ? {
          '@type': 'Place',
          name: event.location,
          address: {
            '@type': 'PostalAddress',
            addressLocality: 'Chicago',
            addressRegion: 'IL',
          },
        }
      : {
          '@type': 'VirtualLocation',
          url: event.registrationUrl || `${SITE_URL}/events`,
        },
    organizer: {
      '@type': 'Organization',
      name: BUSINESS_INFO.name,
      url: SITE_URL,
    },
    image: event.image?.asset?.url,
  }))

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': eventSchemas,
  }

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
    />
  )
}

type BreadcrumbItem = {
  name: string
  item: string
}

export function BreadcrumbJsonLd({ items }: { items: BreadcrumbItem[] }) {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((crumb, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: crumb.name,
      item: crumb.item,
    })),
  }

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
    />
  )
}
