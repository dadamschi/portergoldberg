import { cookies } from 'next/headers'
import { CLIENT_TOOLS_COOKIE, verifySessionToken } from '@/lib/auth/client-tools'

/** Defense in depth for server actions and route handlers (middleware is the primary gate). */
export async function requireClientToolsSession(): Promise<void> {
  const store = await cookies()
  const ok = await verifySessionToken(store.get(CLIENT_TOOLS_COOKIE)?.value)
  if (!ok) throw new Error('Not authenticated')
}
