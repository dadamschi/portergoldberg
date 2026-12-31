import { test, expect } from '@playwright/test'
import type { Mutation } from '@sanity/client'
import type { PortableTextBlock } from '@portabletext/types'
import {
  buildSubmissionMutations,
  isOwnedByContacts,
  newTestimonialDraftId,
  parseTestimonialFields,
  resolveReviewTestimonial,
  TestimonialSubmissionError,
  type TestimonialDocument,
} from '@/lib/testimonials/review-target'

const CONTACTS = ['111', '222']

function testimonial(id: string, extra: Partial<TestimonialDocument> = {}): TestimonialDocument {
  return {
    _id: id,
    _type: 'testimonial',
    _rev: 'rev-1',
    _createdAt: '2026-01-01T00:00:00Z',
    _updatedAt: '2026-01-02T00:00:00Z',
    clientName: 'Test Client',
    ...extra,
  }
}

const QUOTE: PortableTextBlock[] = [
  { _type: 'block', _key: 'k1', style: 'normal', markDefs: [], children: [{ _type: 'span', _key: 's1', text: 'Great', marks: [] }] },
]

const SUBMISSION = {
  fields: { clientName: 'New Name', clientTitle: 'Lincoln Park', quote: 'Great' },
  quote: QUOTE,
  contactIds: CONTACTS,
  today: '2026-12-31',
  newDraftId: newTestimonialDraftId('abc123'),
}

function targetIds(mutations: Mutation[]): string[] {
  return mutations.map((mutation) => {
    if ('create' in mutation) return String(mutation.create._id)
    if ('createIfNotExists' in mutation) return mutation.createIfNotExists._id
    if ('patch' in mutation && 'id' in mutation.patch) return String(mutation.patch.id)
    throw new Error(`Unexpected mutation ${JSON.stringify(mutation)}`)
  })
}

test.describe('isOwnedByContacts', () => {
  test('matches any id in hubspotContactIds', () => {
    expect(isOwnedByContacts(testimonial('testimonial-a', { hubspotContactIds: ['999', '222'] }), CONTACTS)).toBe(true)
  })

  test('matches the legacy singular hubspotContactId', () => {
    expect(isOwnedByContacts(testimonial('testimonial-a', { hubspotContactId: '111' }), CONTACTS)).toBe(true)
  })

  test('rejects another contact and a document with no contact ids', () => {
    expect(isOwnedByContacts(testimonial('testimonial-a', { hubspotContactIds: ['999'] }), CONTACTS)).toBe(false)
    expect(isOwnedByContacts(testimonial('testimonial-a'), CONTACTS)).toBe(false)
  })
})

