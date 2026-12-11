import { NextRequest, NextResponse } from 'next/server'
import { requireClientToolsSession } from '@/lib/auth/require-session'
import { AiReadError } from '@/lib/ai-result'
import { MAX_FLOOR_PLAN_IMAGES, type FloorPlanInput } from '@/lib/floor-plans/reading'
import { readFloorPlan } from '@/lib/floor-plans/reader'

export const dynamic = 'force-dynamic'
// Readings take ~10-20s; the reader gives up at 120s.
export const maxDuration = 150

function errorJson(error: string, code: string, status: number) {
  return NextResponse.json({ error, code }, { status })
}

function parseBody(body: unknown): { unitKey: string; images: FloorPlanInput[] } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Error('Body must be an object')
  const extra = Object.keys(body).filter((k) => k !== 'unitKey' && k !== 'plans')
  if (extra.length > 0) throw new Error(`Unknown body keys: ${extra.join(', ')}`)
  const unitKey = 'unitKey' in body ? body.unitKey : undefined
  if (typeof unitKey !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(unitKey)) throw new Error('unitKey is invalid')
  const plans = 'plans' in body ? body.plans : undefined
  if (!Array.isArray(plans) || plans.length === 0) throw new Error('plans must be a non-empty list')
  if (plans.length > MAX_FLOOR_PLAN_IMAGES) throw new Error(`At most ${MAX_FLOOR_PLAN_IMAGES} plans can be read at once`)
  const images = plans.map((plan: unknown, i): FloorPlanInput => {
    if (typeof plan !== 'object' || plan === null) throw new Error(`plans[${i}] must be an object`)
    const assetId = 'assetId' in plan ? plan.assetId : undefined
    const label = 'label' in plan ? plan.label : undefined
    if (typeof assetId !== 'string' || !/^image-[A-Za-z0-9]+-\d+x\d+-[a-z0-9]+$/.test(assetId)) {
      throw new Error(`plans[${i}].assetId is not a Sanity image asset id`)
    }
    if (typeof label !== 'string' || label.trim() === '' || label.length > 100) throw new Error(`plans[${i}].label must be 1-100 characters`)
    return { assetId, label: label.trim() }
  })
  return { unitKey, images }
}

/**
 * Reads a unit's floor plan images into structured room data (lib/floor-plans/, see AGENTS.md there).
 * Body: { unitKey, plans: [{ assetId, label }] }, main plan first. Nothing is saved; the editor previews the result.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireClientToolsSession()
  } catch {
    return errorJson('Unauthorized', 'unauthorized', 401)
  }

  const { id } = await params
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return errorJson('Invalid listing id', 'bad_request', 400)

  let parsed: { unitKey: string; images: FloorPlanInput[] }
  try {
    parsed = parseBody(await request.json())
  } catch (error) {
    return errorJson(error instanceof Error ? error.message : 'Invalid request', 'bad_request', 400)
  }

  try {
    return NextResponse.json(await readFloorPlan({ listingId: id, unitKey: parsed.unitKey, images: parsed.images, signal: request.signal }))
  } catch (error) {
    if (error instanceof AiReadError) {
      console.error(`Floor plan read failed for listing ${id} (${error.code}):`, error.message)
      return errorJson(error.message, error.code, error.status)
    }
    throw error
  }
}
