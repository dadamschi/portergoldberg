import { isProtectedApi, isProtectedPage } from '@/lib/auth/client-tools'

/**
 * Property subdomains ("paths now, subdomains later").
 * Off unless PROPERTY_SUBDOMAINS_ENABLED=true. When on, <slug>.<PROPERTY_SUBDOMAIN_HOST>
 * (default portergoldberg.com) serves /properties/<slug>, and /brochure serves its flip book.
 * Every other path (assets, /_next/image, /api, other pages) passes through unchanged.
 */
export type PropertySubdomainConfig = { enabled: boolean; host: string }

export function propertySubdomainConfigFromEnv(): PropertySubdomainConfig {
  return {
    enabled: process.env.PROPERTY_SUBDOMAINS_ENABLED === 'true',
    host: process.env.PROPERTY_SUBDOMAIN_HOST ?? 'portergoldberg.com',
  }
}

const RESERVED_SUBDOMAINS = new Set(['www', 'studio', 'api', 'app', 'mail', 'preview', 'staging'])
const PROPERTY_SUBDOMAIN_PATHS = new Set(['/', '/brochure'])

/** Returns the rewrite path for a property subdomain request, or null to leave the request alone. */
export function propertySubdomainRewrite(
  hostHeader: string | null,
  pathname: string,
  config: PropertySubdomainConfig
): string | null {
  if (!config.enabled || !hostHeader) return null
  const host = hostHeader.split(':')[0].toLowerCase()
  const suffix = `.${config.host}`
  if (!host.endsWith(suffix)) return null
  const subdomain = host.slice(0, -suffix.length)
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(subdomain) || RESERVED_SUBDOMAINS.has(subdomain)) return null
  if (!PROPERTY_SUBDOMAIN_PATHS.has(pathname)) return null
  const rewritten = `/properties/${subdomain}${pathname === '/' ? '' : pathname}`
  // Rewrites only ever target public property pages; a rewrite must never reach an internal tool.
  if (isProtectedPage(rewritten) || isProtectedApi(rewritten)) {
    throw new Error(`Property subdomain rewrite produced a protected path: ${rewritten}`)
  }
  return rewritten
}