test.describe('resolveReviewTestimonial', () => {
  test('no documents: none', () => {
    expect(resolveReviewTestimonial([], CONTACTS)).toEqual({ kind: 'none' })
  })

  test("another client's testimonial is never selected, whatever the query returned", () => {
    const other = testimonial('testimonial-other', { hubspotContactIds: ['999'] })
    const otherDraft = testimonial('drafts.testimonial-other2', { hubspotContactId: '998' })
    expect(resolveReviewTestimonial([other, otherDraft], CONTACTS)).toEqual({ kind: 'none' })
  })

  test('unpublished draft: draft', () => {
    const draft = testimonial('drafts.testimonial-a', { hubspotContactIds: ['111'] })
    expect(resolveReviewTestimonial([draft], CONTACTS)).toEqual({ kind: 'draft', draft })
  })

  test('published only: published without a draft', () => {
    const published = testimonial('testimonial-a', { hubspotContactIds: ['222'] })
    expect(resolveReviewTestimonial([published], CONTACTS)).toEqual({ kind: 'published', published, draft: null })
  })

  test('published found through the legacy singular field', () => {
    const published = testimonial('testimonial-a', { hubspotContactId: '111' })
    expect(resolveReviewTestimonial([published], CONTACTS).kind).toBe('published')
  })

  test('published with a Studio draft: published, not the draft', () => {
    const published = testimonial('testimonial-a', { hubspotContactIds: ['111'] })
    const draft = testimonial('drafts.testimonial-a', { hubspotContactIds: ['111'] })
    expect(resolveReviewTestimonial([draft, published], CONTACTS)).toEqual({ kind: 'published', published, draft })
  })

  test('the pair is owned when only one of its versions names the contact', () => {
    const published = testimonial('testimonial-a', { hubspotContactIds: ['111'] })
    const draft = testimonial('drafts.testimonial-a')
    expect(resolveReviewTestimonial([published, draft], CONTACTS)).toEqual({ kind: 'published', published, draft })
  })

  test('several matches: a never-published draft wins, then the lowest id', () => {
    const published = testimonial('testimonial-a', { hubspotContactIds: ['111'] })
    const draftZ = testimonial('drafts.testimonial-z', { hubspotContactIds: ['222'] })
    const draftM = testimonial('drafts.testimonial-m', { hubspotContactIds: ['222'] })
    expect(resolveReviewTestimonial([published, draftZ, draftM], CONTACTS)).toEqual({ kind: 'draft', draft: draftM })
  })

  test('throws on a non-testimonial, a release version and an empty contact list', () => {
    expect(() => resolveReviewTestimonial([{ ...testimonial('buyPage'), _type: 'buyPage' }], CONTACTS)).toThrow(/not a testimonial/)
    expect(() => resolveReviewTestimonial([testimonial('versions.r1.testimonial-a')], CONTACTS)).toThrow(/release version/)
    expect(() => resolveReviewTestimonial([], [])).toThrow(/at least one contact/)
  })
})

test.describe('parseTestimonialFields', () => {
  test('trims every field', () => {
    expect(parseTestimonialFields({ clientName: '  Ann  ', clientTitle: ' Chicago ', quote: '\n Great \n' })).toEqual({
      clientName: 'Ann',
      clientTitle: 'Chicago',
      quote: 'Great',
    })
  })

  test('a missing title becomes an empty string', () => {
    expect(parseTestimonialFields({ clientName: 'Ann', quote: 'Great' }).clientTitle).toBe('')
  })

  test('rejects a whitespace-only or missing name or quote', () => {
    for (const input of [
      { clientName: '   ', quote: 'Great' },
      { clientName: 'Ann', quote: ' \n\n ' },
      { quote: 'Great' },
      { clientName: 'Ann' },
      { clientName: 42, quote: 'Great' },
      { clientName: 'Ann', quote: 'Great', clientTitle: 7 },
    ]) {
      expect(() => parseTestimonialFields(input)).toThrow(TestimonialSubmissionError)
    }
  })
})

