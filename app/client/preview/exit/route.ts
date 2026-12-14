import { draftMode } from 'next/headers'
import { redirect } from 'next/navigation'
import { safeNextPath } from '@/lib/auth/client-tools'

/** Leaves draft preview and returns to the page the banner was on (same-site paths only). */

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const next = new URL(request.url).searchParams.get('next')
  ;(await draftMode()).disable()
  redirect(safeNextPath(next))
}
