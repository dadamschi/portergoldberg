# lib/listing-sync/ — HubSpot website_status state machine (Phase 4 backend)

## Purpose & Ownership
- Moves HubSpot Projects (`0-970`, Developments) and standalone SFH/Condo Listings (`0-420`) through
  `website_status`: Generate AI Draft → Draft Ready → Publish to Website → Published → Unpublish, plus Sync Error.
  Logic lives here; `app/api/cron/sync-hubspot-listings/route.ts` and `app/api/listing-sync/run/route.ts` stay thin.
- Upstream: `lib/hubspot/*` (reads), `lib/ai/property-builder.ts` (`buildDrafts`), `lib/ai/fingerprint.ts`
  (`fingerprintBundle`, `compareFingerprints`: A4 owns them; injected as `RunDeps.fingerprints`).
  Downstream: Sanity `development`/`listing` docs, HubSpot write-back, `revalidatePath('/', 'layout')` (publish,
  unpublish, structured changes) or per-page `revalidatePath` (Website Copy changes only).
- HubSpot is the only notification surface (user decision): `website_status` (Draft Ready / Published /
  Sync Error), `ai_sync_notes` and `website_out_of_date`. Add no other channel (chat, email, GitHub issues);
  failed runs end non-2xx.
- Schedule: Vercel Schedules `sync-hubspot-listings` (`vercel.json`, `*/2`, path target, POST, `CRON_SECRET`). Runs can overlap: per-record locks make a later run skip a bundle that is still in progress.

## Non-Negotiable Invariants
- Strict TypeScript, no `any`. Fail loudly: no `.catch(() => null)`. A failed record → `website_status` Sync Error,
  `ai_sync_notes` = step, error, run id; other records carry on; the run ends non-2xx and logs the record link.
  Exception: a failed out-of-date check fails the run but writes no Sync Error (see below).
- The Development drives a building. A unit Listing's own status matters only as Internal Only (excluded) and
  is never overwritten. Packaging & Prep / Off-Market units are never published.
- AI writes drafts only (`lib/ai`), and only on Generate AI Draft: nothing else ever calls the AI. This module
  publishes/unpublishes with Sanity Actions (one transaction per bundle, development before units; unpublish
  units before the development) and otherwise patches only structured fields (`price`, `statusType`,
  `mlsNumber` (listing), `unitsAvailable` (development)) and the Website Copy fields (`copy-sync.ts`,
  `INCREMENTAL_COPY_FIELDS`). Published docs get structured-field patches and a verbatim mirror of the HubSpot Website Copy fields, only while the driver is Published. AI output never reaches a published doc except through Publish to Website.
- Website Copy (user decision 2026-12-16; registry `lib/ai/copy-fields.ts`, mirror `copy-sync.ts`):
  - The HubSpot Website Copy properties are the source of truth. The incremental `copy` step mirrors valid,
    normalized HubSpot text into Sanity: live doc + draft while the driver is Published, the draft only while
    Draft Ready. Value diff after normalization: no change, no write. An empty HubSpot field never clears
    Sanity text. Revalidates only the pages that show changed live copy (building copy: building + every unit).
  - Invalid copy (format, limits) is skipped; the live text stays, and the driver's notes get a "Copy not
    applied" block at the top (it sets `website_out_of_date`). Status is unchanged.
  - Adoption (one time): HubSpot empty, no `pipelineCopy` entry, valid website text (live doc for a Published
    driver) → written into the empty HubSpot field, recorded `adopted` only in write mode. It is the only
    HubSpot copy write outside Generate.
  - Generate writes AI/adopted text only into fields still empty: `hubspot-fields` re-reads the copy
    (`source.readCopy`) right before the write; text typed meanwhile is kept and noted. `copy-backup` records
    `hubspot` sources, plus `ai`/`adopted` only when written in write mode.
  - `pipelineCopy.<driverDocId>` (private): per doc and field the last hash and source, and the last 10 values
    (`scripts/pipeline/copy-history.ts`, print-only unless `--apply --allow-records`).
- Incremental sync (driver Draft Ready or Published), steps `incremental → copy → out-of-date`: structured
  fields go onto every existing doc (drafts, and live docs when published), units excluded in HubSpot come off
  any live page, the Website Copy is mirrored, and the out-of-date check runs.
  Problems on a live doc → Sync Error; on a draft-only doc → logged, left for Publish. Value diff: no change,
  no write. Revalidate only when a live doc changed. `last_synced_at` only for records whose live page changed.
- Publish refuses a slug used by another top-level `development`/`listing` (units: within their parent).
- Every HubSpot write bumps `hs_lastmodifieddate`, so a no-change run must write nothing (that ends the loop).
  Scan window = last scan − 1 h.
- Idempotency: key `<documentId>:<transition>:<website_status changedAt>` in private `pipelineState.<id>`;
  a rerun repeats only unfinished steps; the website_status flip is always the last step. Per-record lock
  `pipelineLock.<id>` (409 → skip; stale → takeover by `ifRevisionId`). Private dotted ids only.
