/**
 * Which Sanity document a review-link submission may touch, and the mutations it may send.
 *
 * The browser never names a document. The server looks up the testimonials that belong to the
 * HubSpot contacts in the signed review token and writes only to a draft (`drafts.<id>`) of one
 * of them, or to a new draft. A published document is never written directly.
 *
 * No Sanity client here: this file is pure so it can be unit tested (tests/unit).
 */

import type { IdentifiedSanityDocumentStub, Mutation, SanityDocument } from '@sanity/client'
import type { PortableTextBlock } from '@portabletext/types'

const DRAFT_PREFIX = 'drafts.'
const VERSION_PREFIX = 'versions.'
const NEW_DRAFT_PREFIX = 'drafts.testimonial-'
const TESTIMONIAL_TYPE = 'testimonial'

/** A testimonial as stored, read with the raw perspective (published or draft). */
export type TestimonialDocument = SanityDocument<{
  clientName?: string
  clientTitle?: string
  date?: string
  quote?: PortableTextBlock[]
  pinOnHomePage?: boolean
  order?: number
  showFullName?: boolean
  hubspotContactIds?: string[]
  /** Legacy single id. Not in the schema, but some live documents still carry it. */
  hubspotContactId?: string
  /** Set by Sanity on stored documents (the version a document was based on). Never written. */
  _system?: { base?: { id: string; rev: string }; delete?: boolean }
}>

/** The testimonial a review link points at. */
export type ReviewTestimonial =
  | { kind: 'none' }
  /** Submitted but never published: the client may keep editing it. */
  | { kind: 'draft'; draft: TestimonialDocument }
  /** Live on the site. `draft` is an unpublished edit of it, if one exists. */
  | { kind: 'published'; published: TestimonialDocument; draft: TestimonialDocument | null }

/** The fields the review form owns. */
export type TestimonialFields = {
  clientName: string
  /** Empty string when the client left it blank. */
  clientTitle: string
  quote: string
}

/** The submitted name or testimonial is missing (maps to a 400). */
export class TestimonialSubmissionError extends Error {}

export function isDraftId(id: string): boolean {
  return id.startsWith(DRAFT_PREFIX)
}

export function toPublishedId(id: string): string {
  return isDraftId(id) ? id.slice(DRAFT_PREFIX.length) : id
}

export function toDraftId(id: string): string {
  return isDraftId(id) ? id : `${DRAFT_PREFIX}${id}`
}

export function newTestimonialDraftId(uniquePart: string): string {
  if (!uniquePart) throw new Error('A new testimonial draft id needs a unique part')
  return `${NEW_DRAFT_PREFIX}${uniquePart}`
}

/** True when the document is linked to one of the given HubSpot contacts. */
export function isOwnedByContacts(doc: TestimonialDocument, contactIds: string[]): boolean {
  const owners = [...(doc.hubspotContactIds ?? [])]
  if (doc.hubspotContactId) owners.push(doc.hubspotContactId)
  return owners.some((owner) => contactIds.includes(owner))
}

/**
 * Trims the submitted values and rejects a missing or whitespace-only name or testimonial.
 */
export function parseTestimonialFields(input: {
  clientName?: unknown
  clientTitle?: unknown
  quote?: unknown
}): TestimonialFields {
  if (typeof input.clientName !== 'string' || typeof input.quote !== 'string') {
    throw new TestimonialSubmissionError('Please enter your name and your testimonial.')
  }
  if (input.clientTitle !== undefined && typeof input.clientTitle !== 'string') {
    throw new TestimonialSubmissionError('Company or location must be text.')
  }
  const clientName = input.clientName.trim()
  const quote = input.quote.trim()
  if (!clientName) throw new TestimonialSubmissionError('Please enter your name.')
  if (!quote) throw new TestimonialSubmissionError('Please enter your testimonial.')
  return { clientName, clientTitle: input.clientTitle === undefined ? '' : input.clientTitle.trim(), quote }
}

/**
 * Picks the testimonial a review token points at.
 *
 * `docs` are the stored versions (published and/or draft) of every testimonial that might belong
 * to the token's contacts. A testimonial belongs to them when its published version or its draft
 * names one of the contact ids. Ownership is checked here again, whatever the query returned.
 *
 * With more than one match, a never-published draft wins (it is the one still waiting for the
 * client), then the lowest id, so the page and the submit route always agree.
 */
