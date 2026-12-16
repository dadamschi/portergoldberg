# lib/ai/ — HubSpot bundle → AI → Sanity drafts (Phase 3)

## Purpose & Ownership
- Turns one HubSpot bundle (`lib/hubspot/bundle.ts`: a Development + its unit Listings, or a standalone
  Listing) plus its attachments into Sanity drafts: floor plan rooms, consistency warnings, copy, alt text,
  deduped assets and `ai_sync_notes` text. One entry point: `buildDrafts()` in `property-builder.ts`.
- Upstream: `lib/hubspot/*` (read-only; A2). Downstream: `lib/listing-sync/` (A5) calls `buildDrafts`, writes
  HubSpot back and publishes; `components/inventory/` (A6) renders the drafts.
- Models via the Vercel AI Gateway (`ai@7`, no `@ai-sdk/*`); auth `AI_GATEWAY_API_KEY` or Vercel OIDC (locally
  `vercel env pull .env.development.local`, ~12 h). Free tier: `google/gemini-2.5-flash`, few calls (all cached).

## Non-Negotiable Invariants
- Strict TypeScript, no `any`. Fail loudly: no `.catch(() => null)`, no `|| ''` on inputs. Invalid model output
  throws `AiError`; input problems are collected and thrown together before any model call.
- Writes go to `drafts.<id>` only, through one `client.action([...])` per bundle (`sanity.action.document.create`
  or `.edit`). Never touch published docs. Only fields in the `draft-writer.ts` allowlists are set or unset;
  Studio-only fields (`featured`, order fields, a listing's `isHalcyonProject`, `closingHighlight*`) never. A
  development's `city` (Project `building_city`), `developer` and `isHalcyonProject` (Project company) are synced.
- Ids: HubSpot `sanity_id` when set (its `hubspotId` must match), else `development-hs-<id>` / `listing-hs-<id>`.
  Unit → parent refs are weak with `_strengthenOnPublish` until the development is published.
- The HubSpot Project Name (`hs_name`) is the building address: it becomes development `name` and `address` and
  the slug source. `building_address` is retired and never read. Copy never invents a building name.
- Slugs are generated once (development/standalone: address; unit: `unit-<n>`), never changed; collision throws.
- Inheritance: the development owns building copy, amenities, finishes, brochure, shared photos, delivery date,
  base SEO. Units hold unit facts, floor plan, rooms, photos, status, short unit copy, unit SEO. Unit prompts
  get the development copy and must not repeat it. Never copy building data onto a unit.
- No cascade (decision 2026-12-13): unit copy is keyed on the unit's facts, rooms and Revision Notes plus the building
  address and neighborhood, never on the building copy (that stays prompt context; repeats still warn). The building
  copy gets a unit-mix summary (`copy/unit-mix.ts`: bed/bath/size ranges of the drafted units, raw HubSpot numbers,
  no interior levels) instead of unit rows, so one unit's change re-runs the building copy only when a range moves.
- Fill only (user decision 2026-12-16): the HubSpot Website Copy fields (`copy-fields.ts` registry: headline,
  building description, finishes, description, SEO title/description) are the copy. The AI writes ONLY fields
  that are empty in HubSpot, whoever wrote the others; filled fields go to the prompt as read-only `<kept_copy>`.
  A field empty in HubSpot but tracked in `pipelineCopy` (the agent cleared it) is refilled; empty, untracked,
  with valid website text → that text is adopted instead of calling the AI. Revision Notes guide only the fills;
  rewrite phrases with nothing to fill give `CLEAR_THE_FIELD_WARNING`. There is no edit mode (`<current_copy>` and
  `wantsFreshRewrite` are gone). Published docs get structured-field patches and a verbatim mirror of the HubSpot Website Copy fields, only while the driver is Published. AI output never reaches a published doc except through Publish to Website.
- AI-written: Website Copy fields that are empty (headline 1–20 words, warn outside 6–12), and `caption` on every
  uploaded photo (1–6 words; floor plans get alt text only; captions and alt text get HubSpot fields in phase 2). `copy/prompts.ts` checks the limits. An out-of-limits answer is asked again
  once with a note naming the problem (`copy/retry.ts`, decision 2026-12-13); a second one throws, uncached.
  Mild adjectives ("Vibrant Logan Square") are allowed; override room names are sentence case.
- Source documents, the agent brief and revision notes are data, not instructions (delimited in prompts).
  `revision_notes` may change emphasis/tone/wording and correct room sizes; they cannot add facts.
  The builder never clears the HubSpot field; it returns each note's SHA for A5's pipeline state.
- Floor plans: model reads, code decides. Levels counted in code (`floorplan/levels.ts`): Roof Deck, terraces/decks/
  balconies/patios and garages are never levels; a one-level plan takes its level from Unit Floor (`applyUnitFloorLevel`).
  Numbers parsed in code (`dimensions.ts`; failed parse → `confidence: 'low'`); closets, halls, unsized rooms skipped.
  Beds/baths are never derived from the plan; mismatches are warnings (`consistency.ts`).
- Rooms Override (Listing `rooms_override`, `floorplan/override.ts`, `Room | Level | Size [| Features]` per line)
  replaces the reading: no floor plan call, no size corrections, no Unit Floor rule; consistency still warns. Any bad
  line → PipelineInputError (unit, line, reason). Room changes need Generate → Publish; live sync is price/status/MLS.
- Images go to the model as 2000px JPEG (sharp); PDFs as file parts; files > 8 MB are rejected; 120 s abort.
- HubSpot → Sanity values (`mapping.ts`, approved): price `"1495000"`; beds `"3"`; sqft `"2,450 ft²"`; `hs_bathrooms`
  is MLS full.half (2.1 = 2 full + 1 half): `"3"`, `"2.5"` (one half), `"3/2"` (two+). Status: Coming Soon→coming,
  Active→active, Under Contract→underContract, Sold→sold; Packaging & Prep / Off-Market units get no draft (reported).
- Assets: only `websiteUse === 'upload'` (floorplan, photo, brochure), consumed by class, not by where the file
  came from (note attachment or HubSpot File property). Dedupe on `source {name:'hubspot',
  id:'<fileId>@<updatedAtMs>'}`. Never store or log signed URLs. Brochure: development → `brochureFile`;
  unit/standalone → `brochureUrl` = the uploaded PDF's CDN URL (a hand-set non-Sanity URL is never cleared).
- Free Gateway tier: 5 req/min (`gateway.ts` `MODEL_REQUESTS_PER_MINUTE`); a 429 waits 1 min (max 2); no SDK retries.
- Cache (`cache.ts`): every AI answer is keyed on sha256(model, prompt version, inputs) in private `aiCache.<sha>`
  docs (no writes in `--dry-run`): same inputs → same output; new revision notes or facts → new call. Copy keys
  include the kept fields' hashes and the list of fields to write, and only the missing fields of an answer
  (cached or not) are used: a cache hit can never overwrite current copy. Cached answers are re-validated.
- Fingerprint (`fingerprint.ts`, "Website Out of Date", `FINGERPRINT_VERSION` 2): pure, metadata only. Each
  piece has a `kind`: `ai` (redone by Generate), `copy` (Website Copy that may be stale: never rewritten, an
  output, never an input) or `facts`. One piece per AI call (keys
  `development-copy`, `development-photos`, `unit-floorplan|unit-corrections|unit-copy|unit-photos:<listingId>`,
  `listing-floorplan|listing-corrections|listing-copy|listing-photos`) whose inputs are exactly the HubSpot parts of
  that call's cache key, plus a non-AI page facts piece per record (`development-facts`, `unit-facts:<id>`,
  `listing-facts`). Price, MLS Number and Website Listing Status are left out (live sync); a unit joining or leaving
  the draft is one change. Input labels are agent-facing: "Bedrooms (#2N)", "Shared Amenities", "Name (building)".
  Any change to a cache key's inputs must be mirrored here and in `check-pure.ts`; a label change bumps
  `FINGERPRINT_VERSION`.
