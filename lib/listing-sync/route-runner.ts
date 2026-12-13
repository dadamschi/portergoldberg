/**
 * Shared wiring for the cron and manual routes: config from env (refuses writes outside Vercel production
 * unless a local dataset is named), live HubSpot source, writer, Slack sink, then one run. The route passes
 * its revalidator because `revalidatePath` is a Next.js API this folder does not import.
 */

import { resolveSyncTarget } from './config'
import { createHubSpotWriter } from './hubspot-writer'
import { createSlackSink } from './notify'
import { parseSiteUrl } from './payloads'
import type { Revalidator } from './revalidate'
import { runListingSync, type RunReport, type RunTarget } from './run'
import { createLiveHubSpotSource } from './source'

/** Vercel Pro limit used by both routes (`export const maxDuration = 800`). */
export const SYNC_MAX_DURATION_SECONDS = 800

export async function runSyncFromRoute(target: RunTarget, revalidator: Revalidator): Promise<RunReport> {
  const config = resolveSyncTarget(process.env)
  const siteUrl = parseSiteUrl(process.env.PIPELINE_SITE_URL)
  const log = (line: string) => console.log(`[listing-sync] ${line}`)
  return runListingSync(
    { target, dataset: config.dataset, dryRun: false, siteUrl, maxDurationMs: SYNC_MAX_DURATION_SECONDS * 1000 },
    {
      source: createLiveHubSpotSource(),
      writer: createHubSpotWriter({ mode: config.hubspot.mode, allow: config.hubspot.allow, log }),
      slack: createSlackSink(config.slack, log),
      revalidator,
      log,
    }
  )
}
