import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

/**
 * Property subdomains ("paths now, subdomains later").
 * Off unless PROPERTY_SUBDOMAINS_ENABLED=true. When on, <slug>.<PROPERTY_SUBDOMAIN_HOST>
 * (default portergoldberg.com) serves /properties/<slug>, and /brochure serves its flip book.
 * Every other path (assets, /_next/image, /api, other pages) passes through unchanged.
 */
const PROPERTY_SUBDOMAINS_ENABLED = process.env.PROPERTY_SUBDOMAINS_ENABLED === 'true'
const PROPERTY_SUBDOMAIN_HOST = process.env.PROPERTY_SUBDOMAIN_HOST ?? 'portergoldberg.com'
const RESERVED_SUBDOMAINS = new Set(['www', 'studio', 'api', 'app', 'mail', 'preview', 'staging'])
const PROPERTY_SUBDOMAIN_PATHS = new Set(['/', '/brochure'])

/** Returns the rewrite path for a property subdomain request, or null to leave the request alone. */
function propertySubdomainRewrite(hostHeader: string | null, pathname: string): string | null {
  if (!PROPERTY_SUBDOMAINS_ENABLED || !hostHeader) return null
  const host = hostHeader.split(':')[0].toLowerCase()
  const suffix = `.${PROPERTY_SUBDOMAIN_HOST}`
  if (!host.endsWith(suffix)) return null
  const subdomain = host.slice(0, -suffix.length)
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(subdomain) || RESERVED_SUBDOMAINS.has(subdomain)) return null
  if (!PROPERTY_SUBDOMAIN_PATHS.has(pathname)) return null
  return `/properties/${subdomain}${pathname === '/' ? '' : pathname}`
}

export function middleware(request: NextRequest) {
  // Create new request headers with pathname for server components
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-url', request.url)
  requestHeaders.set('x-pathname', request.nextUrl.pathname)

  const rewritePath = propertySubdomainRewrite(request.headers.get('host'), request.nextUrl.pathname)
  let response: NextResponse
  if (rewritePath) {
    const url = request.nextUrl.clone()
    url.pathname = rewritePath
    requestHeaders.set('x-pathname', rewritePath)
    response = NextResponse.rewrite(url, { request: { headers: requestHeaders } })
  } else {
    response = NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    })
  }

  // Security headers (these go on the response to the client)
  response.headers.set('X-Content-Type-Options', 'nosniff')
  response.headers.set('X-Frame-Options', 'SAMEORIGIN')
  response.headers.set('X-XSS-Protection', '1; mode=block')
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')

  return response
}

export const config = {
  // Run on all routes except Next.js internals and actual static files
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
