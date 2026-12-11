/**
 * Signed unsubscribe links for bulk emails.
 *
 * Token format: base64url(email) + "." + base64url(HMAC-SHA256(secret, "unsubscribe:v1:" + email))
 * The email is normalised (trimmed, lowercased) before signing, so a token only works for the
 * address it was issued to and cannot be forged without UNSUBSCRIBE_TOKEN_SECRET.
 * Server-only: uses node:crypto and the secret.
 */

import { createHmac, timingSafeEqual } from 'crypto'
import { SITE_URL } from '@/lib/constants'

const TOKEN_PURPOSE = 'unsubscribe:v1:'
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function getSecret(): string {
  const secret = process.env.UNSUBSCRIBE_TOKEN_SECRET
  if (!secret) {
    throw new Error('UNSUBSCRIBE_TOKEN_SECRET environment variable not configured')
  }
  return secret
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

function sign(normalizedEmail: string): Buffer {
  return createHmac('sha256', getSecret()).update(`${TOKEN_PURPOSE}${normalizedEmail}`).digest()
}

export function createUnsubscribeToken(email: string): string {
  const normalized = normalizeEmail(email)
  if (!EMAIL_PATTERN.test(normalized)) {
    throw new Error(`Cannot create unsubscribe token for invalid email: "${email}"`)
  }
  return `${Buffer.from(normalized).toString('base64url')}.${sign(normalized).toString('base64url')}`
}

/**
 * Returns the email the token was issued for, or null if the token is malformed or forged.
 * Throws if the secret is not configured.
 */
export function verifyUnsubscribeToken(token: string): string | null {
  const parts = token.split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null
  }

  const email = Buffer.from(parts[0], 'base64url').toString('utf-8')
  if (!EMAIL_PATTERN.test(email) || email !== normalizeEmail(email)) {
    return null
  }

  const expected = sign(email)
  const provided = Buffer.from(parts[1], 'base64url')
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return null
  }

  return email
}

/** Confirmation page linked from the email body via {{unsubscribe_url}}. */
export function buildUnsubscribePageUrl(email: string): string {
  return `${SITE_URL}/unsubscribe?token=${createUnsubscribeToken(email)}`
}

/**
 * RFC 8058 one-click headers. Mail clients POST "List-Unsubscribe=One-Click" to the URL,
 * which /api/unsubscribe handles via the token query parameter.
 */
export function buildListUnsubscribeHeaders(email: string): Record<string, string> {
  return {
    'List-Unsubscribe': `<${SITE_URL}/api/unsubscribe?token=${createUnsubscribeToken(email)}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  }
}
