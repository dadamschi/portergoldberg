'use client'

import type { MouseEvent } from 'react'
import { submitBrochureDownload } from '@/app/actions'
import { openBrochureDownload, type BrochureDownloadRequest } from '@/lib/utils/contact'
import { readRememberedVisitor, rememberVisitor, startBrochureDownload } from '@/lib/utils/brochure-download'

type BrochureDownloadButtonProps = BrochureDownloadRequest & {
  label: string
  className: string
}

/**
 * Download Brochure on property pages. A first-time visitor gets the Let's Connect slider, which asks
 * for an email before downloading. A visitor this browser remembers downloads right away; the first
 * download of each property is still saved to their HubSpot contact.
 */
export function BrochureDownloadButton({ href, title, address, label, className }: BrochureDownloadButtonProps) {
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault()
    const visitor = readRememberedVisitor()
    if (!visitor) {
      openBrochureDownload({ href, title, address })
      return
    }
    if (!visitor.addresses.includes(address)) {
      // Don't hold the download for HubSpot: record the interest in the background. Only a saved
      // property is remembered, so a failed save is tried again on the next click.
      void submitBrochureDownload({ email: visitor.email, propertyAddress: address, subscribeNewsletter: false }).then(
        (result) => {
          if (result.success) rememberVisitor(visitor.email, address)
          else console.error('[Brochure] Could not record the download:', result.message)
        },
        (error: unknown) => console.error('[Brochure] Could not record the download:', error)
      )
    }
    startBrochureDownload(href)
  }

  return (
    <a href={href} download onClick={handleClick} className={className}>
      {label}
    </a>
  )
}
