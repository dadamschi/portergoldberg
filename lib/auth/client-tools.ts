/**
 * Shared-password protection for internal tools.
 *
 * Uses only Web Crypto so it runs in Edge middleware and in Node server actions.
 * The session cookie value is `<expiryMs>.<hexHmacSha256(expiryMs)>`.
 */

export const CLIENT_TOOLS_COOKIE = 'pg_client_tools'
export const CLIENT_TOOLS_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30

const encoder = new TextEncoder()

export function getClientToolsPassword(): string {
  const value = process.env.CLIENT_TOOLS_PASSWORD
  if (!value) throw new Error('CLIENT_TOOLS_PASSWORD is not configured')
  return value
}

export function getClientToolsSessionSecret(): string {
  const value = process.env.CLIENT_TOOLS_SESSION_SECRET
  if (!value) throw new Error('CLIENT_TOOLS_SESSION_SECRET is not configured')
  return value
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function hmacHex(message: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(message)))
}

/** Constant-time string comparison (length is not secret for our fixed-size digests). */
export function timingSafeEqual(a: string, b: string): boolean {
  const aBytes = encoder.encode(a)
  const bBytes = encoder.encode(b)
  let diff = aBytes.length ^ bBytes.length
  const length = Math.max(aBytes.length, bBytes.length)
  for (let i = 0; i < length; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0)
  }
  return diff === 0
}

/** Compares two passwords by hashing both first so length differences leak nothing. */
export async function passwordMatches(candidate: string, expected: string): Promise<boolean> {
  const secret = getClientToolsSessionSecret()
  const [a, b] = await Promise.all([hmacHex(candidate, secret), hmacHex(expected, secret)])
  return timingSafeEqual(a, b)
}

export async function createSessionToken(): Promise<string> {
  const expiresAt = String(Date.now() + CLIENT_TOOLS_SESSION_MAX_AGE_SECONDS * 1000)
  const signature = await hmacHex(expiresAt, getClientToolsSessionSecret())
  return `${expiresAt}.${signature}`
}

export async function verifySessionToken(token: string | undefined): Promise<boolean> {
  // Config must exist whenever a protected route is hit, even for anonymous requests.
  const secret = getClientToolsSessionSecret()
  getClientToolsPassword()
  if (!token) return false
  const [expiresAt, signature, ...rest] = token.split('.')
  if (!expiresAt || !signature || rest.length > 0) return false
  if (!/^\d+$/.test(expiresAt)) return false
  if (Number(expiresAt) <= Date.now()) return false
  const expected = await hmacHex(expiresAt, secret)
  return timingSafeEqual(signature, expected)
}

/** Only allow same-site relative redirect targets. */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) {
    return '/client/listings'
  }
  return next
}

const PROTECTED_PAGE_PREFIXES = [
  '/client/bulk-email',
  '/client/newsletter-builder',
  '/client/newsletter-preview',
  '/client/review-links',
  '/client/seller-questionnaire-link',
  '/client/section-header-preview',
  '/client/testimonials',
  '/client/listings',
  '/internal',
]

const PROTECTED_API_PREFIXES = [
  '/api/email-templates',
  '/api/send-test-email',
  '/api/send-bulk-email',
  '/api/hubspot',
  '/api/search-contacts',
  '/api/search-deals',
  '/api/newsletters',
  '/api/listings',
]

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`)
}

export function isProtectedPage(pathname: string): boolean {
  if (pathname === '/client' || pathname === '/client/') return true
  return PROTECTED_PAGE_PREFIXES.some((p) => matchesPrefix(pathname, p))
}

export function isProtectedApi(pathname: string): boolean {
  return PROTECTED_API_PREFIXES.some((p) => matchesPrefix(pathname, p))
}
