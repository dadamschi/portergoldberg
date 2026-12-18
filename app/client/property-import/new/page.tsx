import type { Metadata } from 'next'
import Link from 'next/link'
import { ClientToolsNav } from '@/components/ClientToolsNav'
import PropertyImportForm from '@/components/property-import/PropertyImportForm'
import { uploadsConfigured } from '@/lib/brochure/blob'
import { siteDataset } from '@/lib/brochure/sanity'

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
