import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { BreadcrumbJsonLd, ContactBanner, RealEstateListingJsonLd } from '@/components'
import { ListingGallery, type ListingGalleryItem } from '@/components/ListingGallery'
import { client } from '@/lib/client'
import { SITE_URL } from '@/lib/constants'
import { parseVideoUrl, STATUS_TYPE_LABELS } from '@/lib/listing-editor'
import { createMetadata } from '@/lib/metadata'
import { LISTING_DETAIL_BY_SLUG_QUERY, LISTING_DETAIL_SLUGS_QUERY } from '@/lib/queries'
import { textToMoney } from '@/lib/utils/text'
import { addUtmParams } from '@/lib/utils/utm'
import type { ListingDetail, ListingGalleryImage } from '@/types'

export const revalidate = 86400

type Props = {
  params: Promise<{ slug: string }>
}

const getListing = cache(async (slug: string): Promise<ListingDetail | null> => {
  return client.fetch<ListingDetail | null>(LISTING_DETAIL_BY_SLUG_QUERY, { slug })
})

export async function generateStaticParams() {
  const rows = await client.fetch<{ slug: string }[]>(LISTING_DETAIL_SLUGS_QUERY)
  return rows.map((row) => ({ slug: row.slug }))
}

function formatPrice(price: string | undefined): string {
  if (!price) return 'Inquire for pricing'
  if (price.includes('–') || price.includes(' - ')) return price
  return textToMoney(price) ?? 'Inquire for pricing'
}

/** Dollar amount for structured data; only when the price is unambiguous. */
function plainDollarAmount(price: string | undefined): number | undefined {
  if (!price || /[–-]/.test(price.replace(/^\$/, ''))) return undefined
  const value = parseFloat(price.replace(/[^\d.]/g, ''))
  return Number.isFinite(value) && value >= 10000 ? value : undefined
}

function statusText(listing: ListingDetail): string {
  return listing.status || STATUS_TYPE_LABELS[listing.statusType]
}

function toGalleryItems(images: ListingGalleryImage[] | undefined): ListingGalleryItem[] {
  return (images ?? []).map((img) => {
    if (!img.asset) throw new Error('Gallery image is missing its asset')
    if (!img.alt) throw new Error(`Gallery image ${img._key} is missing alt text`)
    const dims = img.asset.metadata?.dimensions
    return {
      key: img._key,
      url: img.asset.url,
      alt: img.alt,
      width: dims?.width ?? 1600,
      height: dims?.height ?? 1200,
    }
  })
}

function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const listing = await getListing(slug)
  if (!listing) return { title: 'Listing Not Found', robots: 'noindex, nofollow' }

  const place = [listing.address, listing.neighborhood].filter(Boolean).join(', ')
  const facts = [
    listing.beds && `${listing.beds} bed`,
    listing.baths && `${listing.baths} bath`,
    listing.sqft && `${listing.sqft} sq ft`,
  ]
    .filter(Boolean)
    .join(', ')
  const overview = listing.detailPage?.overview?.show ? listing.detailPage.overview.description : undefined
  const description =
    (overview ? paragraphs(overview)[0] : undefined) ??
    `${place} - ${statusText(listing)}${facts ? `. ${facts}` : ''}. Presented by PorterGoldberg Residential.`

  const path = `/inventory/${listing.slug}`
  const ogImage = listing.image?.asset?.url
  return createMetadata({
    title: `${place} | Chicago Real Estate`,
    description: description.length > 300 ? `${description.slice(0, 297)}...` : description,
    path,
    openGraph: {
      title: place,
      description,
      url: `${SITE_URL}${path}`,
      type: 'website',
      images: ogImage
        ? [{ url: `${ogImage}?w=1200&h=630&fit=crop&auto=format`, width: 1200, height: 630, alt: listing.image?.alt || place }]
        : undefined,
    },
  })
}