export function resolveReviewTestimonial(
  docs: TestimonialDocument[],
  contactIds: string[]
): ReviewTestimonial {
  if (contactIds.length === 0) throw new Error('A review token must name at least one contact')

  const pairs = new Map<string, { published: TestimonialDocument | null; draft: TestimonialDocument | null }>()
  for (const doc of docs) {
    if (doc._type !== TESTIMONIAL_TYPE) {
      throw new Error(`Document ${doc._id} is a ${doc._type}, not a testimonial`)
    }
    if (doc._id.startsWith(VERSION_PREFIX)) {
      throw new Error(`Document ${doc._id} is a release version; only published and draft testimonials are supported`)
    }
    const publishedId = toPublishedId(doc._id)
    const pair = pairs.get(publishedId) ?? { published: null, draft: null }
    if (isDraftId(doc._id)) pair.draft = doc
    else pair.published = doc
    pairs.set(publishedId, pair)
  }

  const owned = [...pairs.entries()]
    .filter(([, pair]) =>
      [pair.published, pair.draft].some((doc) => doc !== null && isOwnedByContacts(doc, contactIds))
    )
    .sort(([idA, a], [idB, b]) => {
      const rankA = a.published ? 1 : 0
      const rankB = b.published ? 1 : 0
      if (rankA !== rankB) return rankA - rankB
      return idA < idB ? -1 : idA > idB ? 1 : 0
    })

  if (owned.length === 0) return { kind: 'none' }

  const { published, draft } = owned[0][1]
  if (published) return { kind: 'published', published, draft }
  if (draft) return { kind: 'draft', draft }
  throw new Error('Unreachable: a testimonial pair without a published or draft version')
}

/**
 * The published document copied as the starting point of its draft, the way Studio does it.
 *
 * System fields (`_rev`, `_updatedAt`, `_system`, ...) are dropped, so Sanity sets them, as
 * `draftCopy` in lib/brochure/review.ts does. `_createdAt` is the one exception: publishing copies
 * it back, and the site sorts testimonials without an `order` by it.
 */
function draftSeed(published: TestimonialDocument): IdentifiedSanityDocumentStub {
  const seed: IdentifiedSanityDocumentStub = {
    _id: toDraftId(published._id),
    _type: TESTIMONIAL_TYPE,
    _createdAt: published._createdAt,
  }
  for (const [field, value] of Object.entries(published)) {
    if (!field.startsWith('_')) seed[field] = value
  }
  return seed
}

function fieldPatch(
  draftId: string,
  fields: TestimonialFields,
  quote: PortableTextBlock[],
  date: string | null
): Mutation {
  const set: Record<string, string | PortableTextBlock[]> = { clientName: fields.clientName, quote }
  if (fields.clientTitle) set.clientTitle = fields.clientTitle
  if (date) set.date = date
  return {
    patch: {
      id: draftId,
      set,
      ...(fields.clientTitle ? {} : { unset: ['clientTitle'] }),
    },
  }
}

function mutationTargetId(mutation: Mutation): string {
  if ('create' in mutation && typeof mutation.create._id === 'string') return mutation.create._id
  if ('createIfNotExists' in mutation) return mutation.createIfNotExists._id
  if ('patch' in mutation && 'id' in mutation.patch && typeof mutation.patch.id === 'string') {
    return mutation.patch.id
  }
  throw new Error('A testimonial submission may only create a draft or patch a draft by id')
}

/**
 * The mutations for one submission. Every one of them targets a `drafts.` id:
 * - no testimonial yet: create a new draft linked to the token's contacts
 * - unpublished draft: set the form's fields on it (and the date, as it is still a submission)
 * - published testimonial: start its draft from the published content if it has none, then set
 *   the form's fields on that draft. `order`, `showFullName`, `pinOnHomePage`, `date` and every
 *   other field stay as published, and nothing is live until someone publishes it in Studio.
 */
export function buildSubmissionMutations(
  target: ReviewTestimonial,
  submission: {
    fields: TestimonialFields
    /** `fields.quote` as Portable Text. */
    quote: PortableTextBlock[]
    contactIds: string[]
    /** YYYY-MM-DD */
    today: string
    /** Used only when there is no testimonial yet. */
    newDraftId: string
  }
): Mutation[] {
  const { fields, quote, contactIds, today, newDraftId } = submission
  if (quote.length === 0) throw new Error('A testimonial submission needs at least one paragraph')
  if (contactIds.length === 0) throw new Error('A testimonial submission needs at least one contact')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error(`Invalid submission date "${today}"`)

  let mutations: Mutation[]
  if (target.kind === 'none') {
    if (!newDraftId.startsWith(NEW_DRAFT_PREFIX)) {
      throw new Error(`New testimonial id "${newDraftId}" must start with ${NEW_DRAFT_PREFIX}`)
    }
    mutations = [
      {
        create: {
          _id: newDraftId,
          _type: TESTIMONIAL_TYPE,
          clientName: fields.clientName,
          ...(fields.clientTitle ? { clientTitle: fields.clientTitle } : {}),
          date: today,
          quote,
          pinOnHomePage: false,
          hubspotContactIds: contactIds,
        },
      },
    ]
  } else if (target.kind === 'draft') {
    mutations = [fieldPatch(target.draft._id, fields, quote, today)]
  } else {
    const seed = draftSeed(target.published)
    mutations = [{ createIfNotExists: seed }, fieldPatch(seed._id, fields, quote, null)]
  }

  for (const mutation of mutations) {
    const id = mutationTargetId(mutation)
    if (!isDraftId(id)) throw new Error(`Refusing to write "${id}": a submission may only write a draft`)
  }
  return mutations
}
