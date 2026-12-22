import type { Metadata } from 'next'
import Image from 'next/image'
import { cache } from 'react'
import type { PortableTextBlock } from '@portabletext/types'
import { client } from '@/lib/client'
import { HALCYON_LISTINGS_QUERY, HALCYON_PAGE_QUERY } from '@/lib/queries'
import { addUtmParams } from '@/lib/utils/utm'
import type { DevelopmentCardData, HalcyonPageData, Listing } from '@/types'
import { ListingCard } from '@/components/ListingCard'
import { DevelopmentCard } from '@/components/inventory/DevelopmentCard'
import { summarizeUnits } from '@/lib/inventory'
import { ContentTemplate } from '@/components'
import { PortableTextClient } from '@/components/PortableTextClient'

type HalcyonData = {
  available: Listing[]
  sold: Listing[]
  developments: DevelopmentCardData[]
}

type SizedImage = {
  url: string
  width: number
  height: number
}

type HalcyonPage = {
  title: string
  heroLogo: SizedImage
  heroHeadline: string
  aboutHeadline: string
  aboutImage: SizedImage
  aboutImageAlt: string
  aboutContent: PortableTextBlock[]
  quoteText: string
  quoteAttribution: string
  aerialImage: SizedImage
  videoUrl: string
  partnerWebsite: string
}

function requireText(value: string | null | undefined, field: string): string {
  if (!value || !value.trim()) {
    throw new Error(`Halcyon page (Sanity doc "halcyonPage"): "${field}" is empty`)
  }
  return value
}

function requireImage(image: HalcyonPageData['heroLogo'], field: string): SizedImage {
  const dimensions = image?.asset?.metadata?.dimensions
  if (!image?.asset?.url || !dimensions) {
    throw new Error(`Halcyon page (Sanity doc "halcyonPage"): image "${field}" is missing`)
  }
  return { url: image.asset.url, width: dimensions.width, height: dimensions.height }
}

const getHalcyonPage = cache(async (): Promise<HalcyonPage> => {
  const data = await client.fetch<HalcyonPageData | null>(HALCYON_PAGE_QUERY)
  if (!data) {
    throw new Error('Halcyon page: Sanity doc "halcyonPage" not found')
  }
  if (!data.aboutContent || data.aboutContent.length === 0) {
    throw new Error('Halcyon page (Sanity doc "halcyonPage"): "aboutContent" is empty')
  }
  return {
    title: requireText(data.title, 'title'),
    heroLogo: requireImage(data.heroLogo, 'heroLogo'),
    heroHeadline: requireText(data.heroHeadline, 'heroHeadline'),
    aboutHeadline: requireText(data.aboutHeadline, 'aboutHeadline'),
    aboutImage: requireImage(data.aboutImage, 'aboutImage'),
    aboutImageAlt: requireText(data.aboutImage?.alt, 'aboutImage.alt'),
    aboutContent: data.aboutContent,
    quoteText: requireText(data.quote?.text, 'quote.text'),
    quoteAttribution: requireText(data.quote?.attribution, 'quote.attribution'),
    aerialImage: requireImage(data.aerialImage, 'aerialImage'),
    videoUrl: requireText(data.videoUrl, 'videoUrl'),
    partnerWebsite: requireText(data.partnerWebsite, 'partnerWebsite'),
  }
})

export async function generateMetadata(): Promise<Metadata> {
  const page = await getHalcyonPage()
  return {
    title: page.title,
    description: page.heroHeadline,
  }
}

async function getHalcyonListings(): Promise<HalcyonData> {
  const data = await client.fetch<HalcyonData>(HALCYON_LISTINGS_QUERY)
  return data
}

export default async function HalcyonDevelopmentPage() {
  const [page, { available, sold, developments }] = await Promise.all([getHalcyonPage(), getHalcyonListings()])
  // One card per development: sold-out buildings move to Sold Projects.
  const soldOutDevelopments = developments.filter((development) => summarizeUnits(development.units).soldOut)
  const currentDevelopments = developments.filter((development) => !soldOutDevelopments.includes(development))

  const heroData = {
    heroHeadline: page.heroHeadline,
    heroImage: {
      src: page.heroLogo.url,
      alt: page.title,
      width: page.heroLogo.width,
      height: page.heroLogo.height,
      priority: true,
      // next/image does not optimise SVGs (dangerouslyAllowSVG stays off), so serve them as-is
      unoptimized: new URL(page.heroLogo.url).pathname.endsWith('.svg'),
    },
  }

  const partnerHost = new URL(page.partnerWebsite).hostname.replace(/^www\./, '')

  return (
    <ContentTemplate
      title={page.title}
      heroClassName="pg-halcyon-hero"
      heroData={heroData}
    >
      <h1 className="pg-visually-hidden">Halcyon Development Group</h1>

      {/* About Section */}
      <section className="pg-halcyon-about">
        <div className="pg-halcyon-about-inner">
          <div className="pg-halcyon-about-image">
            <Image
              src={page.aboutImage.url}
              alt={page.aboutImageAlt}
              title="Halcyon Group Shot"
              width={page.aboutImage.width}
              height={page.aboutImage.height}
              sizes="(max-width: 480px) 480px, 853px"
              priority
              className="pg-halcyon-group-photo"
            />
          </div>
          <div className="pg-halcyon-about-text">
            <h2>{page.aboutHeadline}</h2>

            <PortableTextClient value={page.aboutContent} />

            <blockquote className="pg-halcyon-quote">
              <p>{page.quoteText}</p>
              <cite>— {page.quoteAttribution}</cite>
            </blockquote>

            <p>
              To learn more about {page.title}, please visit
              <br />
              <a href={addUtmParams(page.partnerWebsite, { campaign: 'halcyon-partnership' })} target="_blank" rel="noopener noreferrer">
                {partnerHost}
              </a>
            </p>
          </div>
        </div>
      </section>

      {/* Media Row: Birdseye Image + Video */}
      <section className="pg-halcyon-media-row">
        <div className="pg-halcyon-media-image">
          <Image
            src={page.aerialImage.url}
            alt={`${page.title} aerial view`}
            width={page.aerialImage.width}
            height={page.aerialImage.height}
            className="pg-halcyon-aerial"
          />
        </div>
        <div className="pg-halcyon-media-video">
          <iframe
            src={page.videoUrl}
            title="HALCYON 'Give shape to hopes and dreams'"
            frameBorder="0"
            allow="autoplay; fullscreen; picture-in-picture"
            allowFullScreen
          />
        </div>
      </section>


      {(available.length > 0 || currentDevelopments.length > 0) && (
        <section className="pg-halcyon-projects">
          <h2>Available & Coming Soon</h2>
          <div className="pg-halcyon-listings-grid">
            {currentDevelopments.map((development) => (
              <DevelopmentCard key={development._id} development={development} />
            ))}
            {available.map((listing) => (
              <ListingCard key={listing._id} listing={listing} />
            ))}
          </div>
        </section>
      )}

      {(sold.length > 0 || soldOutDevelopments.length > 0) && (
        <section className="pg-halcyon-projects">
          <h2>Sold Projects</h2>
          <div className="pg-halcyon-listings-grid">
            {soldOutDevelopments.map((development) => (
              <DevelopmentCard key={development._id} development={development} />
            ))}
            {sold.map((listing) => (
              <ListingCard key={listing._id} listing={listing} />
            ))}
          </div>
        </section>
      )}
    </ContentTemplate>
  )
}