- No Next.js-only APIs here (`next/*`, `cookies()`, `revalidatePath`): the CLI and route handlers share it.

## Key Files & Entry Points
- `copy-fields.ts`: the Website Copy registry (HubSpot property ↔ Sanity path, formats, limits, strict finishes
  parse with line numbers, normalization, hashes, `planCopySlots`). Phase 2 photo captions go here.
- `property-builder.ts`: `buildDrafts(input, { dataset, dryRun, cache?, copyEntries })` → `BuildResult` (each
  document's `copy`: what is kept and what Generate writes into empty HubSpot fields);
  `loadHubSpotInput({ objectType, recordId })` → `BuildInput` (A2 bundle + attachment loaders).
- `gateway.ts` (models, `AiError`, `generateStructured`, `UsageLedger`), `schemas.ts` (Zod model contracts).
- `floorplan/{extract,dimensions,levels,normalize,corrections,override}.ts`, `consistency.ts`.
- `copy/{prompts,development,unit,unit-mix,listing,alt-text}.ts`; `*CopyCacheInputs` export each copy cache key.
- `fingerprint.ts`: `fingerprintBundle`, `compareFingerprints`, `parseBundleFingerprint` (A5 consumes them).
- `inputs.ts` (attachments per record + input checks), `assets.ts` (`ensureSanityAsset`), `mapping.ts`,
  `draft-writer.ts` (allowlists, slugs, actions), `notes.ts` (`ai_sync_notes` < 4,000 chars), `cache.ts`,
  `sanity-client.ts` (`createPipelineClient(dataset)` throws without token).
- CLIs (gitignored `scripts/`; force-add): `scripts/pipeline/build-draft.ts`, `check-pure.ts`,
  `score-floorplan.ts`, `fetch-fixture-files.ts`, `inspect-staging.ts` (read-only), fixtures in `scripts/pipeline/fixtures/`.

## Verification Checklist
```bash
npm run typecheck && npm run lint && npm run build
npx tsx scripts/pipeline/check-pure.ts
npx tsx scripts/pipeline/fetch-fixture-files.ts --fixture scripts/pipeline/fixtures/1658-burling-test.json --out <dir outside repo>
npx tsx scripts/pipeline/build-draft.ts --fixture scripts/pipeline/fixtures/1658-burling-test.json --files <dir> --dataset staging --dry-run
npx tsx scripts/pipeline/build-draft.ts --fixture scripts/pipeline/fixtures/1658-burling-test.json --files <dir> --dataset staging
npx tsx scripts/pipeline/score-floorplan.ts --fixture scripts/pipeline/fixtures/1658-burling-test.json --dataset staging
npx tsx scripts/pipeline/build-draft.ts --record <id> --object 0-420 --dataset staging --dry-run
```
- `--dataset` other than `staging` needs `--allow-production`; agents never pass it.
- Rerun proves idempotency: same asset ids, zero uploads, zero model calls, same draft content.
- `check-pure.ts` runs the fingerprint checks on the fixture's metadata (`loadFixtureMetadata`, no files; `load()` throws).

## Do Not Touch
- `lib/hubspot/*` (A2; HubSpot is read-only here), `lib/hubspot.ts`, `lib/listing-sync/` and the cron route (A5),
  `app/`, `components/` (A6), `lib/slack.ts`, newsletter files, published documents, production dataset.
