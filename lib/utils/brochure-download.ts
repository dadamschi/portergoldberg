import { z } from 'zod'

/**
 * Browser memory for the brochure email form (client only). After someone gives their email once,
 * later brochure downloads on this browser start right away. `addresses` are the properties already
 * saved to their HubSpot contact, so each property is recorded once.
 */
const STORAGE_KEY = 'pg-brochure-download'

const rememberedSchema = z.object({
  email: z.email(),
  addresses: z.array(z.string()),
})

export type RememberedVisitor = z.infer<typeof rememberedSchema>

export function readRememberedVisitor(): RememberedVisitor | null {
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    parsed = null
  }
  const result = rememberedSchema.safeParse(parsed)
  if (!result.success) {
    // Written by an older version or edited by hand: forget it, so the form asks again.
    window.localStorage.removeItem(STORAGE_KEY)
    return null
  }
  return result.data
}

/** Remembers the email and adds the property to the ones already recorded. */
export function rememberVisitor(email: string, address: string): void {
  const current = readRememberedVisitor()
  const addresses = current && current.email === email ? current.addresses : []
  const visitor: RememberedVisitor = {
    email,
    addresses: addresses.includes(address) ? addresses : [...addresses, address],
  }
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(visitor))
}

/** Starts the download. The `?dl=` URL makes the file CDN send it as an attachment. */
export function startBrochureDownload(href: string): void {
  const link = document.createElement('a')
  link.href = href
  link.download = ''
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
}
