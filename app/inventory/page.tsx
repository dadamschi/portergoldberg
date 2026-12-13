import { ContactBanner } from '@/components'
import { ListingsGrid } from '@/components/ListingsGrid'
import { client } from '@/lib/client'
import { ALL_LISTINGS_QUERY } from '@/lib/queries'
import { addUtmParams } from '@/lib/utils/utm'
import type { DevelopmentCardData, Listing } from '@/types'
import { ContentTemplate } from '@/components/contentTemplate'
import { createMetadata } from '@/lib/metadata'
import { summarizeUnits } from '@/lib/inventory'

type InventoryData = {
  available: Listing[],
  sold: Listing[],
  developments: DevelopmentCardData[]
}

export const metadata = createMetadata({
    title: 'Chicago Real Estate Listings & Inventory',
    description: 'Explore PorterGoldberg current listings and recently sold properties in Chicago',
    path: '/inventory',
  })

// No catch: on a Sanity error ISR keeps serving the last good page instead of caching an empty one.
async function getInventoryData(): Promise<InventoryData> {
  return client.fetch<InventoryData>(ALL_LISTINGS_QUERY)
}

export default async function InventoryPage() {
  const { available, sold, developments } = await getInventoryData()
  // Sold-out developments drop off the inventory grid; the sold grid stays curated by soldOrder.
  const currentDevelopments = developments.filter((development) => !summarizeUnits(development.units).soldOut)
  const title = 'Properties'
  const heroData = {
    heroHeadline: 'Explore our current listings and recently sold properties in Chicago',
  }

  return (
    <ContentTemplate
      title={title}
      heroData={heroData}
    >
        <div>
          <h2>Inventory</h2>
          <ListingsGrid listings={available} developments={currentDevelopments} maxItems={6} />
        </div>

          <ContactBanner
            title="Have questions about our available or upcoming listings?"
            cta="Reach Out"
            openContactForm
            contactMessage="I have questions about your available or upcoming listings."
          />

        <div>
          <h2 id="sold">Sold</h2>
          <a
            href={addUtmParams("https://www.sothebysrealty.com/jamesonsir/eng/sold/int/775-a-df19010717111012533-agentid", { campaign: 'sold-listings' })}
            target="_blank"
            rel="noopener noreferrer"
            className="pg-listings-more-link"
          >
            See more sold properties →
          </a>
          <ListingsGrid listings={sold} maxItems={12} />
        </div>
      </ContentTemplate>
  )
}
