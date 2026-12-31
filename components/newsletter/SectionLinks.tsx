import Link from 'next/link'
import { addUtmParams } from '@/lib/utils/utm'
import { formatPhoneNumber } from '@/lib/utils/contact'
import { ContactLink } from '@/components/ContactLink'
import { getSectionLinkTarget } from '@/lib/utils/newsletter-links'

interface SectionLinksProps {
  linkUrl?: string | {
    url?: string
    customText?: string
  }
  instagram?: string
  email?: string
  facebookHandle?: string
  phone?: string
}

export function SectionLinks({ linkUrl, instagram, email, facebookHandle, phone }: SectionLinksProps) {
  // Handle both old (string) and new (object) formats
  const url = typeof linkUrl === 'string' ? linkUrl : linkUrl?.url
  const customText = typeof linkUrl === 'string' ? undefined : linkUrl?.customText

  if (!url && !instagram && !email && !phone && !facebookHandle) {
    return null
  }

  // Instagram link
  const instagramHandle = instagram?.replace('@', '')
  const formattedInstagramLink = instagramHandle ? (
    <a
      href={addUtmParams(`https://instagram.com/${instagramHandle}`, { campaign: 'newsletter' })}
      target="_blank"
      rel="noreferrer"
      className="pg-newsletter-url-link"
    >
      IG: @{instagramHandle}
    </a>
  ) : null

  const formattedFacebookLink = facebookHandle ? (
    <a
      href={addUtmParams(`https://www.facebook.com/${facebookHandle}`, { campaign: 'newsletter' })}
      target="_blank"
      rel="noreferrer"
      className="pg-newsletter-url-link"
    >
      FB: {facebookHandle}
    </a>
  ) : null

  const formattedEmailLink = email ? (
        <a href={`mailto:${email}?subject=${encodeURIComponent('Information request via PorterGoldberg newsletter')}`} className="pg-newsletter-url-link">
          e: {email}
        </a>
      ) : null

  const phoneNumber = phone ? (
    <a href={`tel:${phone.replace(/\D/g, '')}`} className="pg-newsletter-url-link">
      {formatPhoneNumber(phone)}
    </a>
  ) : null

  // Never parses the stored value itself, so a bad one cannot throw (lib/utils/newsletter-links.ts).
  const target = url ? getSectionLinkTarget(url) : null

  let urlLink: React.ReactNode = null

  if (target && url) {
    if (target.type === 'local') {
      const localPath = target.path

      const pathMap: Record<string, string> = {
        '/': '',
        '/about': 'About',
        '/selling': 'Selling',
        '/buying': 'Checkout out the Buying Process',
        '/vendors': 'Checkout our Vendors',
        '/inventory': 'Checkout our current inventory',
        '/testimonials': 'Checkout Testimonials from our valued clients',
      }

      const linkText = customText || pathMap[localPath] || 'Learn More'

      urlLink = (
        <Link href={localPath} className="pg-newsletter-url-link">
          {linkText}
        </Link>
      )
    } else if (target.type === 'brochure') {
      // Check if it's a Jameson property brochure
      const isBrochure = url.includes('jamesonps.com')
      let linkText = customText || (isBrochure ? 'Check out the property brochure' : url)
      linkText = (!customText && url.length > 50) ? 'Learn More' : linkText

      urlLink = (
        <a
          href={addUtmParams(url, { campaign: 'newsletter' })}
          target="_blank"
          rel="noreferrer"
          className="pg-newsletter-url-link"
        >
          {linkText}
        </a>
      )
    } else if (target.type === 'contact') {
      urlLink = (
        <ContactLink message={url.replace('#contact:', '')} className="pg-newsletter-url-link">
          {customText || 'Contact Us'}
        </ContactLink>
      )
    } else {
      const linkText = customText || (url.length > 50 ? 'Learn More' : url)
      urlLink = (
        <Link href={url} 
              target="_blank" 
              className="pg-newsletter-url-link"
              rel="noreferrer">
          {linkText}
        </Link>
      )
    }
  }

  return (
    <div className="pg-newsletter-section-links">
      {urlLink}
      {formattedEmailLink}
      {phoneNumber}
      {formattedInstagramLink}
      {formattedFacebookLink}
    </div>
  )
}
