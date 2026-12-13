import type { FinishPackage } from '@/types'

type BuildingFeaturesProps = {
  amenities?: string[] | null
  finishPackages?: FinishPackage[] | null
}

/** Shared amenities and finish packages. Owned by the development; units show the same data. */
export function BuildingFeatures({ amenities, finishPackages }: BuildingFeaturesProps) {
  const amenityList = amenities?.filter(Boolean) ?? []
  const packages = finishPackages?.filter((pkg) => pkg.items && pkg.items.length > 0) ?? []
  if (amenityList.length === 0 && packages.length === 0) return null

  return (
    <div className={`pg-features${amenityList.length > 0 && packages.length > 0 ? '' : ' pg-features--single'}`}>
      {amenityList.length > 0 && (
        <div className="pg-features-amenities">
          <h3 className="pg-property-h3">Amenities</h3>
          <ul className="pg-check-list">
            {amenityList.map((amenity) => (
              <li key={amenity}>{amenity}</li>
            ))}
          </ul>
        </div>
      )}
      {packages.length > 0 && (
        <div className="pg-features-finishes">
          <h3 className="pg-property-h3">Finishes</h3>
          <div className="pg-finish-grid">
            {packages.map((pkg) => (
              <div key={pkg._key} className="pg-finish-card">
                <h4>{pkg.title}</h4>
                <ul>
                  {pkg.items?.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
