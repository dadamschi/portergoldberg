'use client'

import { usePathname } from 'next/navigation'

/**
 * Shown on every page while draft mode is on (rendered by app/layout.tsx only in draft mode).
 * A plain <a>, not <Link>: a prefetch of the exit route would end the preview.
 */
export function DraftModeBanner() {
  const pathname = usePathname()
  const exitHref = `/client/preview/exit?next=${encodeURIComponent(pathname)}`

  return (
    <div className="pg-draft-banner" role="status">
      <span className="pg-draft-banner-dot" aria-hidden="true" />
      <span className="pg-draft-banner-text">Previewing unpublished changes</span>
      <span className="pg-draft-banner-sep" aria-hidden="true">·</span>
      <a href={exitHref} className="pg-draft-banner-exit">
        Exit preview
      </a>
    </div>
  )
}
