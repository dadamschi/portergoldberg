import type { Metadata } from 'next'
import { Hero, Listings, Testimonials } from '@/components'
import { HomeFAQ } from '@/components/HomeFAQ'
import { ClosingHighlights } from '@/components/home/ClosingHighlights'
import { client } from '@/lib/client'
import { HOME_PAGE_QUERY } from '@/lib/queries'
import { toPublicTestimonial } from '@/lib/testimonials/display-name'
import type { Listing, Testimonial, Agent, ClosingHighlight } from '@/types'
import type { PortableTextBlock } from '@portabletext/types'

export const metadata: Metadata = {
  title: 'Chicago Luxury Real Estate | PorterGoldberg Residential',
  description: 'Chicago luxury real estate experts. Boutique service for Lincoln Park, Lakeview & North Side. 44 years experience, $550M+ in sales.',
  alternates: {
    canonical: 'https://www.portergoldberg.com',
  },
}

// Revalidate every hour (or on-demand via webhook)
export const revalidate = 86400

type HomePageData = {
  settings: {
    hero?: { headline: string; subheadline: string }
    heroBio?: PortableTextBlock[]
  } | null
  listings: Listing[]
  closingHighlights: ClosingHighlight[]
  testimonials: Testimonial[]
  agents: Agent[]
}

// No catch: on a Sanity error ISR keeps serving the last good page instead of caching an empty one.
async function getHomePageData(): Promise<HomePageData> {
  return client.fetch<HomePageData>(HOME_PAGE_QUERY)
}

type HomePageProps = {
  searchParams: Promise<{ showfaq?: string; }>
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const data = await getHomePageData()
  const params = await searchParams

  // Use Sanity data if available, otherwise fall back to static data
  const featuredListings = [...data.listings].sort((a, b) => a.featuredOrder! - b.featuredOrder!);
  // The carousel is a client component: it gets initials, never the raw clientName.
  const testimonials = data.testimonials.map(toPublicTestimonial)
  const heroBio = data.settings?.heroBio

  // FAQ visibility: hidden by default, shown with ?showfaq=true
  const showFAQToUsers = params.showfaq === 'true'

  return (
    <>
      <Hero heroBio={heroBio} />
      <Listings listings={featuredListings} isFeatured />
      <ClosingHighlights items={data.closingHighlights} />
      <Testimonials testimonials={testimonials} />
      <HomeFAQ visibleToUsers={showFAQToUsers} />
    </>
  )
}
