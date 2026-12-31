import type { Metadata } from 'next'
import Link from 'next/link'
import { ClientToolsNav } from '@/components/ClientToolsNav'
import { listProperties, type PropertySummary } from '@/lib/brochure/review'
import { sanityClient, siteDataset } from '@/lib/brochure/sanity'

export const metadata: Metadata = {
  title: 'Property Import | PorterGoldberg',
  robots: 'noindex, nofollow',
}

export const dynamic = 'force-dynamic'

const STATE_LABELS: Record<PropertySummary['state'], string> = {
  'not imported': 'No pages yet',
  'draft only': 'Draft, not on the website yet',
  published: 'On the website',
  'unpublished changes': 'On the website, with unpublished changes',
  'off the website': 'Off the website (drafts kept)',
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium' })

/** "8 units, 7 on the website" for a live property; just the count otherwise. */
function unitsLine(property: PropertySummary): string | null {
  const { total, live } = property.units
  if (total === 0) return null
  const count = total === 1 ? '1 unit' : `${total} units`
  const isLive = property.state === 'published' || property.state === 'unpublished changes'
  return isLive && live < total ? `${count}, ${live} on the website` : count
}

export default async function PropertyImportPage() {
  const dataset = siteDataset()
  const properties = await listProperties(sanityClient(dataset))
  return (
    <>
      <ClientToolsNav />
      <main className="pg-pi">
        <div className="pg-pi-header">
          <h1>Property import</h1>
          <span className="pg-pi-dataset">Sanity dataset: {dataset}</span>
        </div>
        <p className="pg-pi-help">Turn a developer&apos;s brochure PDF into the property pages under /inventory. Import, review the preview, then publish.</p>
        <Link href="/client/property-import/new" className="pg-pi-button">
          New property
        </Link>
        <section className="pg-pi-section" aria-labelledby="pg-pi-list-heading">
          <h2 id="pg-pi-list-heading">Developments</h2>
          {properties.length === 0 ? (
            <p className="pg-pi-help">No properties yet.</p>
          ) : (
            <ul className="pg-pi-list">
              {properties.map((property) => (
                <li key={property.slug}>
                  <Link href={`/client/property-import/${property.slug}`}>{property.address ?? property.slug}</Link>
                  <span className={`pg-pi-badge pg-pi-badge--state pg-pi-badge--${property.state.replaceAll(' ', '-')}`}>{STATE_LABELS[property.state]}</span>
                  <span className="pg-pi-list-meta">
                    {[`/inventory/${property.slug}`, unitsLine(property), property.lastImportAt && `brochure imported ${shortDate(property.lastImportAt)}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  )
}
