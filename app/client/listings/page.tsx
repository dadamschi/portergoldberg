import type { Metadata } from 'next'
import Link from 'next/link'
import { ClientToolsNav } from '@/components/ClientToolsNav'
import { fetchListingRows } from '@/lib/listing-editor-server'
import { STATUS_TYPE_LABELS, STATUS_TYPES, type ListingStatusType } from '@/lib/listing-editor'
import { propertyPath } from '@/lib/property'
import { createListing } from './actions'

export const metadata: Metadata = {
  title: 'Listing Editor | PorterGoldberg',
  robots: 'noindex, nofollow',
}

export const dynamic = 'force-dynamic'

function statusLabel(value: string | null): string {
  const status = STATUS_TYPES.find((s): s is ListingStatusType => s === value)
  if (!status) throw new Error(`Listing has an invalid statusType: ${String(value)}`)
  return STATUS_TYPE_LABELS[status]
}

export default async function ListingsEditorPage() {
  const { rows, draftIds } = await fetchListingRows()

  return (
    <main className="pg-page">
      <ClientToolsNav />
      <section className="pg-page-hero">
        <h1>Listings</h1>
        <p>Edit listing details, photos and each listing&apos;s property website.</p>
      </section>

      <section className="pg-le-section">
        <div className="pg-le-container">
          <div className="pg-le-toolbar">
            <span className="pg-le-muted">{rows.length} listings</span>
            <form action={createListing}>
              <button type="submit" className="pg-contact-submit">
                New listing
              </button>
            </form>
          </div>

          <div className="pg-le-table-wrap">
            <table className="pg-le-table">
              <thead>
                <tr>
                  <th>Photo</th>
                  <th>Address</th>
                  <th>Status</th>
                  <th>Property website</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row._id}>
                    <td data-label="Photo">
                      {row.thumbUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={`${row.thumbUrl}?w=120&h=80&fit=crop&auto=format`}
                          alt=""
                          width={60}
                          height={40}
                          className="pg-le-thumb"
                        />
                      ) : (
                        <span className="pg-le-thumb pg-le-thumb--empty" aria-hidden="true" />
                      )}
                    </td>
                    <td data-label="Address">
                      <Link href={`/client/listings/${row._id}`} className="pg-le-row-link">
                        {row.address || '(no address)'}
                      </Link>
                      {row.neighborhood && <div className="pg-le-muted">{row.neighborhood}</div>}
                      {draftIds.has(row._id) && (
                        <div className="pg-le-badge pg-le-badge--warn">Unpublished Studio changes</div>
                      )}
                    </td>
                    <td data-label="Status">{statusLabel(row.statusType)}</td>
                    <td data-label="Property website">
                      {row.propertySiteEnabled ? (
                        <span className="pg-le-badge pg-le-badge--on">On</span>
                      ) : (
                        <span className="pg-le-badge">Off</span>
                      )}
                      {row.propertySiteEnabled && row.slug && (
                        <div>
                          <Link
                            href={propertyPath(row.slug)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="pg-le-row-link pg-le-small"
                          >
                            View property page
                          </Link>
                        </div>
                      )}
                    </td>
                    <td data-label="Updated">
                      {new Date(row._updatedAt).toLocaleDateString('en-US', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                        timeZone: 'America/Chicago',
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </main>
  )
}
