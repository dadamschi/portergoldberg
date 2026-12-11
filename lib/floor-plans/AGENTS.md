# Floor plans: reading unit plans into the listing editor

Instructions for agents changing the floor plan process. Read all of it before editing anything here or in
`components/listing-editor/floor-plans/`.

## Files

| File | Role |
|------|------|
| `lib/floor-plans/reading.ts` | Client-safe: which images a unit sends (`floorPlanInputs`), the plan-set key, validation (`parseFloorPlanReading`), size formatting, overwrite preview, `applyFloorPlanReading`, `attachFloorPlan` |
| `lib/floor-plans/reader.ts` | Server-only: fetch images, prompt, schema, model call, level counting (`levelsFromDrawings`), output parsing |
| `app/api/listings/[id]/floor-plan/route.ts` | `POST { unitKey, plans: [{ assetId, label }] }` → `{ reading, warnings, usage }`. Saves nothing |
| `components/listing-editor/floor-plans/FloorPlanReader.tsx` | "Read floor plan" button, preview, overwrite list, Apply / Discard, usage line |
| `components/listing-editor/floor-plans/FloorPlanLoader.tsx` | Waiting animation |
| Shared | `lib/ai-gateway.ts` (model id, prices, Gateway error mapping), `lib/ai-result.ts` (`AiReadError`, usage) |

`UnitsEditor.tsx` mounts the reader inside each unit's "Room dimensions" field, keyed by `floorPlanSetKey(unit)`.
The source-material intake (`SourceMaterialPanel.tsx`) never reads plans: it sends floor plan images it finds to a
unit with `attachFloorPlan`, and the agent reads them here.

## Inputs

- The unit's main `floorPlan` first, labelled with the unit's `level` (or "Main floor plan"), then each extra plan in
  `floorPlans` with its own label ("Lower level"). At most `MAX_FLOOR_PLAN_IMAGES` (6).
- Images are Sanity image assets. The server fetches them from the CDN as JPEG, 2000px wide (`fit=max`), never
  from a client-supplied URL; only asset ids are accepted.

## Pipeline

1. **Fetch**: `reader.ts` downloads each plan by asset id (rejects non-JPEG, empty or >8 MB responses).
2. **Model**: one `generateText` call with `Output.object` and the JSON schema in `reader.ts`; images are labelled
   "Image N: <label>" so the model knows which drawing is which level.
3. **Validate**: `parseFloorPlanOutput` → `parseFloorPlanReading`. Anything malformed throws `AiReadError`
   (`invalid_model_output`) with the reply quoted; `canReadImages: false` throws `model_cannot_read`. Never return a
   partial or patched-up reading.
4. **Level counting**: `levelsFromDrawings` counts drawings classified `interior` in code. The model's own level
   count is not asked for and never trusted.
5. **Preview**: `FloorPlanReader` shows the reading laid out like the public unit block, size-format warnings, and
   every existing value that Apply would replace.
6. **Human check**: the agent compares every size with the plan. The UI says so; keep that message.
7. **Apply**: `applyFloorPlanReading` replaces the unit's room list and fills residence type, summary, beds, baths
   and interior sq ft (empty reading values keep the unit's value). Nothing is stored until the editor's
   **Save changes**. The reader waits for plan uploads to finish and resets when the plan images change.

## Rules learned (keep them)

- Roof decks, garage roof decks, terraces, balconies, patios, yards and garages are **not levels**. A sheet often
  draws a roof deck beside the unit; it is `outdoor`. Only interior floors count.
- Sizes are `width × depth` in the site's form: `16′ × 20′` (prime ′, spaced ×), inches kept when printed
  (`11′4″ × 12′`). `normalizeRoomSize` converts `16' x 20'`; anything else becomes a warning, not a guess.
- The room list is dynamic per unit, in plan order (lower to upper level, front to back). Do not force a fixed set of
  rooms.
- Room names are sentence case: "Primary bedroom", "Bedroom 2", "Rear terrace". The model often answers in title
  case, so `sentenceCaseRoom` enforces it in code (words with digits or all capitals are kept).
- Skip closets, halls and rooms without printed dimensions.
- Beds and baths may be left empty: plans often don't show them clearly. Don't trust or derive them when unclear;
  baths are full baths plus 0.5 per powder room only when the plan shows the fixtures.
- Interior sq ft only when printed on the plan.

## Model and cost

- `google/gemini-2.5-flash` through the Vercel AI Gateway (`READER_MODEL` in `lib/ai-gateway.ts`), the only vision +
  structured-output model on the free Gateway tier. About 10–20 s and about $0.006 per plan; the usage line under
  each preview shows the real tokens and cost.
- Auth: Vercel OIDC on deployments; locally `VERCEL_OIDC_TOKEN` from `vercel env pull` (expires after ~12 h) or
  `AI_GATEWAY_API_KEY`.
- Hermes (the self-hosted interview agent) was tried first and is not used for plans: 76–290 s per plan, Cloudflare
  524 timeouts, and only 3–4 of 11 sizes right on the test plan.

## Accuracy expectations

Readings get roughly 70–90% of sizes right; small digits are the usual misses (e.g. on 2026-12-11 Unit 1N came back
with Family room 17′ × 10′, Bedroom 2 10′ × 11′, Rear terrace 26′ × 10′ and Garage roof deck 36′ × 18′: 7 of 11 right).
Room names and level counts are reliable; room order is not always plan order. That is why Apply is always a human step and the preview says to check every size.

## How to test

- Pure functions (`normalizeRoomSize`, `parseFloorPlanReading`, `levelsFromDrawings`, `parseFloorPlanOutput`,
  `applyFloorPlanReading`, `attachFloorPlan`) can run with `npx tsx` and no network.
- UI: mock `POST **/floor-plan` in Playwright; don't spend model calls on UI tests.
- Live check (one call, ~$0.006): Unit 1N of 1658 N Burling. Expected: two levels, and
  Living / dining room 16′ × 20′, Kitchen 10′ × 16′, Family room 17′ × 15′, Primary bedroom 13′ × 16′,
  Bedroom 2 16′ × 11′, Bedroom 3 12′ × 11′, Rec room 18′ × 12′, Laundry 7′ × 9′, Rear terrace 26′ × 19′,
  Front terrace 26′ × 9′, Garage roof deck 35′ × 18′. The garage roof deck must not make it three levels.
- Never test against a real listing's saved data: use a throwaway listing, or block `POST **/client/listings/**`
  in Playwright, and delete any test assets afterwards.

## Don't

- Don't auto-apply or auto-save a reading, or apply it without the overwrite preview.
- Don't let the general source-material reader or the interview read sizes off drawings; plans come here.
- Don't trust a model-reported level count, or count outdoor drawings as levels.
- Don't accept client-supplied image URLs (only Sanity asset ids), or send plans to Hermes.
- Don't add fallbacks that hide a bad reading (default sizes, guessed beds/baths); throw `AiReadError` instead.
- Don't switch models without re-running the Unit 1N check and updating the prices in `lib/ai-gateway.ts`.
