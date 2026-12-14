import Link from 'next/link'
import type { Listing } from '@/types'
import { ListingsGrid } from '../ListingsGrid'

type ListingsProps = {
  listings: Listing[]
  isFeatured?: boolean
}

export function Listings({ listings, isFeatured }: ListingsProps) {
  return (
    <section className="pg-listings">
      {isFeatured && (
        <div className="pg-section-head" style={{ flexDirection: 'column', alignItems: 'center', gap: '2px', marginBottom: '2px', marginTop: '8px' }}>
          <h2 className="pg-section-title" style={{ marginBottom: 0, fontSize: '46px', fontWeight: 600, color: '#000' }}>
            Featured Listings
          </h2>
          <Link href="/inventory" className="pg-section-head-link">
            View All →
          </Link>
        </div>
      )}
      <ListingsGrid listings={listings} maxItems={6} />
    </section>
  )
}
