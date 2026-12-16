import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'
import { bearerMatches } from '@/lib/listing-sync/auth'
import { runSyncFromRoute } from '@/lib/listing-sync/route-runner'

/**
 * Vercel Schedules `sync-hubspot-listings` (vercel.json, every 2 minutes, POST). Runs the HubSpot
 * website_status state machine. Contract: lib/listing-sync/AGENTS.md.
 */
export const dynamic = 'force-dynamic'
export const maxDuration = 800

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret) throw new Error('CRON_SECRET is not set: the listing sync schedule cannot authenticate')
  if (!bearerMatches(request.headers.get('authorization'), secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const report = await runSyncFromRoute(
    { kind: 'scan' },
    {
      label: 'revalidatePath',
      revalidateSite: () => revalidatePath('/', 'layout'),
      revalidatePaths: (paths) => {
        for (const path of paths) revalidatePath(path)
      },
    }
  )
  return NextResponse.json(report, { status: report.ok ? 200 : 500 })
}
