'use client'

import { openContactForm } from '@/lib/utils/contact'

export function InquireButton({ address, neighborhood, label = 'Inquire' }: { address: string; neighborhood?: string; label?: string }) {
  const message = `I'm interested in the property at ${address}${neighborhood ? ` ${neighborhood}` : ''}.`
  return (
    <button type="button" className="pg-prop-btn" onClick={() => openContactForm(message, address)}>
      {label}
    </button>
  )
}
