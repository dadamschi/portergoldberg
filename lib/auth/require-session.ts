import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { CLIENT_TOOLS_COOKIE, verifySessionToken } from '@/lib/auth/client-tools'

/** True when the request carries a valid internal-tools session cookie. Throws if auth is not configured. */
export async function hasClientToolsSession(): Promise<boolean> {
  const store = await cookies()
  return verifySessionToken(store.get(CLIENT_TOOLS_COOKIE)?.value)
}

/**
 * Defense in depth for server actions (middleware is the primary gate, but server actions can be
 * invoked from any URL).
 */
export async function requireClientToolsSession(): Promise<void> {
  if (!(await hasClientToolsSession())) throw new Error('Not authenticated')
}

/**
 * Defense in depth for internal API route handlers. Returns a 401 response to send back, or null
 * when the session is valid.
 */
export async function clientToolsUnauthorizedResponse(): Promise<NextResponse | null> {
  if (await hasClientToolsSession()) return null
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
}
