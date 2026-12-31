import { test, expect } from '@playwright/test'
import type { PortableTextBlock } from '@portabletext/types'
import type { Testimonial } from '@/types'
import { getInitials, toPublicTestimonial } from '@/lib/testimonials/display-name'

const QUOTE: PortableTextBlock[] = [
  { _type: 'block', _key: 'k1', style: 'normal', markDefs: [], children: [{ _type: 'span', _key: 's1', text: 'Great', marks: [] }] },
]

function testimonial(extra: Partial<Testimonial> = {}): Testimonial {
  return {
    _id: 'testimonial-a',
    _createdAt: '2026-01-01T00:00:00Z',
    clientName: 'Ann Example',
    clientTitle: 'Example Co',
    date: '2026-03-01',
    quote: QUOTE,
    pinOnHomePage: true,
    order: 2,
    ...extra,
  }
}

test.describe('getInitials', () => {
  test('first letter of the first and of the last word, upper case', () => {
    expect(getInitials('Ann Example')).toBe('AE')
    expect(getInitials('ann van example')).toBe('AE')
    expect(getInitials('Ann & Bob Example')).toBe('AE')
    expect(getInitials('Ann Example and Bob Sample')).toBe('AS')
  })

  test('a single word repeats its initial, as the site has always shown it', () => {
    expect(getInitials('Ann')).toBe('AA')
  })

  test('extra spaces and an empty name do not throw', () => {
    expect(getInitials('Ann  Example ')).toBe('AE')
    expect(getInitials('')).toBe('')
  })
})

test.describe('toPublicTestimonial', () => {
  test('showFullName off, null or missing: initials only, no name and no title', () => {
    for (const showFullName of [false, undefined, null]) {
      // GROQ returns null for an unset field.
      const result = toPublicTestimonial(testimonial({ showFullName: showFullName as Testimonial['showFullName'] }))
      expect(result).toEqual({
        _id: 'testimonial-a',
        displayName: 'AE',
        initials: 'AE',
        showFullName: false,
        quote: QUOTE,
      })
      expect(JSON.stringify(result)).not.toContain('Example')
    }
  })

  test('showFullName on: the full name and the title', () => {
    expect(toPublicTestimonial(testimonial({ showFullName: true }))).toEqual({
      _id: 'testimonial-a',
      displayName: 'Ann Example',
      initials: 'AE',
      showFullName: true,
      clientTitle: 'Example Co',
      quote: QUOTE,
    })
  })

  test('showFullName on without a title: no clientTitle key', () => {
    expect('clientTitle' in toPublicTestimonial(testimonial({ showFullName: true, clientTitle: undefined }))).toBe(false)
  })

  test('only public fields are returned', () => {
    expect(Object.keys(toPublicTestimonial(testimonial())).sort()).toEqual(
      ['_id', 'displayName', 'initials', 'quote', 'showFullName']
    )
  })

  test('throws when the client name is missing', () => {
    const broken = { ...testimonial(), clientName: null } as unknown as Testimonial
    expect(() => toPublicTestimonial(broken)).toThrow(/has no client name/)
  })
})
