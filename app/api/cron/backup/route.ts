import { NextRequest, NextResponse } from 'next/server'
import { sendEmail } from '@/lib/email'
import { notifySlack } from '@/lib/slack'
import { runBackup } from '@/lib/backup/run'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

// Stop starting new asset uploads this long before the function limit.
const TIME_BUDGET_MS = 240_000

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new Error(`Missing ${name} environment variable`)
  }
  return value
}

async function alertFailure(problems: string[]): Promise<void> {
  const subject = 'Sanity backup FAILED'
  const body = problems.map((problem) => `<li>${problem.replace(/</g, '&lt;')}</li>`).join('')
  const { error } = await sendEmail({
    to: requireEnv('BACKUP_ALERT_EMAIL'),
    subject,
    html: `<p>The nightly Sanity-to-Drive backup had problems:</p><ul>${body}</ul>`,
  })
  if (error) {
    console.error('[Backup] Could not send failure email:', error)
  }
  await notifySlack({ text: `${subject}: ${problems.join(' | ')}` })
}

/**
 * Nightly Sanity backup to Google Drive. Scheduled in vercel.json; Vercel sends
 * `Authorization: Bearer $CRON_SECRET`. The same call can be made by hand to
 * keep copying assets if the first run didn't finish the initial seed.
 */
export async function GET(request: NextRequest) {
  const secret = requireEnv('CRON_SECRET')
  if (request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await runBackup(Date.now() + TIME_BUDGET_MS)
    if (result.failures.length > 0) {
      await alertFailure(result.failures)
      return NextResponse.json({ ok: false, ...result }, { status: 500 })
    }
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('[Backup] Failed:', error)
    await alertFailure([message])
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }
}
