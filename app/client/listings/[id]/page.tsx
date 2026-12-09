import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ClientToolsNav } from '@/components/ClientToolsNav'
import { ListingEditorForm } from '@/components/listing-editor/ListingEditorForm'
import { fetchAgentOptions, fetchListingForEditor } from '@/lib/listing-editor-server'
import { SANITY_STUDIO_URL } from '@/lib/constants'
import { PROPERTY_FONT_VARIABLES } from '@/lib/property-fonts'

export const metadata: Metadata = {
  title: 'Edit Listing | PorterGoldberg',
  robots: 'noindex, nofollow',
}

export const dynamic = 'force-dynamic'

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<{ created?: string }>
}

export default async function EditListingPage({ params, searchParams }: Props) {
  const { id } = await params
  const { created } = await searchParams
  if (!/^[A-Za-z0-9_-]+$/.test(id)) notFound()
  const [result, agents] = await Promise.all([fetchListingForEditor(id), fetchAgentOptions()])
  if (!result) notFound()

  // Property fonts: the floor plan reader previews the public unit block.
  return (
    <main className={`pg-page ${PROPERTY_FONT_VARIABLES}`}>
      <ClientToolsNav />
      <section className="pg-page-hero">
        <h1>Edit Listing</h1>
        <p>{result.doc.values.address || 'Untitled listing'}</p>
      </section>

      <section className="pg-le-section">
        <div className="pg-le-container pg-le-container--wide">
          <p className="pg-le-row">
            <Link href="/client/listings" className="pg-le-row-link">
              &larr; All listings
            </Link>
            <a
              href={`${SANITY_STUDIO_URL}/intent/edit/id=${result.doc._id};type=listing`}
              target="_blank"
              rel="noopener noreferrer"
              className="pg-le-row-link pg-le-small"
            >
              Open in Sanity Studio
            </a>
          </p>
          {created === '1' && (
            <div className="pg-le-alert pg-le-alert--info" role="status">
              New listing created as <strong>Sold</strong> with no sold order and the property website off, so it does
              not appear anywhere on the public site yet. Set the real status when it is ready.
            </div>
          )}
          {result.hasDraft && (
            <div className="pg-le-alert pg-le-alert--warn" role="alert">
              Sanity Studio has <strong>unpublished changes</strong> for this listing. This form edits the published
              version, so publishing the Studio draft later will overwrite what you save here. Publish or discard the
              draft in Studio first.
            </div>
          )}
          <ListingEditorForm docId={result.doc._id} initial={result.doc} agents={agents} />
        </div>
      </section>
    </main>
  )
}
