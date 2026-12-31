import { test, expect } from '@playwright/test'
import {
  classifyNewsletterLink,
  isSiteHost,
  parseHttpUrl,
  validateNewsletterLinkUrl,
} from '@/studio/lib/newsletter-link'
import { getSectionLinkTarget } from '@/lib/utils/newsletter-links'

test.describe('classifyNewsletterLink', () => {
  test('accepts the four supported forms', () => {
    expect(classifyNewsletterLink('https://example.com/page?x=1#top')).toBe('external')
    expect(classifyNewsletterLink('http://example.com')).toBe('external')
    expect(classifyNewsletterLink('https://www.portergoldberg.com/vendors')).toBe('external')
    expect(classifyNewsletterLink('/vendors')).toBe('internal')
    expect(classifyNewsletterLink('/')).toBe('internal')
    expect(classifyNewsletterLink("#contact:I'd like more information, please!")).toBe('contact')
    expect(classifyNewsletterLink('mailto:info@example.com')).toBe('email')
  })

  test('rejects everything else', () => {
    for (const value of [
      'Example.com',
      'www.example.com/page',
      'portergoldberg.com/vendors',
      'vendors',
      '//example.com/page',
      'https://',
      'https://example',
      'https://exa mple.com',
      'HTTPS://example.com',
      ' https://example.com',
      'https://example.com ',
      '/ven dors',
      'tel:3125551234',
      'mailto:info',
      'mailto:info@example.com?subject=Hi',
      'javascript:alert(1)',
      'ftp://example.com/file',
      '#top',
      '',
    ]) {
      expect(classifyNewsletterLink(value), value).toBeNull()
    }
  })
})

test.describe('validateNewsletterLinkUrl', () => {
  test('an empty link is allowed: the field is optional', () => {
    expect(validateNewsletterLinkUrl(undefined)).toBe(true)
    expect(validateNewsletterLinkUrl(null)).toBe(true)
    expect(validateNewsletterLinkUrl('')).toBe(true)
  })

  test('supported forms pass', () => {
    for (const value of ['https://example.com', '/vendors', '#contact:Hello there', 'mailto:info@example.com']) {
      expect(validateNewsletterLinkUrl(value), value).toBe(true)
    }
  })

  test('a domain without https:// gets the fix in the message', () => {
    expect(validateNewsletterLinkUrl('Example.com')).toContain('https://Example.com')
    expect(validateNewsletterLinkUrl('www.example.com/page')).toContain('https://www.example.com/page')
  })

  test('every rejected value gets a message, never true', () => {
    for (const value of ['vendors', '//example.com', 'tel:3125551234', 'ftp://example.com', 'https://exa mple.com', ' /vendors', 42]) {
      expect(typeof validateNewsletterLinkUrl(value), String(value)).toBe('string')
    }
    expect(validateNewsletterLinkUrl('tel:3125551234')).toContain('Phone Number')
  })
})

test.describe('parseHttpUrl and isSiteHost', () => {
  test('parseHttpUrl returns null instead of throwing', () => {
    expect(parseHttpUrl('portergoldberg.com/vendors')).toBeNull()
    expect(parseHttpUrl('not a url')).toBeNull()
    expect(parseHttpUrl('https://www.portergoldberg.com/vendors')?.pathname).toBe('/vendors')
  })

  test('isSiteHost matches the site and its subdomains only', () => {
    expect(isSiteHost('portergoldberg.com')).toBe(true)
    expect(isSiteHost('www.portergoldberg.com')).toBe(true)
    expect(isSiteHost('notportergoldberg.com')).toBe(false)
    expect(isSiteHost('portergoldberg.com.example.com')).toBe(false)
  })
})

test.describe('getSectionLinkTarget', () => {
  test('supported forms', () => {
    expect(getSectionLinkTarget('#contact:Hello')).toEqual({ type: 'contact' })
    expect(getSectionLinkTarget('/vendors')).toEqual({ type: 'local', path: '/vendors' })
    expect(getSectionLinkTarget('https://www.portergoldberg.com/vendors')).toEqual({ type: 'local', path: '/vendors' })
    expect(getSectionLinkTarget('https://portergoldberg.com')).toEqual({ type: 'local', path: '/' })
    expect(getSectionLinkTarget('https://example.jamesonps.com/brochure')).toEqual({ type: 'brochure' })
    expect(getSectionLinkTarget('https://example.com')).toEqual({ type: 'external' })
    expect(getSectionLinkTarget('mailto:info@example.com')).toEqual({ type: 'external' })
  })

  test('a scheme-less value naming portergoldberg.com does not throw and is left as stored', () => {
    // `new URL(value)` threw here before and took the newsletter page down.
    for (const value of ['portergoldberg.com/vendors', 'www.portergoldberg.com', 'see portergoldberg.com']) {
      expect(getSectionLinkTarget(value), value).toEqual({ type: 'external' })
    }
  })

  test('other unsupported values are external, as stored', () => {
    for (const value of ['Example.com', 'not a url', '//example.com', 'https://']) {
      expect(getSectionLinkTarget(value), value).toEqual({ type: 'external' })
    }
  })

  test('a link that only mentions portergoldberg.com is not treated as a page of this site', () => {
    expect(getSectionLinkTarget('https://example.com/?ref=portergoldberg.com')).toEqual({ type: 'external' })
    expect(getSectionLinkTarget('mailto:info@portergoldberg.com')).toEqual({ type: 'external' })
  })
})
