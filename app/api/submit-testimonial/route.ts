import { NextRequest, NextResponse } from 'next/server'
import { nanoid } from 'nanoid'
import { writeClient } from '@/lib/client'
import { verifyReviewToken } from '@/lib/tokens'
import { textToPortableText } from '@/lib/utils/text'
import { sendEmail } from '@/lib/email'
import { findReviewTestimonial } from '@/lib/testimonials/review-store'
import {
  buildSubmissionMutations,
  newTestimonialDraftId,
  parseTestimonialFields,
  TestimonialSubmissionError,
  toDraftId,
  type ReviewTestimonial,
} from '@/lib/testimonials/review-target'

// The document is chosen on the server from the token's contacts; the body never names one.
type SubmitTestimonialRequest = {
  token?: unknown
  clientName?: unknown
  clientTitle?: unknown
  quote?: unknown
  dealName?: unknown
}

function draftIdFor(target: ReviewTestimonial, newDraftId: string): string {
  if (target.kind === 'none') return newDraftId
  if (target.kind === 'draft') return target.draft._id
  return toDraftId(target.published._id)
}

export async function POST(request: NextRequest) {
  try {
    const body: SubmitTestimonialRequest = await request.json()

    if (typeof body.token !== 'string' || !body.token) {
      return NextResponse.json({ error: 'Missing review token' }, { status: 400 })
    }
    const contactIds = verifyReviewToken(body.token)
    if (!contactIds || contactIds.length === 0) {
      return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401 })
    }

    const fields = parseTestimonialFields(body)
    const dealName = typeof body.dealName === 'string' ? body.dealName.trim() : ''

    if (!process.env.SANITY_API_WRITE_TOKEN) {
      throw new Error('SANITY_API_WRITE_TOKEN not configured')
    }

    const target = await findReviewTestimonial(contactIds)
    const today = new Date().toISOString().split('T')[0]
    const newDraftId = newTestimonialDraftId(nanoid())
    const mutations = buildSubmissionMutations(target, {
      fields,
      quote: textToPortableText(fields.quote),
      contactIds,
      today,
      newDraftId,
    })
    await writeClient.transaction(mutations).commit()

    const draftId = draftIdFor(target, newDraftId)
    const isEditOfPublished = target.kind === 'published'
    const sanityStudioUrl = `https://portergoldberg.sanity.studio/desk/testimonial;${draftId}`
    const heading = isEditOfPublished ? 'Edit to a Published Testimonial' : 'New Testimonial Submission'

    const emailResult = await sendEmail({
      subject: `${isEditOfPublished ? 'Testimonial edit' : 'New Testimonial'} submitted by: ${fields.clientName}${dealName ? ` (${dealName})` : ''}`,
      html: `
        <h2>${heading}</h2>
        <hr>
        <p><strong>Name:</strong> ${fields.clientName}</p>
        ${fields.clientTitle ? `<p><strong>Title:</strong> ${fields.clientTitle}</p>` : ''}
        ${dealName ? `<p><strong>Deal:</strong> ${dealName}</p>` : ''}
        <p><strong>Date:</strong> ${today}</p>
        <p><strong>Testimonial:</strong></p>
        <p>${fields.quote.replace(/\n/g, '<br>')}</p>
        <hr>
        <p><strong>HubSpot Contact ID:</strong> ${contactIds[0]}</p>
        <p><strong>Sanity Document ID:</strong> ${draftId}</p>
        <p><a href="${sanityStudioUrl}" style="display: inline-block; padding: 10px 20px; background-color: #2276FC; color: white; text-decoration: none; border-radius: 4px; margin-top: 10px;">Open in Sanity Studio to Publish</a></p>
        <p><em>${
          isEditOfPublished
            ? 'This is an edit to a testimonial that is already published. It is saved as a draft: the site keeps showing the published version until you review and publish the draft.'
            : 'This testimonial has been saved as a draft in Sanity. Click the button above to review and publish.'
        }</em></p>
      `,
    })

    if (emailResult.error) {
      console.error('Failed to send testimonial notification email:', emailResult.error)
      // Don't fail the request if email fails - testimonial was already saved
    }

    return NextResponse.json({
      success: true,
      isUpdate: target.kind !== 'none',
    })
  } catch (error) {
    if (error instanceof TestimonialSubmissionError) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    console.error('Failed to submit testimonial:', error)
    return NextResponse.json(
      { error: 'Failed to submit testimonial' },
      { status: 500 }
    )
  }
}
