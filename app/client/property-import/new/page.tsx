import type { Metadata } from 'next'
import Link from 'next/link'
import { ClientToolsNav } from '@/components/ClientToolsNav'
import PropertyImportForm from '@/components/property-import/PropertyImportForm'
import { uploadsConfigured } from '@/lib/brochure/blob'
import { siteDataset } from '@/lib/brochure/sanity'

// Render per request, like the other import pages: the dataset and upload settings are read at
// runtime, and Preview builds have no NEXT_PUBLIC_SANITY_DATASET.
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'New Property | Property Import | PorterGoldberg',
  robots: 'noindex, nofollow',
}

export default function NewPropertyPage() {
  return (
    <>
      <ClientToolsNav />
      <main className="pg-pi">
        <p className="pg-pi-breadcrumb">
          <Link href="/client/property-import">Property import</Link> / New property
        </p>
        <div className="pg-pi-header">
          <h1>New property</h1>
          <span className="pg-pi-dataset">Sanity dataset: {siteDataset()}</span>
        </div>
        <PropertyImportForm mode="new" uploadsReady={uploadsConfigured()} />
      </main>
    </>
  )
}
