import type { Metadata } from 'next'
import { ClientToolsNav } from '@/components/ClientToolsNav'
import { SellerQuestionnaireLinkBuilder } from '@/components/SellerQuestionnaireLinkBuilder'

export const metadata: Metadata = {
  title: 'Seller Questionnaire Link | PorterGoldberg',
  robots: 'noindex, nofollow',
}

export default function SellerQuestionnaireLinkPage() {
  return (
    <main className="pg-sq-page">
      <ClientToolsNav />
      <section className="pg-sq-hero">
        <p className="pg-sq-eyebrow">Internal</p>
        <h1>Seller Questionnaire Link</h1>
        <p>Build a prefilled link to text or email to a seller.</p>
      </section>
      <div className="pg-sq-shell">
        <div className="pg-sq-card">
          <SellerQuestionnaireLinkBuilder />
        </div>
      </div>
    </main>
  )
}