export default async function ListingDetailPage({ params }: Props) {
  const { slug } = await params
  const listing = await getListing(slug)
  if (!listing) notFound()

  const dp = listing.detailPage ?? {}
  const place = [listing.address, listing.neighborhood].filter(Boolean).join(', ')
  const pageUrl = `${SITE_URL}/inventory/${listing.slug}`
  const amenities = [
    listing.beds ? `${listing.beds} Bed${listing.beds !== '1' ? 's' : ''}` : null,
    listing.baths ? `${listing.baths} Bath${listing.baths !== '1' ? 's' : ''}` : null,
    listing.units && listing.units >= 2 ? `${listing.units} Units` : null,
    listing.sqft ? `${listing.sqft} ft²` : null,
  ].filter((v): v is string => v !== null)

  const galleryItems = toGalleryItems(listing.gallery)
  const floorPlanItems = toGalleryItems(dp.floorPlans?.images)
  const overview = dp.overview?.show && dp.overview.description ? paragraphs(dp.overview.description) : []
  const features = dp.features?.show ? (dp.features.items ?? []).filter(Boolean) : []
  const video = dp.video?.show && dp.video.url ? parseVideoUrl(dp.video.url) : null
  if (dp.video?.show && dp.video.url && !video) {
    throw new Error(`Listing ${listing._id} has an unsupported video URL`)
  }
  const showGallery = dp.gallery?.show === true && galleryItems.length > 0
  const showFloorPlans = dp.floorPlans?.show === true && floorPlanItems.length > 0
  const showBrochure = dp.brochure?.show === true && Boolean(listing.brochureUrl)
  const showContact = dp.contact?.show === true

  const jsonLdImages = [
    listing.image?.asset?.url,
    ...galleryItems.map((g) => g.url),
  ].filter((u): u is string => Boolean(u))

  return (
    <>
      <BreadcrumbJsonLd
        items={[
          { name: 'Home', item: SITE_URL },
          { name: 'Properties', item: `${SITE_URL}/inventory` },
          { name: listing.address, item: pageUrl },
        ]}
      />
      <RealEstateListingJsonLd
        name={place}
        url={pageUrl}
        description={overview[0]}
        images={jsonLdImages}
        street={listing.address}
        locality={listing.city || 'Chicago'}
        beds={listing.beds}
        baths={listing.baths}
        floorSizeSqft={listing.sqft}
        priceUsd={plainDollarAmount(listing.price)}
      />

      <article className="pg-ld">
        <header className="pg-ld-hero">
          <div className="pg-ld-hero-media">
            {listing.image?.asset?.url ? (
              <Image
                src={listing.image.asset.url}
                alt={listing.image.alt || `${place} - ${statusText(listing)}`}
                fill
                priority
                sizes="(max-width: 768px) 100vw, 1200px"
                style={{ objectFit: 'cover' }}
              />
            ) : (
              <div className="pg-listing-placeholder">
                <span>Photos Coming Soon</span>
              </div>
            )}
          </div>
          <div className="pg-ld-hero-info">
            <nav aria-label="Breadcrumb" className="pg-ld-crumbs">
              <Link href="/">Home</Link> / <Link href="/inventory">Properties</Link>
            </nav>
            <span className={`pg-listing-status pg-ld-status pg-listing-status--${listing.statusType === 'sold' ? 'sold' : listing.statusType === 'coming' ? 'coming' : 'active'}`}>
              {statusText(listing)}
            </span>
            <h1 className="pg-ld-title">{listing.address}</h1>
            <p className="pg-ld-sub">
              {[listing.neighborhood, listing.city || 'Chicago'].filter(Boolean).join(', ')}
            </p>
            <p className="pg-ld-price">{formatPrice(listing.price)}</p>
            {amenities.length > 0 && <p className="pg-ld-amenities">{amenities.join(' | ')}</p>}
          </div>
        </header>

        <div className="pg-ld-body">
          {overview.length > 0 && (
            <section className="pg-ld-section" aria-labelledby="ld-overview">
              <h2 id="ld-overview">Overview</h2>
              {overview.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </section>
          )}

          {features.length > 0 && (
            <section className="pg-ld-section" aria-labelledby="ld-features">
              <h2 id="ld-features">Features</h2>
              <ul className="pg-ld-features">
                {features.map((f, i) => (
                  <li key={`${i}-${f}`}>{f}</li>
                ))}
              </ul>
            </section>
          )}

          {showGallery && (
            <section className="pg-ld-section" aria-labelledby="ld-gallery">
              <h2 id="ld-gallery">Gallery</h2>
              <ListingGallery items={galleryItems} label="Gallery" />
            </section>
          )}

          {showFloorPlans && (
            <section className="pg-ld-section" aria-labelledby="ld-floorplans">
              <h2 id="ld-floorplans">Floor Plans</h2>
              <ListingGallery items={floorPlanItems} label="Floor plans" />
            </section>
          )}

          {video && (
            <section className="pg-ld-section" aria-labelledby="ld-video">
              <h2 id="ld-video">Video</h2>
              <div className="pg-ld-video">
                <iframe
                  src={video.embedUrl}
                  title={`Video tour of ${listing.address}`}
                  loading="lazy"
                  allow="fullscreen; picture-in-picture"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              </div>
            </section>
          )}

          {showBrochure && listing.brochureUrl && (
            <section className="pg-ld-section" aria-labelledby="ld-brochure">
              <h2 id="ld-brochure">Brochure</h2>
              <a
                href={addUtmParams(listing.brochureUrl, { campaign: 'listing-brochure' })}
                target="_blank"
                rel="noopener noreferrer"
                className="pg-contact-submit pg-ld-brochure"
              >
                View Brochure
              </a>
            </section>
          )}
        </div>

        {showContact && (
          <ContactBanner
            title={`Interested in ${listing.address}?`}
            cta="Reach Out"
            openContactForm
            contactMessage={`I'm interested in the property at ${listing.address}${listing.neighborhood ? ` ${listing.neighborhood}` : ''}.`}
          />
        )}
      </article>
    </>
  )
}
