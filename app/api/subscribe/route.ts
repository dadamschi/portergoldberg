import { NextResponse } from 'next/server'
import { sendEmail } from '@/lib/email'
import { EMAIL_NOTIFICATION_RECIPIENTS } from '@/lib/constants'
import { addContact, subscribeToNewsletter, updateContactProperties, type NewsletterSubscribeResult } from '@/lib/hubspot'

const NEWSLETTER_STATUS_LABEL: Record<NewsletterSubscribeResult, string> = {
  subscribed: 'Subscribed',
  'already-subscribed': 'Already subscribed',
  'opted-out': 'Not subscribed: they unsubscribed before (HubSpot only lets them resubscribe from its preferences page)',
}

/**
 * Public newsletter signup (no session). Creates or updates the HubSpot contact, subscribes it to the
 * newsletter subscription type, adds the Newsletter tier, and emails the team the result.
 */
export async function POST(request: Request) {
  const body: { email?: string; name?: string } = await request.json()
  const email = body.email?.trim()
  const name = body.name?.trim()

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ message: 'Please enter a valid email address.' }, { status: 400 })
  }

  const [firstName = '', ...rest] = name ? name.split(/\s+/) : []
  const lastName = rest.join(' ')

  let newsletter: NewsletterSubscribeResult
  try {
    const { contact } = await addContact({ email, firstName, lastName })
    newsletter = await subscribeToNewsletter(email, 'the website newsletter signup')
    if (newsletter !== 'opted-out') {
      const saved = await updateContactProperties(contact.id, [{ property: 'tier', value: 'Newsletter' }])
      if (!saved) throw new Error(`Could not add the Newsletter tier to HubSpot contact ${contact.id}`)
    }
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err)
    console.error(`[Newsletter] Signup failed: ${errorMessage}`)
    return NextResponse.json({ message: 'Something went wrong. Please try again.' }, { status: 500 })
  }

  const { error } = await sendEmail({
    to: EMAIL_NOTIFICATION_RECIPIENTS,
    subject: 'New Newsletter Subscriber',
    html: `
      <h2>New Newsletter Subscriber</h2>
      <p><strong>Name:</strong> ${name || 'Not provided'}</p>
      <p><strong>Email:</strong> ${email}</p>
      <hr>
      <p><strong>HubSpot:</strong> ${NEWSLETTER_STATUS_LABEL[newsletter]}</p>
    `,
  })
  if (error) {
    console.error('[Newsletter] Failed to send notification:', error)
  }

  return NextResponse.json({ message: "You're in! Thanks for subscribing." }, { status: 200 })
}