test.describe('buildSubmissionMutations', () => {
  test('first submission creates one new draft linked to the token contacts', () => {
    const mutations = buildSubmissionMutations({ kind: 'none' }, SUBMISSION)
    expect(mutations).toEqual([
      {
        create: {
          _id: 'drafts.testimonial-abc123',
          _type: 'testimonial',
          clientName: 'New Name',
          clientTitle: 'Lincoln Park',
          date: '2026-12-31',
          quote: QUOTE,
          pinOnHomePage: false,
          hubspotContactIds: CONTACTS,
        },
      },
    ])
  })

  test('a new draft id that is not a testimonial draft is refused', () => {
    for (const newDraftId of ['testimonial-abc123', 'buyPage', 'drafts.buyPage']) {
      expect(() => buildSubmissionMutations({ kind: 'none' }, { ...SUBMISSION, newDraftId })).toThrow(/must start with/)
    }
  })

  test('editing an unpublished draft patches only the form fields', () => {
    const draft = testimonial('drafts.testimonial-a', { hubspotContactIds: ['111'], order: 4, showFullName: true })
    const mutations = buildSubmissionMutations({ kind: 'draft', draft }, SUBMISSION)
    expect(mutations).toEqual([
      {
        patch: {
          id: 'drafts.testimonial-a',
          set: { clientName: 'New Name', clientTitle: 'Lincoln Park', quote: QUOTE, date: '2026-12-31' },
        },
      },
    ])
  })

  test('a cleared title is unset, not written as an empty string', () => {
    const draft = testimonial('drafts.testimonial-a', { hubspotContactIds: ['111'] })
    const [mutation] = buildSubmissionMutations(
      { kind: 'draft', draft },
      { ...SUBMISSION, fields: { ...SUBMISSION.fields, clientTitle: '' } }
    )
    expect(mutation).toEqual({
      patch: {
        id: 'drafts.testimonial-a',
        set: { clientName: 'New Name', quote: QUOTE, date: '2026-12-31' },
        unset: ['clientTitle'],
      },
    })
  })

  test('editing a published testimonial starts its draft from the published content', () => {
    const published = testimonial('testimonial-a', {
      hubspotContactIds: ['111'],
      clientTitle: 'Old Title',
      date: '2026-03-01',
      quote: QUOTE,
      order: 3,
      showFullName: true,
      pinOnHomePage: true,
      // Live published testimonials carry these; a draft must not be created with them.
      _system: { base: { id: 'testimonial-a', rev: 'rev-0' } },
      _originalId: 'testimonial-a',
    })
    const mutations = buildSubmissionMutations({ kind: 'published', published, draft: null }, SUBMISSION)
    const seed = 'createIfNotExists' in mutations[0] ? mutations[0].createIfNotExists : null
    expect(Object.keys(seed ?? {}).filter((field) => field.startsWith('_')).sort()).toEqual(['_createdAt', '_id', '_type'])
    expect(mutations).toEqual([
      {
        createIfNotExists: {
          _id: 'drafts.testimonial-a',
          _type: 'testimonial',
          _createdAt: '2026-01-01T00:00:00Z',
          clientName: 'Test Client',
          clientTitle: 'Old Title',
          date: '2026-03-01',
          quote: QUOTE,
          order: 3,
          showFullName: true,
          pinOnHomePage: true,
          hubspotContactIds: ['111'],
        },
      },
      {
        // No date: the published date is kept.
        patch: { id: 'drafts.testimonial-a', set: { clientName: 'New Name', clientTitle: 'Lincoln Park', quote: QUOTE } },
      },
    ])
  })

  test('no state ever writes a published id or replaces a document', () => {
    const published = testimonial('testimonial-a', { hubspotContactIds: ['111'] })
    const draft = testimonial('drafts.testimonial-a', { hubspotContactIds: ['111'] })
    const all = [
      ...buildSubmissionMutations({ kind: 'none' }, SUBMISSION),
      ...buildSubmissionMutations({ kind: 'draft', draft }, SUBMISSION),
      ...buildSubmissionMutations({ kind: 'published', published, draft: null }, SUBMISSION),
      ...buildSubmissionMutations({ kind: 'published', published, draft }, SUBMISSION),
    ]
    for (const mutation of all) {
      expect(Object.keys(mutation)).not.toContain('createOrReplace')
      expect(Object.keys(mutation)).not.toContain('delete')
    }
    for (const id of targetIds(all)) expect(id.startsWith('drafts.')).toBe(true)
  })

  test('a draft target with a published id is refused', () => {
    const notADraft = testimonial('testimonial-a', { hubspotContactIds: ['111'] })
    expect(() => buildSubmissionMutations({ kind: 'draft', draft: notADraft }, SUBMISSION)).toThrow(/may only write a draft/)
  })

  test('throws on an empty quote, no contacts or a malformed date', () => {
    expect(() => buildSubmissionMutations({ kind: 'none' }, { ...SUBMISSION, quote: [] })).toThrow(/at least one paragraph/)
    expect(() => buildSubmissionMutations({ kind: 'none' }, { ...SUBMISSION, contactIds: [] })).toThrow(/at least one contact/)
    expect(() => buildSubmissionMutations({ kind: 'none' }, { ...SUBMISSION, today: '12/31/2026' })).toThrow(/Invalid submission date/)
  })
})
