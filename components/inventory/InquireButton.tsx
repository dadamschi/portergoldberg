'use client'

import { openContactForm } from '@/lib/utils/contact'

type InquireButtonProps = {
  message: string
  address?: string
  label?: string
  className: string
}

/** Opens the site-wide connect form prefilled for this property. */
export function InquireButton({ message, address, label = 'Inquire', className }: InquireButtonProps) {
  return (
    <button type="button" onClick={() => openContactForm(message, address)} className={className}>
      {label}
    </button>
  )
}
