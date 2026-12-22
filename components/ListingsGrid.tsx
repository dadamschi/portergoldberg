import type { DevelopmentCardData, Listing } from '@/types'
import { ListingCard } from './ListingCard'
import { DevelopmentCard } from './inventory/DevelopmentCard'

type ListingsGridProps = {
  listings: Listing[]
  /** One card per development, shown before the listings. Units are never passed as listings. */
  developments?: DevelopmentCardData[]
  maxItems?: number
}

function getGridClass(count: number) {
  if (count % 4 === 0) {
    return 'pg-listings-grid pg-listings-grid--4col'
  }
  return 'pg-listings-grid pg-listings-grid--3col'
}

type GridItem =
  | { kind: 'development'; development: DevelopmentCardData }
  | { kind: 'listing'; listing: Listing }

export function ListingsGrid({ listings, developments = [], maxItems }: ListingsGridProps) {
  const items: GridItem[] = [
    ...developments.map((development) => ({ kind: 'development' as const, development })),
    ...listings.map((listing) => ({ kind: 'listing' as const, listing })),
  ]
  const displayed = maxItems ? items.slice(0, maxItems) : items

  return (
    <div className={getGridClass(displayed.length)}>
      {displayed.map((item) =>
        item.kind === 'development' ? (
          <DevelopmentCard key={item.development._id} development={item.development} />
        ) : (
          <ListingCard key={item.listing._id} listing={item.listing} />
        )
      )}
    </div>
  )
}
