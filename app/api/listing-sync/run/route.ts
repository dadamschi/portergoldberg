import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'
import { clientToolsUnauthorizedResponse } from '@/lib/auth/require-session'
import { runSyncFromRoute } from '@/lib/listing-sync/route-runner'
import type { RunTarget } from '@/lib/listing-sync/run'

/**
 * Manual trigger for the listing sync, behind the internal-tools session (middleware gates
 * `/api/listing-sync`; this handler checks again). Body: empty for a full scan, or
 * `{ "recordId": "<HubSpot id>", "objectType": "0-970" | "0-420" }` for one record.
 */
export const dynamic = 'force-dynamic'
export const maxDuration = 800

function parseTarget(text: string): RunTarget | { error: string } {
  if (text.trim() === '') return { kind: 'scan' }
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return { error: 'Body must be JSON' }
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { error: 'Body must be a JSON object' }
  const { recordId, objectType } = body as Record<string, unknown>
  if (recordId === undefined && objectType === undefined) return { kind: 'scan' }
  if (typeof recordId !== 'string' || !/^\d+$/.test(recordId)) return { error: 'recordId must be a numeric HubSpot record id' }
  if (objectType !== '0-970' && objectType !== '0-420') return { error: 'objectType must be "0-970" (Project) or "0-420" (Listing)' }
  return { kind: 'record', recordId, objectType }
}

export async function POST(request: Request) {
  const unauthorized = await clientToolsUnauthorizedResponse()
  if (unauthorized) return unauthorized
  const target = parseTarget(await request.text())
  if ('error' in target) return NextResponse.json({ error: target.error }, { status: 400 })
  const report = await runSyncFromRoute(target, {
    label: 'revalidatePath',
    revalidateSite: () => revalidatePath('/', 'layout'),
    revalidatePaths: (paths) => {
      for (const path of paths) revalidatePath(path)
    },
  })
  return NextResponse.json(report, { status: report.ok ? 200 : 500 })
}
