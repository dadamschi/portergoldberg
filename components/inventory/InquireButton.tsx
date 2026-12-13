'use client'

import { openContactForm } from '@/lib/utils/contact'

type InquireButtonProps = {
  message: string
  address?: string
  label?: string
  variant?: 'solid' | 'outline' | 'light' | 'ghost'
}

/** Opens the site-wide connect form prefilled for this property. */
export function InquireButton({ message, address, label = 'Inquire', variant = 'solid' }: InquireButtonProps) {
  return (
    <button
      type="button"
      onClick={() => openContactForm(message, address)}
      className={`pg-property-btn pg-property-btn--${variant}`}
    >
      {label}
    </button>
  )
}
