import type { MetadataRoute } from 'next'
import { client } from '@/lib/client'
import { SITEMAP_QUERY } from '@/lib/queries'
import { SITE_URL } from '@/lib/constants'
import { propertyPath, unitPath } from '@/lib/inventory'

// Revalidate sitemap once a day
export const revalidate = 86400

type SitemapData = {
  listings: string | null
  events: string | null
  latestNewsletter: string | null
  newsletters: { slug: string; publishedAt: string; _updatedAt: string }[]
  /** Developments and standalone listings: /inventory/<slug> */
  properties: { slug: string; _updatedAt: string }[]
  /** Units: /inventory/<developmentSlug>/<slug> */
  units: { developmentSlug: string; slug: string; _updatedAt: string }[]
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = SITE_URL

  // Static pages
  const staticPages = [
    { route: '', priority: 1, changeFrequency: 'daily' as const },
    { route: '/about-us', priority: 0.8, changeFrequency: 'monthly' as const },
    { route: '/buying', priority: 0.9, changeFrequency: 'weekly' as const },
    { route: '/selling', priority: 0.9, changeFrequency: 'weekly' as const },
    { route: '/inventory', priority: 0.95, changeFrequency: 'daily' as const },
    { route: '/halcyon-development', priority: 0.85, changeFrequency: 'weekly' as const },
    { route: '/testimonials', priority: 0.7, changeFrequency: 'daily' as const },
    { route: '/events', priority: 0.8, changeFrequency: 'weekly' as const },
    { route: '/newsletters', priority: 0.7, changeFrequency: 'weekly' as const },
    { route: '/press', priority: 0.7, changeFrequency: 'monthly' as const },
    { route: '/contact', priority: 0.7, changeFrequency: 'monthly' as const },
    { route: '/client-resources', priority: 0.6, changeFrequency: 'monthly' as const },
    { route: '/vendors', priority: 0.6, changeFrequency: 'monthly' as const },
    { route: '/privacy', priority: 0.3, changeFrequency: 'yearly' as const },
    { route: '/terms', priority: 0.3, changeFrequency: 'yearly' as const },

    { route: '/school-guidance', priority: 0.6, changeFrequency: 'monthly' as const },
    { route: '/selling/our-process', priority: 0.8, changeFrequency: 'weekly' as const },
    { route: '/selling/property-prep', priority: 0.8, changeFrequency: 'weekly' as const },
    { route: '/selling/staging-services', priority: 0.8, changeFrequency: 'weekly' as const },
    { route: '/halcyon-development/newsletters', priority: 0.5, changeFrequency: 'monthly' as const },]

  const staticEntries = staticPages.map(({ route, priority, changeFrequency }) => ({
    url: `${baseUrl}${route}`,
    lastModified: new Date(),
    changeFrequency,
    priority,
  }))

  // No catch: if Sanity fails, ISR keeps serving the last good sitemap instead of a partial one.
  const dynamicData = await client.fetch<SitemapData>(SITEMAP_QUERY)

  // Update lastModified for dynamic pages
  if (dynamicData.listings) {
    const inventoryEntry = staticEntries.find(e => e.url.endsWith('/inventory'))
    if (inventoryEntry) inventoryEntry.lastModified = new Date(dynamicData.listings)
  }

  if (dynamicData.events) {
    const eventsEntry = staticEntries.find(e => e.url.endsWith('/events'))
    if (eventsEntry) eventsEntry.lastModified = new Date(dynamicData.events)
  }

  if (dynamicData.latestNewsletter) {
    const newslettersEntry = staticEntries.find(e => e.url.endsWith('/newsletters'))
    if (newslettersEntry) newslettersEntry.lastModified = new Date(dynamicData.latestNewsletter)
  }

  // Add individual newsletter pages to sitemap
  const newsletterEntries: MetadataRoute.Sitemap = dynamicData.newsletters.map((newsletter) => ({
    url: `${baseUrl}/newsletters/${newsletter.slug}`,
    lastModified: new Date(newsletter._updatedAt),
    changeFrequency: 'monthly' as const,
    priority: 0.6,
  }))

  // Property pages: developments, standalone listings, and units under their development
  const propertyEntries: MetadataRoute.Sitemap = dynamicData.properties.map((property) => ({
    url: `${baseUrl}${propertyPath(property.slug)}`,
    lastModified: new Date(property._updatedAt),
    changeFrequency: 'weekly' as const,
    priority: 0.85,
  }))

  const unitEntries: MetadataRoute.Sitemap = dynamicData.units.map((unit) => ({
    url: `${baseUrl}${unitPath(unit.developmentSlug, unit.slug)}`,
    lastModified: new Date(unit._updatedAt),
    changeFrequency: 'weekly' as const,
    priority: 0.8,
  }))

  return [...staticEntries, ...propertyEntries, ...unitEntries, ...newsletterEntries]
}
