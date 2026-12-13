/**
 * `Authorization: Bearer <CRON_SECRET>` check for the cron route. Both sides are hashed to equal-length
 * digests and compared with crypto.timingSafeEqual, so neither the value nor its length leaks through timing.
 */

import { createHash, timingSafeEqual } from 'node:crypto'

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest()
}

export function bearerMatches(authorizationHeader: string | null, secret: string): boolean {
  if (secret.length < 16) throw new Error('CRON_SECRET must be at least 16 characters')
  const presented = authorizationHeader?.startsWith('Bearer ') ? authorizationHeader.slice('Bearer '.length) : ''
  // Always compare (even for a missing header) so every request does the same work.
  const matches = timingSafeEqual(digest(presented), digest(secret))
  return matches && presented.length > 0
}
