import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ClientToolsNav } from '@/components/ClientToolsNav'
import PropertyImportForm from '@/components/property-import/PropertyImportForm'
import ReviewPanel from '@/components/property-import/ReviewPanel'
import { UnitEditsProvider } from '@/components/property-import/UnitEdits'
import UnitTable from '@/components/property-import/UnitTable'
import { uploadsConfigured } from '@/lib/brochure/blob'
import { loadPropertyReview } from '@/lib/brochure/review'
import { sanityClient, siteDataset } from '@/lib/brochure/sanity'
import { SLUG_PATTERN } from '@/lib/brochure/settings'

export const metadata: Metadata = {
  title: 'Property Import | PorterGoldberg',
  robots: 'noindex, nofollow',
}

export const dynamic = 'force-dynamic'

const chicagoTime = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' })

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ imported?: string }> }

export default async function PropertyImportDetailPage({ params, searchParams }: Props) {
  const { slug } = await params
  const { imported } = await searchParams
  if (!SLUG_PATTERN.test(slug)) notFound()
  const dataset = siteDataset()
  const review = await loadPropertyReview(sanityClient(dataset), slug)
  if (!review) notFound()

  return (
    <>
      <ClientToolsNav />
      <main className="pg-pi">
        <p className="pg-pi-breadcrumb">
          <Link href="/client/property-import">Property import</Link> / {review.address ?? slug}
        </p>
        <div className="pg-pi-header">
          <h1>{review.address ?? slug}</h1>
          <span className="pg-pi-dataset">Sanity dataset: {dataset}</span>
        </div>
        {imported === '1' && (
          <p className="pg-pi-message" role="status">
            Imported. Review the changes and the preview, then publish.
          </p>
        )}
        {review.lastImport && (
          <p className="pg-pi-help">
            Last import: {review.lastImport.fileName}
            {review.lastImport.renderingsFileName && ` and ${review.lastImport.renderingsFileName}`}, {chicagoTime(review.lastImport.importedAt)}
          </p>
        )}
        <UnitEditsProvider>
          <ReviewPanel
            slug={slug}
            name={review.address ?? slug}
            developmentId={review.developmentId}
            state={review.state}
            unpublishedLabel={review.unpublishedAt ? chicagoTime(review.unpublishedAt) : null}
            pending={review.pending}
            notes={review.notes}
            units={review.units.map(({ id, unitNumber }) => ({ id, unitNumber }))}
          />
          {review.state !== 'not imported' && <UnitTable slug={slug} units={review.units} defaultStatus={review.settings.unitStatus} />}
        </UnitEditsProvider>
        <section className="pg-pi-section" aria-labelledby="pg-pi-reimport-heading">
          <h2 id="pg-pi-reimport-heading">Settings and re-import</h2>
          <p className="pg-pi-help">
            Upload a new version of the brochure for <strong>{review.address ?? slug}</strong> (/inventory/{slug}). Prices, statuses, MLS numbers and replaced floor plans are kept.
          </p>
          <PropertyImportForm
            mode="update"
            settings={review.settings}
            name={review.address ?? slug}
            lastRenderings={review.lastImport?.renderingsFileName ?? null}
            uploadsReady={uploadsConfigured()}
          />
        </section>
      </main>
    </>
  )
}
