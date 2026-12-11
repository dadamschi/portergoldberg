import { client } from '@/lib/client'
import { ALL_NEWSLETTERS_ADMIN_QUERY } from '@/lib/queries'
import { clientToolsUnauthorizedResponse } from '@/lib/auth/require-session'

export async function GET() {
  const unauthorized = await clientToolsUnauthorizedResponse()
  if (unauthorized) return unauthorized

  const newsletters = await client.fetch(ALL_NEWSLETTERS_ADMIN_QUERY)
  return Response.json(newsletters)
}
