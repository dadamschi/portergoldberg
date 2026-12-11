import type { Metadata } from 'next'
import { safeNextPath } from '@/lib/auth/client-tools'
import { LoginForm } from './LoginForm'

export const metadata: Metadata = {
  title: 'Log in | PorterGoldberg',
  robots: 'noindex, nofollow',
}

type Props = {
  searchParams: Promise<{ next?: string }>
}

export default async function ClientLoginPage({ searchParams }: Props) {
  const { next } = await searchParams

  return (
    <main className="pg-page">
      <section className="pg-page-hero">
        <h1>Internal Tools</h1>
        <p>Enter the shared password to continue.</p>
      </section>
      <section className="pg-le-login">
        <LoginForm next={safeNextPath(next)} />
      </section>
    </main>
  )
}
