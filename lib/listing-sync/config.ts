/**
 * Where the sync routes may write. On Vercel production: the site's dataset, HubSpot write, and an explicit
 * HubSpot record allowlist (`LISTING_SYNC_HUBSPOT_ALLOW_RECORDS`: approved ids, or `all` at rollout).
 * Anywhere else (local `next dev`, Preview): refused unless `LISTING_SYNC_DATASET` names the dataset (never
 * `production`) and the HubSpot mode is set explicitly.
 */

import { parseRecordAllowlist, type HubSpotWriteMode, type RecordAllowlist } from './hubspot-writer'

export type SyncTarget = {
  environment: 'vercel-production' | 'explicit-local'
  dataset: string
  hubspot: { mode: HubSpotWriteMode; allow: RecordAllowlist | null }
}

type Env = Record<string, string | undefined>

function required(env: Env, name: string, why: string): string {
  const value = env[name]?.trim()
  if (!value) throw new Error(`${name} is not set: ${why}`)
  return value
}

export function resolveSyncTarget(env: Env): SyncTarget {
  if (env.VERCEL_ENV === 'production') {
    return {
      environment: 'vercel-production',
      dataset: required(env, 'NEXT_PUBLIC_SANITY_DATASET', 'the sync writes to the site dataset'),
      hubspot: {
        mode: 'write',
        allow: parseRecordAllowlist(required(env, 'LISTING_SYNC_HUBSPOT_ALLOW_RECORDS', 'list the HubSpot record ids the sync may write, or "all"')),
      },
    }
  }
  const dataset = env.LISTING_SYNC_DATASET?.trim()
  if (!dataset) {
    throw new Error(
      `The listing sync refuses to write outside Vercel production (VERCEL_ENV=${env.VERCEL_ENV ?? 'unset'}) ` +
        'unless LISTING_SYNC_DATASET names the dataset (e.g. staging).'
    )
  }
  if (dataset === 'production') throw new Error('LISTING_SYNC_DATASET=production is refused outside Vercel production')
  const hubspotMode = required(env, 'LISTING_SYNC_HUBSPOT', 'set it to "print" (log payloads) or "write"')
  if (hubspotMode !== 'print' && hubspotMode !== 'write') throw new Error(`LISTING_SYNC_HUBSPOT must be "print" or "write", got "${hubspotMode}"`)
  return {
    environment: 'explicit-local',
    dataset,
    hubspot: {
      mode: hubspotMode,
      allow:
        hubspotMode === 'write'
          ? parseRecordAllowlist(required(env, 'LISTING_SYNC_HUBSPOT_ALLOW_RECORDS', 'HubSpot write mode needs the approved record ids'))
          : null,
    },
  }
}
