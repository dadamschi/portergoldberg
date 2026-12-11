import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import {
  CLIENT_TOOLS_COOKIE,
  CLIENT_TOOLS_LOGIN_PATH,
  isProtectedApi,
  isProtectedPage,
  verifySessionToken,
} from '@/lib/auth/client-tools'

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl

  // Internal tools (/client/*, /internal/* and their APIs) sit behind the shared password.
  const pageProtected = isProtectedPage(pathname)
  const apiProtected = isProtectedApi(pathname)
  if (pageProtected || apiProtected) {
    const authenticated = await verifySessionToken(request.cookies.get(CLIENT_TOOLS_COOKIE)?.value)
    if (!authenticated) {
      if (apiProtected) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
      }
      const loginUrl = new URL(CLIENT_TOOLS_LOGIN_PATH, request.url)
      loginUrl.searchParams.set('next', `${pathname}${search}`)
      return NextResponse.redirect(loginUrl)
    }
  }

  // Create new request headers with pathname for server components
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-url', request.url)
  requestHeaders.set('x-pathname', pathname)

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  })

  // Security headers (these go on the response to the client)
  response.headers.set('X-Content-Type-Options', 'nosniff')
  response.headers.set('X-Frame-Options', 'SAMEORIGIN')
  response.headers.set('X-XSS-Protection', '1; mode=block')
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  if (pageProtected || apiProtected) {
    response.headers.set('Cache-Control', 'private, no-store')
  }

  return response
}

export const config = {
  // Run on all routes except Next.js internals and actual static files
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
