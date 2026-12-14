# lib/listing-sync/ — HubSpot website_status state machine (Phase 4 backend)

## Purpose & Ownership
- Moves HubSpot Projects (`0-970`, Developments) and standalone SFH/Condo Listings (`0-420`) through
  `website_status`: Generate AI Draft → Draft Ready → Publish to Website → Published → Unpublish, plus Sync Error.
  Logic lives here; `app/api/cron/sync-hubspot-listings/route.ts` and `app/api/listing-sync/run/route.ts` stay thin.
- Upstream: `lib/hubspot/*` (reads), `lib/ai/property-builder.ts` (`loadHubSpotInput`, `buildDrafts`).
  Downstream: Sanity `development`/`listing` docs, HubSpot write-back, `revalidatePath('/', 'layout')`.
- HubSpot is the only notification surface (user decision): `website_status` (Draft Ready / Published /
  Sync Error) and `ai_sync_notes`. Add no other channel (chat, email, GitHub issues); failed runs end non-2xx.
- Schedule: Vercel Schedules `sync-hubspot-listings` (`vercel.json`, `*/2`, path target, POST, `CRON_SECRET`). Runs can overlap: per-record locks make a later run skip a bundle that is still in progress.

## Non-Negotiable Invariants
- Strict TypeScript, no `any`. Fail loudly: no `.catch(() => null)`. A failed record → `website_status` Sync Error,
  `ai_sync_notes` = step, error, run id; other records carry on; the run ends non-2xx and logs the record link.
- The Development drives a building. A unit Listing's own status matters only as Internal Only (excluded) and
  is never overwritten. Packaging & Prep / Off-Market units are never published.
- AI writes drafts only (`lib/ai`). This module publishes/unpublishes with Sanity Actions (one transaction per
  bundle, development before units; unpublish units before the development) and patches published docs only
  for structured fields: `price`, `statusType`, `mlsNumber` (listing), `unitsAvailable` (development).
- Publish refuses a slug used by another top-level `development`/`listing` (units: within their parent).
- Incremental sync value-diffs HubSpot against Sanity; writing `last_synced_at` bumps `hs_lastmodifieddate`,
  so a no-change diff must write nothing (that ends the loop). Scan window = last scan − 1 h.
- Idempotency: key `<documentId>:<transition>:<website_status changedAt>` in private `pipelineState.<id>`;
  a rerun repeats only unfinished steps; the website_status flip is always the last step. Per-record lock
  `pipelineLock.<id>` (409 → skip; stale → takeover by `ifRevisionId`). Private dotted ids only.
- One AI bundle per run (free Gateway: 5 requests/min); no new bundle after 60% of `maxDuration` (800 s).
- Writes: Vercel production only, or an explicit local dataset (`LISTING_SYNC_DATASET`, never `production`).
  HubSpot writes go through `hubspot-writer.ts` only (print mode logs exact payloads), and only to ids in the
  allowlist (`--allow-records` / `LISTING_SYNC_HUBSPOT_ALLOW_RECORDS`). `lib/hubspot/` stays read-only.
- No Next.js-only APIs here (`next/*`): routes inject `revalidatePath`; the CLI has no revalidation.
- Agent-facing behavior (statuses, required fields, what syncs after publish) is documented in
  `docs/hubspot-website-workflow.md`: update it in the same change.

## Key Files & Entry Points
- `run.ts`: `runListingSync(options, deps)` → `RunReport` (scan or one record).
- `transitions.ts` (pure): transitions, steps, keys, value-diff, publish/unpublish/incremental plans, checks,
  slug conflicts, notes. `payloads.ts` (pure): HubSpot property payloads per transition.
- `state.ts`: locks, `pipelineState`, scan watermark. `sanity.ts`: doc reads + action/mutation commits.
- `source.ts`: `HubSpotSource` (live HubSpot; the CLI adds a fixture source). `hubspot-writer.ts`: batch update,
  207 → throw with failed ids. `revalidate.ts`, `route-runner.ts`, `config.ts`, `auth.ts`.
- CLI (force-add): `scripts/pipeline/sync.ts`; pure checks `scripts/pipeline/check-sync.ts`.

## Verification Checklist
```bash
npm run typecheck && npm run lint && npm run build
npx tsx scripts/pipeline/check-sync.ts && npx tsx scripts/pipeline/check-pure.ts
npx tsx scripts/pipeline/sync.ts --fixture scripts/pipeline/fixtures/1658-burling-test.json --files <dir> \
  --dataset staging --hubspot print --status generate_ai_draft --changed-at <iso>
npx tsx scripts/pipeline/sync.ts --record 614298869294 --object 0-970 --dataset staging --hubspot print
npx tsx scripts/pipeline/sync.ts --scan --dataset staging --hubspot print --dry-run
```
- Cron route locally: no/wrong `Authorization: Bearer $CRON_SECRET` → 401; right one → runs.
- `--hubspot write` needs `--allow-records <ids>` and the user's approval for those records.

## Do Not Touch
- `lib/hubspot/*` beyond reads, `lib/hubspot.ts`, `lib/ai/*` beyond the documented wiring, `components/`,
  newsletter files and sync, HubSpot marketing lists, the site's 404/error alert helpers,
  the production dataset (tests use `staging`), Studio deploys.
