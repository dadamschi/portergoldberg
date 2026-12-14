import { draftMode } from 'next/headers'
import { redirect } from 'next/navigation'
import type { SanityClient } from '@sanity/client'
import { client } from '@/lib/client'
import { CLIENT_TOOLS_LOGIN_PATH } from '@/lib/auth/client-tools'
import { hasClientToolsSession } from '@/lib/auth/require-session'

/**
 * Draft preview for the property pages (components/inventory/AGENTS.md).
 *
 * `/client/preview/[id]` turns on Next's draft mode after checking the internal-tools session.
 * Pages then read through `getRequestClient()`, which only returns the drafts client while that
 * session is still valid. During static generation draft mode is always off, so pages stay static.
 */

export async function isDraftModeEnabled(): Promise<boolean> {
  return (await draftMode()).isEnabled
}

/**
 * Sanity client that sees drafts overlaid on published documents. `_id`s come back as published ids,
 * so `parentDevelopment._ref` joins work for draft units. Server-only: it carries the read token.
 */
export function getDraftsClient(): SanityClient {
  const token = process.env.SANITY_API_READ_TOKEN
  if (!token) throw new Error('SANITY_API_READ_TOKEN is not configured; draft preview needs it')
  return client.withConfig({ perspective: 'drafts', useCdn: false, stega: false, token })
}

/**
 * The client for one page request: published content normally, drafts in draft mode.
 * Draft mode without a valid session redirects to the login page, then back to `currentPath`.
 */
export async function getRequestClient(currentPath: string): Promise<SanityClient> {
  if (!(await isDraftModeEnabled())) return client
  if (!(await hasClientToolsSession())) {
    redirect(`${CLIENT_TOOLS_LOGIN_PATH}?next=${encodeURIComponent(currentPath)}`)
  }
  return getDraftsClient()
}
