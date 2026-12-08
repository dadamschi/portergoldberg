import type { Metadata } from 'next'
import { SellerQuestionnaireForm } from '@/components/SellerQuestionnaireForm'
import { isAgentKey } from '@/lib/seller-questionnaire'

export const metadata: Metadata = {
  title: 'Seller’s Questionnaire',
  description: 'Tell us about your home so we can market it well.',
  robots: 'noindex, nofollow',
}

type PageProps = {
  searchParams: Promise<{ agent?: string | string[]; address?: string | string[]; unit?: string | string[] }>
}

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? ''
  return value ?? ''
}

export default async function SellerQuestionnairePage({ searchParams }: PageProps) {
  const params = await searchParams
  const agentParam = firstParam(params.agent).toLowerCase()
  const agent = isAgentKey(agentParam) ? agentParam : null
  const address = firstParam(params.address).slice(0, 200)
  const unit = firstParam(params.unit).slice(0, 40)

  return (
    <main className="pg-sq-page">
      <section className="pg-sq-hero">
        <p className="pg-sq-eyebrow">PorterGoldberg Residential</p>
        <h1>Seller’s Questionnaire</h1>
        <p>
          The more we know about your home, the better we can market it. Approximate answers are fine — skip anything
          that doesn’t apply. Your progress is saved on this device as you go.
        </p>
      </section>
      <SellerQuestionnaireForm initialAgent={agent} initialAddress={address} initialUnit={unit} />
    </main>
  )
}
