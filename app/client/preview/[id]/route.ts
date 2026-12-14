import { draftMode } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { requireClientToolsSession } from '@/lib/auth/require-session'
import { getDraftsClient } from '@/lib/sanity/fetch-client'
import { PREVIEW_TARGET_QUERY } from '@/lib/queries'
import { propertyPath, standaloneListingPath, unitPath } from '@/lib/inventory'
import type { PreviewTarget } from '@/types'

/**
 * HubSpot `website_preview_url`: /client/preview/<sanityId>. Stable (no secret, no slug), so the link
 * keeps working after the slug is set or a draft is regenerated.
 *
 * Middleware gates /client/* with the internal-tools password. This handler checks the session again,
 * reads the document in the drafts perspective, turns on draft mode and redirects to its page.
 * The redirect target is computed from the document, never taken from the request.
 */

export const dynamic = 'force-dynamic'

// Published ids only: no dots, so `drafts.*`, `versions.*` and private dotted ids are rejected.
const PUBLISHED_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/

type Params = { params: Promise<{ id: string }> }

export async function GET(request: Request, { params }: Params) {
  await requireClientToolsSession()

  // The login form's server-action redirect (and any client-side navigation) fetches this URL on
  // the server as an RSC request and follows our redirect there, so the draft-mode cookie would
  // never reach the browser. A non-RSC answer makes Next fall back to a real browser navigation.
  if (request.headers.get('rsc') === '1') {
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'private, no-store' } })
  }

  const { id } = await params
  if (!PUBLISHED_ID.test(id)) notFound()

  const target = await getDraftsClient().fetch<PreviewTarget | null>(PREVIEW_TARGET_QUERY, { id })
  if (!target) notFound()

  const path = pagePath(target)
  if (path instanceof Response) return path

  ;(await draftMode()).enable()
  redirect(path)
}

function pagePath(target: PreviewTarget): string | Response {
  if (!target.slug) {
    return missing(`${target._type} ${target._id} has no slug yet, so it has no page to preview.`)
  }
  if (target._type === 'listing' && target.hasParent) {
    if (!target.parentSlug) {
      return missing(`Unit ${target._id} belongs to a development with no slug (or one that no longer exists).`)
    }
    return unitPath(target.parentSlug, target.slug)
  }
  if (target._type === 'listing') {
    const path = standaloneListingPath(target)
    if (!path) return missing(`Listing ${target._id} has no listing type (SFH or condo), so it has no page to preview.`)
    return path
  }
  return propertyPath(target.slug)
}

function missing(message: string): Response {
  return new Response(message, {
    status: 409,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' },
  })
}
