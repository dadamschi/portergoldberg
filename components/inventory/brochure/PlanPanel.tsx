import type { ReactNode } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { ImageLightbox } from '@/components/ImageLightbox'
import type { PlanUnit } from './plan-data'

type PlanPanelProps = {
  unit: PlanUnit
  /** Unit tabs, rendered above the unit details (development page only). */
  tabs?: ReactNode
  /** id of the selected tab, when there are tabs. */
  tabId?: string
}

/**
 * A unit's floor plan: title, status, Rooms & Dimensions grouped by level (Roof Deck last) on the left,
 * the plan image (zoomable) or PDF on the right. No hooks: renders on the server (unit pages) and inside
 * the client tab viewer (development page).
 */
export function PlanPanel({ unit, tabs, tabId }: PlanPanelProps) {
  const panelProps = tabId ? { role: 'tabpanel', 'aria-labelledby': tabId } : {}

  return (
    <div className="pg-bro-plans">
      <div className="pg-bro-plans-info">
        {tabs}
        <div id="pg-bro-plan-panel" {...panelProps}>
          <h3 className="pg-bro-plans-title">
            {unit.title}
            <em className={`pg-bro-status pg-bro-status--${unit.statusType}`}>{unit.statusLabel}</em>
          </h3>
          {unit.sub && <p className="pg-bro-plans-sub">{unit.sub}</p>}
          {unit.levels.length > 0 ? (
            <table className="pg-bro-dims">
              <caption className="sr-only">{unit.title} rooms and dimensions by level</caption>
              {unit.levels.map((group) => (
                <tbody key={group.level}>
                  <tr className="pg-bro-dims-level">
                    <th scope="colgroup" colSpan={2}>
                      {group.level}
                    </th>
                  </tr>
                  {group.rooms.map((room) => (
                    <tr key={room.key}>
                      <th scope="row">
                        {room.name}
                        {room.features && <small>{room.features}</small>}
                      </th>
                      <td>
                        {room.dims}
                        {room.sqft && <small>{room.sqft}</small>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          ) : (
            <p className="pg-bro-note">Room dimensions will be listed here once the floor plan is final.</p>
          )}
          {unit.href && (
            <Link href={unit.href} className="pg-bro-textlink">
              View {unit.title} →
            </Link>
          )}
        </div>
      </div>

      <div className="pg-bro-plans-figure">
        {unit.plan ? (
          <figure className="pg-bro-plan">
            <ImageLightbox src={unit.plan.zoomSrc} alt={unit.plan.alt}>
              {unit.plan.width && unit.plan.height ? (
                <Image
                  key={unit.plan.src}
                  src={unit.plan.src}
                  alt={unit.plan.alt}
                  width={unit.plan.width}
                  height={unit.plan.height}
                  sizes="(max-width: 860px) 100vw, 740px"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={unit.plan.src} src={unit.plan.src} alt={unit.plan.alt} />
              )}
              <span className="pg-bro-plan-zoom">Enlarge</span>
            </ImageLightbox>
          </figure>
        ) : unit.pdf ? (
          <a href={unit.pdf.href} target="_blank" rel="noopener noreferrer" className="pg-bro-pdf">
            <span className="pg-bro-pdf-title">View the {unit.title} floor plan</span>
            <span className="pg-bro-pdf-meta">{unit.pdf.meta} · opens in a new tab</span>
          </a>
        ) : (
          <div className="pg-bro-plan pg-bro-plan--empty">Floor plan coming soon</div>
        )}
        <p className="pg-bro-note">
          Room dimensions are approximate and for marketing purposes only. Depicted floor plans are an
          artist’s impression.
        </p>
      </div>
    </div>
  )
}
