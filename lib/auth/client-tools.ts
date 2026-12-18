/**
 * Shared-password protection for internal tools.
 *
 * Uses only Web Crypto so it runs in Edge middleware and in Node server actions.
 * The session cookie value is `<expiryMs>.<hexHmacSha256(expiryMs)>`.
 */

export const CLIENT_TOOLS_COOKIE = 'pg_client_tools'
export const CLIENT_TOOLS_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30
export const CLIENT_TOOLS_LOGIN_PATH = '/client/login'
export const CLIENT_TOOLS_HOME_PATH = '/client'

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

const SAFE_NEXT_BASE = 'https://next-path.invalid'

/**
 * Only allow same-site relative redirect targets. Anything else (absolute URLs, protocol-relative
 * `//host`, backslashes, whitespace/control characters that browsers strip) falls back to the
 * tools home page.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//')) return CLIENT_TOOLS_HOME_PATH
  if (/[\\\s\x00-\x1f\x7f]/.test(next)) return CLIENT_TOOLS_HOME_PATH
  const parsed = new URL(next, SAFE_NEXT_BASE)
  if (parsed.origin !== SAFE_NEXT_BASE) return CLIENT_TOOLS_HOME_PATH
  return `${parsed.pathname}${parsed.search}${parsed.hash}`
}

/** Everything under these prefixes needs the password, except the login page itself. */
const PROTECTED_PAGE_PREFIXES = ['/client', '/internal']

/** Internal API routes used by the /client tools. Each route also checks the session itself. */
const PROTECTED_API_PREFIXES = [
  '/api/email-templates',
  '/api/send-test-email',
  '/api/send-bulk-email',
  '/api/hubspot',
  '/api/search-contacts',
  '/api/search-deals',
  '/api/newsletters',
  '/api/review-links',
  '/api/property-import',
]

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`)
}

/**
 * Decodes percent-escapes, lowercases, collapses repeated slashes and drops trailing slashes so
 * lookalike spellings (`/%63lient`, `/Client/`, `//client`) are judged like the canonical path.
 * A path that cannot be decoded is treated as protected by the callers.
 */
function normalizePath(pathname: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null
  }
  const collapsed = decoded.toLowerCase().replace(/\/{2,}/g, '/')
  return collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : collapsed
}

export function isProtectedPage(pathname: string): boolean {
  const path = normalizePath(pathname)
  if (path === null) return true
  if (path === CLIENT_TOOLS_LOGIN_PATH) return false
  return PROTECTED_PAGE_PREFIXES.some((p) => matchesPrefix(path, p))
}

export function isProtectedApi(pathname: string): boolean {
  const path = normalizePath(pathname)
  if (path === null) return true
  return PROTECTED_API_PREFIXES.some((p) => matchesPrefix(path, p))
}