- Website Out of Date (user decision 2026-12-13; `out-of-date.ts`, block text in `payloads.ts`):
  - Generate steps `build → baseline → hubspot-fields → copy-backup → hubspot-status`. `build` computes
    `fingerprintBundle(input)` of the exact input it hands `buildDrafts` (before the AI) and keeps it in its step
    output; `baseline` stores it in `pipelineFingerprint.<driverDocId>` (fingerprint JSON, input time, Generate
    key). `hubspot-fields` writes `website_out_of_date: false` on the driver; the new notes drop the block.
  - The check (Draft Ready / Published drivers): `source.loadInput` (metadata only) → fingerprint →
    `compareFingerprints(stored, current)`. Changes → driver flag `true` + block on top of `ai_sync_notes`
    (rest kept, 4,000 characters); the block lists Website Copy that may mention old facts (never rewritten:
    `copyMayBeStale`) apart from what Generate redoes (`aiRedo`); reverted → flag `false`, block removed; the
    same block body already there →
    no write. No baseline or incomparable (other version, or compare says so) → the current fingerprint is
    adopted without flagging; a flag already set then stays until Generate (`flagCarried`). The flag lives on
    the driver only; the check never calls the AI, never changes Website Status, and a failure is logged and
    fails the run without a Sync Error.
  - Candidates: drivers with an action status, Draft Ready / Published Projects and standalone Listings changed
    in the window, and the Project of any Listing changed in the window (units usually have no status). A
    window check skips the recompute when no bundle record's `hs_lastmodifieddate` changed since the last
    check (`lastCheckJson.recordsModified`).
  - Hourly sweep (`pipelineState.outOfDateSweep`): a new Note with photos does not bump the record's
    `hs_lastmodifieddate` (checked read-only 2026-12-13), so once an hour (start to start) every Draft Ready /
    Published driver gets a full check, `DEFAULT_SWEEP_BATCH` (5) per run until the pending list is empty.
- Request budget (measured 2026-12-13): idle scan 2 HubSpot searches; changed Listing +1 association read;
  bundle 6 + units; `loadInput` (1 + units) association reads + 1 per note + 1 per file; sweep start 2
  searches + 1 per standalone-type Listing. 20 active buildings, 2-minute schedule ≈ 50k requests/day.
- One AI bundle per run (free Gateway: 5 requests/min); no new bundle after 60% of `maxDuration` (800 s).
- Writes: Vercel production only, or an explicit local dataset (`LISTING_SYNC_DATASET`, never `production`).
  HubSpot writes go through `hubspot-writer.ts` only (print mode logs exact payloads), and only to ids in the
  allowlist (`--allow-records` / `LISTING_SYNC_HUBSPOT_ALLOW_RECORDS`). `lib/hubspot/` stays read-only.
- No Next.js-only APIs here (`next/*`): routes inject `revalidatePath`; the CLI has no revalidation.
- Agent-facing behavior (statuses, required fields, what syncs after publish, the out-of-date flag) is
  documented in `docs/hubspot-website-workflow.md`: update it in the same change.

## Key Files & Entry Points
- `run.ts`: `runListingSync(options, deps)` → `RunReport` (scan or one record; sweep, out-of-date results).
- `copy-sync.ts` (pure): `planCopySync` (mirror, adoption, problems), the `pipelineCopy` ledger helpers.
- `transitions.ts` (pure): transitions, steps, keys, value-diff, publish/unpublish/incremental plans, checks,
  slug conflicts. `payloads.ts` (pure): HubSpot property payloads per transition, notes, the out-of-date block
  and `planOutOfDateWrite`. `out-of-date.ts` (pure): baseline docs, check decision, sweep cadence.
- `state.ts`: locks, `pipelineState`, scan watermark, `pipelineFingerprint.<id>`, sweep state,
  `pipelineCopy.<id>` (`readCopyLedger`, `writeCopyLedger`).
  `sanity.ts`: `SyncClient` (the part of `SanityClient` used), doc reads + action/mutation commits.
- `source.ts`: `HubSpotSource` (live HubSpot; the CLI adds a fixture source). `hubspot-writer.ts`: batch update,
  207 → throw with failed ids. `revalidate.ts`, `route-runner.ts`, `config.ts`, `auth.ts`.
- CLI (force-add): `scripts/pipeline/sync.ts` (`--sweep`, `--no-sweep`, `--sweep-batch`; counts HubSpot
  requests); `scripts/pipeline/copy-history.ts` (Website Copy backup); checks `scripts/pipeline/check-sync.ts` with the in-memory `scripts/pipeline/sync-test-harness.ts`.

## Verification Checklist
```bash
npm run typecheck && npm run lint && npm run build
npx tsx scripts/pipeline/check-sync.ts && npx tsx scripts/pipeline/check-pure.ts
npx tsx scripts/pipeline/sync.ts --fixture scripts/pipeline/fixtures/1658-burling-test.json --files <dir> \
  --dataset staging --hubspot print --status generate_ai_draft --changed-at <iso>
npx tsx scripts/pipeline/sync.ts --record 614298869294 --object 0-970 --dataset staging --hubspot print
npx tsx scripts/pipeline/sync.ts --scan --dataset staging --hubspot print --dry-run
npx tsx scripts/pipeline/sync.ts --scan --dataset staging --hubspot print --sweep   # full out-of-date sweep now
```
- A record or scan run on a driver in Generate AI Draft calls the AI (also with `--dry-run`): check the status first.
- Cron route locally: no/wrong `Authorization: Bearer $CRON_SECRET` → 401; right one → runs.
- `--hubspot write` needs `--allow-records <ids>` and the user's approval for those records.

## Do Not Touch
- `lib/hubspot/*` beyond reads, `lib/hubspot.ts`, `lib/ai/*` beyond the documented wiring, `components/`,
  newsletter files and sync, HubSpot marketing lists, the site's 404/error alert helpers,
  the production dataset (tests use `staging`), Studio deploys.
