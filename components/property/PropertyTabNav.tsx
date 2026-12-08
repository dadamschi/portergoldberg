'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import type { PropertyTab, PropertyTabId } from './PropertySections'

type PropertyTabNavProps = {
  title: string
  links: { id: string; label: string }[]
  tabs: PropertyTab[]
  brochureHref: string | null
}

const MOBILE_QUERY = '(max-width: 768px)'
const SITE_HEADER_HEIGHT = 80

/**
 * Sticky property nav.
 * Desktop: anchor links to each section of the long page.
 * Mobile: tabs; only the active tab's panel (`[data-tab-panel]`) is shown, so the page stays short.
 */
export function PropertyTabNav({ title, links, tabs, brochureHref }: PropertyTabNavProps) {
  const navRef = useRef<HTMLElement>(null)
  const firstTab = tabs[0]
  if (!firstTab) {
    throw new Error(`Property "${title}" has no sections to show`)
  }
  const [active, setActive] = useState<PropertyTabId>(firstTab.id)

  const tabForHash = useCallback(
    (hash: string): PropertyTab | undefined => {
      const id = hash.replace(/^#/, '')
      if (!id) return undefined
      if (id.startsWith('plan-')) return tabs.find((t) => t.id === 'homes')
      return tabs.find((t) => t.id === id || t.sections.includes(id))
    },
    [tabs]
  )

  const scrollToPanel = useCallback((targetId: string) => {
    const target = document.getElementById(targetId) ?? document.querySelector<HTMLElement>(`[data-tab-panel="${targetId}"]`)
    if (!target) return
    const navHeight = navRef.current?.offsetHeight ?? 0
    const top = target.getBoundingClientRect().top + window.scrollY - SITE_HEADER_HEIGHT - navHeight
    window.scrollTo({ top: Math.max(0, top) })
  }, [])

  // Show only the active panel (CSS applies this on mobile only).
  useEffect(() => {
    document.querySelectorAll<HTMLElement>('[data-tab-panel]').forEach((panel) => {
      if (panel.dataset.tabPanel === active) panel.setAttribute('data-active', '')
      else panel.removeAttribute('data-active')
    })
    // Keep the active chip visible in the horizontally scrolling tab strip.
    const chip = document.getElementById(`pg-prop-tab-${active}`)
    const strip = chip?.parentElement
    if (chip && strip && strip.scrollWidth > strip.clientWidth) {
      strip.scrollTo({ left: chip.offsetLeft - strip.offsetLeft - (strip.clientWidth - chip.offsetWidth) / 2 })
    }
  }, [active])

  // Deep links (#contact, #plan-2N, #features) open the matching tab.
  useEffect(() => {
    const fromHash = () => {
      const tab = tabForHash(window.location.hash)
      if (!tab) return
      setActive(tab.id)
      if (window.matchMedia(MOBILE_QUERY).matches) {
        const id = window.location.hash.slice(1)
        requestAnimationFrame(() => scrollToPanel(id))
      }
    }
    fromHash()
    window.addEventListener('hashchange', fromHash)
    return () => window.removeEventListener('hashchange', fromHash)
  }, [tabForHash, scrollToPanel])

  const selectTab = (id: PropertyTabId) => {
    setActive(id)
    window.history.replaceState(null, '', `#${id}`)
    requestAnimationFrame(() => scrollToPanel(id))
  }

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const index = tabs.findIndex((t) => t.id === active)
    const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]
    if (!next) return
    selectTab(next.id)
    document.getElementById(`pg-prop-tab-${next.id}`)?.focus()
  }

  return (
    <nav className="pg-prop-nav" aria-label={`${title} sections`} ref={navRef}>
      <a href="#top" className="pg-prop-nav-title">
        {title}
      </a>
      <ul className="pg-prop-nav-links">
        {links.map((link) => (
          <li key={link.id}>
            <a href={`#${link.id}`}>{link.label}</a>
          </li>
        ))}
        {brochureHref && (
          <li>
            <Link href={brochureHref}>Brochure</Link>
          </li>
        )}
      </ul>
      <div className="pg-prop-sectabs" role="tablist" aria-label={`${title} sections`} onKeyDown={onTabKeyDown}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            id={`pg-prop-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={tab.id === active}
            aria-controls={`pg-prop-panel-${tab.id}`}
            tabIndex={tab.id === active ? 0 : -1}
            onClick={() => selectTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
        {brochureHref && (
          <Link href={brochureHref} className="pg-prop-sectabs-link">
            Brochure
          </Link>
        )}
      </div>
    </nav>
  )
}
