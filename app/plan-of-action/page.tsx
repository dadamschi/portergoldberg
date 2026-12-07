import { BreadcrumbJsonLd } from '@/components'
import { ContentTemplate } from '@/components/contentTemplate'
import { Flipbook } from '@/components/Flipbook'
import { SellingSectionNav } from '@/components/SellingSectionNav'
import { getFlipbook, getFlipbookOgImage } from '@/lib/flipbook'
import { createMetadata } from '@/lib/metadata'
import type { Metadata } from 'next'

export const revalidate = 86400

export async function generateMetadata(): Promise<Metadata> {
  const flipbook = await getFlipbook('plan-of-action')
  return createMetadata({
    title: 'PorterGoldberg Plan of Action | Chicago Home Selling & Marketing',
    description: 'Flip through the PorterGoldberg Plan of Action: how we market your Chicago home with brochures, socials, e-blasts and off-market exposure.',
    path: '/plan-of-action',
    openGraph: {
      title: 'PorterGoldberg Plan of Action | Chicago Home Selling & Marketing',
      description: 'Flip through the PorterGoldberg Plan of Action: how we market your Chicago home with brochures, socials, e-blasts and off-market exposure.',
      images: [getFlipbookOgImage(flipbook)],
    },
  })
}

export default async function Page() {
  const flipbook = await getFlipbook('plan-of-action')

  return (
    <>
      <BreadcrumbJsonLd
        items={[
          { name: 'Home', item: 'https://www.portergoldberg.com' },
          { name: 'Sell Your Home', item: 'https://www.portergoldberg.com/selling' },
          { name: 'Plan of Action', item: 'https://www.portergoldberg.com/plan-of-action' },
        ]}
      />
      <ContentTemplate title="The PorterGoldberg Plan of Action" heroData={{ heroIntro: 'How we market your Chicago home: brochures, social media, e-blasts, and off-market opportunities.' }}>
        <SellingSectionNav currentSection="plan of action" />
        <section className="pg-buy-flipbook">
          <Flipbook pages={flipbook.pages} pdfUrl={flipbook.pdfUrl} title={flipbook.title} />
        </section>
      </ContentTemplate>
    </>
  )
}
