import '@/styles/globals.css'
import type { Metadata, Viewport } from 'next'
import { Suspense } from 'react'
import Script from 'next/script'
import { Nav, Footer, ConnectForm, NewsletterToast } from '@/components'
import { LocalBusinessJsonLd, WebsiteJsonLd } from '@/components/JsonLd'
import { NAV_ITEMS } from '@/lib/data'
import { client } from '@/lib/client'
import { AGENTS_QUERY, RECENT_NEWSLETTER_QUERY } from '@/lib/queries'
import type { Agent } from '@/types'
import { SITE_URL } from '@/lib/constants'
import { isDraftModeEnabled } from '@/lib/sanity/fetch-client'
import { DraftModeBanner } from '@/components/inventory/DraftModeBanner'

// Default revalidation for all pages (24 hours)
// Override in specific pages that need different values
export const revalidate = 86400

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
}

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'PorterGoldberg Residential | Chicago Real Estate Experts',
    template: '%s | PorterGoldberg Residential',
  },
  description: 'Samantha Porter & Lauren Goldberg — boutique Chicago real estate expertise for buying, selling, and building. Jameson Sotheby\'s International Realty.',
  keywords: ['Chicago real estate', 'Chicago realtor', 'luxury homes Chicago', 'Lincoln Park real estate', 'North Side Chicago homes', 'Jameson Sotheby\'s'],
  authors: [{ name: 'PorterGoldberg Residential' }],
  creator: 'PorterGoldberg Residential',
  publisher: 'PorterGoldberg Residential',
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: SITE_URL,
    siteName: 'PorterGoldberg Residential',
    title: 'PorterGoldberg Residential | Chicago Real Estate Experts',
    description: 'Samantha Porter & Lauren Goldberg — boutique Chicago real estate expertise for buying, selling, and building.',
    images: [
      {
        url: '/images/og-pgr-2026.png',
        width: 1200,
        height: 630,
        alt: 'PorterGoldberg Residential',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'PorterGoldberg Residential | Chicago Real Estate',
    description: 'Boutique Chicago real estate expertise for buying, selling, and building.',
    images: ['/images/og-pgr-2026.png'],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  alternates: {
    canonical: SITE_URL,
  },
  verification: {
    google: '5xjymRUSMxoa9ROBZMjOEvvMEWMyOgXeMEpjhn_oVAE',
  },
}

type RecentNewsletter = {
  _id: string
  title: string
  slug: { current: string }
  publishedAt: string
} | null

async function getAgents(): Promise<Agent[]> {
  return client.fetch<Agent[]>(AGENTS_QUERY)
}

async function getRecentNewsletter(): Promise<RecentNewsletter> {
  const cutoffDate = new Date(Date.now() - 36 * 60 * 60 * 1000).toISOString().split('T')[0]
  return client.fetch<RecentNewsletter>(RECENT_NEWSLETTER_QUERY, { cutoffDate })
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const [agents, recentNewsletter, isDraft] = await Promise.all([
    getAgents(),
    getRecentNewsletter(),
    // Always false while prerendering, so pages stay static. True only after /client/preview/[id].
    isDraftModeEnabled(),
  ])

  return (
    <html lang="en" data-scroll-behavior="smooth">
      <head>
        <LocalBusinessJsonLd agents={agents} />
        <WebsiteJsonLd />
      </head>
      <body>
        <div className="page-container">
          <Nav items={NAV_ITEMS} />
            {isDraft && <DraftModeBanner />}
            {children}
          <Footer agents={agents} />
        </div>
        <Suspense fallback={null}>
          <ConnectForm agents={agents} />
        </Suspense>

        {recentNewsletter && <NewsletterToast newsletter={recentNewsletter} />}

        {/* HubSpot Tracking Code (production only) */}
        {process.env.NODE_ENV === 'production' && (
          <Script
            id="hs-script-loader"
            src="https://js.hs-scripts.com/46095216.js"
            strategy="afterInteractive"
          />
        )}

        {/* Google Analytics (GA4)
            Property: PorterGoldberg Residential
            Owner: dadams.chi@gmail.com
            Created: May 2026
            Dashboard: analytics.google.com
        */}
        {process.env.NODE_ENV === 'production' && (
          <>
            <Script
              src="https://www.googletagmanager.com/gtag/js?id=G-JX5PSVD7FM"
              strategy="afterInteractive"
            />
            <Script id="google-analytics" strategy="afterInteractive">
              {`
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('js', new Date());
                gtag('config', 'G-JX5PSVD7FM');
              `}
            </Script>
          </>
        )}
      </body>
    </html>
  )
}
