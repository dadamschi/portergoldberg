import Link from 'next/link'
import { logout } from '@/app/client/login/actions'

const TOOL_LINKS = [
  { href: '/client/listings', label: 'Listings' },
  { href: '/client/bulk-email', label: 'Bulk email' },
  { href: '/client/newsletter-builder', label: 'Newsletter builder' },
  { href: '/client/review-links', label: 'Review links' },
  { href: '/client/seller-questionnaire-link', label: 'Seller questionnaire link' },
  { href: '/client/testimonials', label: 'Testimonials' },
] as const

/** Navigation shared by the internal /client tools (all behind the shared password). */
export function ClientToolsNav() {
  return (
    <nav className="pg-le-nav" aria-label="Internal tools">
      <ul className="pg-le-nav-links">
        {TOOL_LINKS.map((link) => (
          <li key={link.href}>
            <Link href={link.href}>{link.label}</Link>
          </li>
        ))}
      </ul>
      <form action={logout}>
        <button type="submit" className="pg-le-nav-logout">
          Log out
        </button>
      </form>
    </nav>
  )
}
