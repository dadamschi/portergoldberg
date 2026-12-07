import { client } from '@/lib/client'
import { getFlipbook } from '@/lib/flipbook'
import { BUY_PAGE_QUERY } from '@/lib/queries'
import { Flipbook } from '@/components/Flipbook'
import { BuyingFAQ } from '@/components/BuyingFAQ'
import { BreadcrumbJsonLd } from '@/components'
import type { BuyPageData } from '@/types'
import { createMetadata } from '@/lib/metadata'
import { ContentTemplate } from '@/components'

export const metadata = createMetadata({
  title: 'Chicago Home Buying Guide | Expert Buyer Agents',
  description: 'Expert guide to buying a home in Chicago. Full-service buyer representation in Lincoln Park, Lakeview, Bucktown & North Side.',
  path: '/buying',
})

async function getBuyPageData(): Promise<BuyPageData | null> {
  const data = await client.fetch<BuyPageData>(BUY_PAGE_QUERY)
  return data
}

type BuyPageProps = {
  searchParams: Promise<{ showfaq?: string }>
}

export default async function BuyPage({ searchParams }: BuyPageProps) {
  const data = await getBuyPageData()
  const flipbook = await getFlipbook('buyer-book')
  const params = await searchParams
  const showFAQToUsers = params.showfaq === 'true'

  const templateData = {
    title: data?.title,
    heroHeadline: data?.headline,
  }

  if (!data) {
    return (
      <main className="pg-page">
        <section className="pg-page-hero">
          <h1>Buying</h1>
          <p>Content coming soon. Please add a Buy Page document in Sanity.</p>
        </section>
      </main>
    )
  }

  return (
    <>
      <BreadcrumbJsonLd
        items={[
          { name: 'Home', item: 'https://www.portergoldberg.com' },
          { name: 'Buying a Home in Chicago', item: 'https://www.portergoldberg.com/buying' },
        ]}
      />
      <ContentTemplate title={data.title} heroData={templateData}>
        <section className="pg-buy-flipbook">
          <Flipbook pages={flipbook.pages} pdfUrl={flipbook.pdfUrl} title={flipbook.title} />
        </section>
        <BuyingFAQ visibleToUsers={showFAQToUsers} />
      </ContentTemplate>
    </>
  )
}
