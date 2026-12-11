import type { Metadata } from 'next'
import { verifyUnsubscribeToken } from '@/lib/unsubscribe'
import { UnsubscribeConfirm } from '@/components/UnsubscribeConfirm'
import { EMAIL_INFO } from '@/lib/constants'

export const metadata: Metadata = {
  title: 'Unsubscribe',
  description: 'Unsubscribe from the PorterGoldberg Residential newsletter.',
  robots: 'noindex, nofollow',
}

// Token-specific page: never cache or prerender
export const dynamic = 'force-dynamic'

type Props = {
  searchParams: Promise<{ token?: string | string[] }>
}

export default async function UnsubscribePage({ searchParams }: Props) {
  const { token } = await searchParams
  const email = typeof token === 'string' ? verifyUnsubscribeToken(token) : null

  return (
    <main className="pg-page pg-submit-review-page">
      <section className="pg-page-hero">
        <h1>Unsubscribe</h1>
      </section>

      <section className="pg-submit-review-section">
        <div className="pg-submit-review-inner">
          {email && typeof token === 'string' ? (
            <UnsubscribeConfirm token={token} email={email} />
          ) : (
            <p>
              This unsubscribe link is invalid or incomplete. Please use the link from your most
              recent email, or email <a href={`mailto:${EMAIL_INFO}`}>{EMAIL_INFO}</a> and we will
              remove you.
            </p>
          )}
        </div>
      </section>
    </main>
  )
}
