import { BreadcrumbJsonLd } from '@/components'
import { ContentTemplate } from '@/components/contentTemplate'
import { Flipbook } from '@/components/Flipbook'
import { getFlipbook, getFlipbookOgImage } from '@/lib/flipbook'
import { createMetadata } from '@/lib/metadata'
import type { Metadata } from 'next'

export const revalidate = 86400

export async function generateMetadata(): Promise<Metadata> {
  const flipbook = await getFlipbook('buyer-book')
  return createMetadata({
    title: "PorterGoldberg Buyer's Book | Chicago Home Buying Guide",
    description: "Flip through the PorterGoldberg Buyer's Book: our step-by-step guide to buying a home in Chicago, from consultation to closing.",
    path: '/buyer-book',
    openGraph: {
      title: "PorterGoldberg Buyer's Book | Chicago Home Buying Guide",
      description: "Flip through the PorterGoldberg Buyer's Book: our step-by-step guide to buying a home in Chicago, from consultation to closing.",
      images: [getFlipbookOgImage(flipbook)],
    },
  })
}

export default async function Page() {
  const flipbook = await getFlipbook('buyer-book')

  return (
    <>
      <BreadcrumbJsonLd
        items={[
          { name: 'Home', item: 'https://www.portergoldberg.com' },
          { name: 'Buying a Home in Chicago', item: 'https://www.portergoldberg.com/buying' },
          { name: "Buyer's Book", item: 'https://www.portergoldberg.com/buyer-book' },
        ]}
      />
      <ContentTemplate title="The PorterGoldberg Buyer's Book" heroData={{ heroIntro: 'Our step-by-step guide to buying a home in Chicago, from your first consultation to closing day and beyond.' }}>
        <section className="pg-buy-flipbook">
          <Flipbook pages={flipbook.pages} pdfUrl={flipbook.pdfUrl} title={flipbook.title} />
        </section>
      </ContentTemplate>
    </>
  )
}
