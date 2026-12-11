import { NextResponse } from 'next/server'
import { unsubscribeFromNewsletter } from '@/lib/hubspot'
import { verifyUnsubscribeToken } from '@/lib/unsubscribe'

/**
 * Signed-link unsubscribe: POST /api/unsubscribe?token=...
 * Used by the /unsubscribe confirmation page and by mail clients' RFC 8058 one-click
 * (body "List-Unsubscribe=One-Click", which is ignored: the token alone identifies the recipient).
 */
async function unsubscribeWithToken(token: string) {
  const email = verifyUnsubscribeToken(token)
  if (!email) {
    return NextResponse.json(
      { message: 'This unsubscribe link is invalid or incomplete.' },
      { status: 400 },
    )
  }

  const result = await unsubscribeFromNewsletter(email)
  if (!result.success) {
    console.error(`[Newsletter] Token unsubscribe failed for ${email}: ${result.error}`)
    return NextResponse.json(
      { message: result.error || 'Failed to unsubscribe.' },
      { status: 500 },
    )
  }

  console.log(`[Newsletter] Unsubscribed via signed link: ${email}`)
  return NextResponse.json(
    { message: "You've been unsubscribed.", email },
    { status: 200 },
  )
}

export async function POST(request: Request) {
  const token = new URL(request.url).searchParams.get('token')
  if (token !== null) {
    try {
      return await unsubscribeWithToken(token)
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error'
      console.error(`[Newsletter] Token unsubscribe error: ${errorMessage}`)
      return NextResponse.json({ message: 'Failed to unsubscribe.' }, { status: 500 })
    }
  }

  const body: { email?: string } = await request.json()
  const { email } = body

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json(
      { message: 'Please enter a valid email address.' },
      { status: 400 },
    )
  }

  try {
    const result = await unsubscribeFromNewsletter(email)

    if (result.success) {
      console.log(`[Newsletter] Unsubscribed: ${email}`)
      return NextResponse.json(
        { message: "You've been unsubscribed from the newsletter." },
        { status: 200 },
      )
    } else {
      console.error(`[Newsletter] Unsubscribe failed for ${email}: ${result.error}`)
      return NextResponse.json(
        { message: result.error || 'Failed to unsubscribe.' },
        { status: 500 },
      )
    }
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Unknown error'
    console.error(`[Newsletter] Unsubscribe error for ${email}: ${errorMessage}`)
    return NextResponse.json(
      { message: errorMessage },
      { status: 500 },
    )
  }
}
