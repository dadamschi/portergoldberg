import Link from 'next/link'
import { BreadcrumbJsonLd } from '@/components/JsonLd'
import { INVENTORY_PATH, absoluteUrl } from '@/lib/inventory'

type Crumb = { name: string; path: string }

type PropertyBreadcrumbsProps = {
  /** Crumbs after Home → Inventory, ending with the current page. */
  trail: Crumb[]
  tone?: 'dark' | 'light'
}

/** Visible breadcrumb plus the matching BreadcrumbList JSON-LD (Home → Inventory → …). */
export function PropertyBreadcrumbs({ trail, tone = 'dark' }: PropertyBreadcrumbsProps) {
  const crumbs: Crumb[] = [{ name: 'Home', path: '' }, { name: 'Inventory', path: INVENTORY_PATH }, ...trail]

  return (
    <>
      <BreadcrumbJsonLd items={crumbs.map((crumb) => ({ name: crumb.name, item: absoluteUrl(crumb.path) }))} />
      <nav aria-label="Breadcrumb" className={`pg-crumbs pg-crumbs--${tone}`}>
        <ol>
          {crumbs.map((crumb, index) => {
            const isLast = index === crumbs.length - 1
            return (
              <li key={crumb.path || 'home'}>
                {isLast ? (
                  <span aria-current="page">{crumb.name}</span>
                ) : (
                  <Link href={crumb.path || '/'}>{crumb.name}</Link>
                )}
              </li>
            )
          })}
        </ol>
      </nav>
    </>
  )
}
