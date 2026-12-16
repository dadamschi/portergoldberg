# lib/hubspot/ — HubSpot Listings & Developments read + attachment ingestion (Phase 2)

## Purpose & Ownership
- Reads HubSpot Listings (`0-420`) and Developments (object type set in `object-types.ts`), resolves a
  parent Development + child unit Listings into one bundle, and pulls its private files: File properties
  (Listing `floor_plan` + `brochure`, Project `brochure`) are the primary input, Note attachments the secondary one.
- Upstream: HubSpot CRM v3/v4 and Files v3, private app token `HUBSPOT_API_KEY` (scopes: listings read, projects
  read + schemas read, files read + files.ui_hidden.read). Developments = HubSpot Projects `0-970` (user decision).
- HubSpot is the agents' only editing surface: property labels/descriptions are written for them.
- Downstream: Phase 3 (`lib/ai/`) consumes bundles + downloaded files; Phase 4 (`lib/listing-sync/`) calls the
  `website_status` search/history helpers. Write-back to HubSpot lives in `lib/listing-sync/hubspot-writer.ts`.
- `lib/hubspot.ts` (contacts, lists, newsletters) is a separate legacy module. `@/lib/hubspot` must keep resolving
  to it: never add `lib/hubspot/index.ts`. Import from this folder by file, e.g. `@/lib/hubspot/bundle`.

## Non-Negotiable Invariants
- Read-only: `http.ts` only sends GET, plus two POST reads: `/crm/v3/objects/{type}/search` and
  `/crm/v4/associations/{from}/{to}/batch/read`. No other verbs or POST paths live here.
- Strict TypeScript, no `any`. Every API response is validated in `parse.ts` helpers; shape drift throws.
- Fail loudly: no `.catch(() => null)`, no `|| ''` defaults on API data, no fallback between object types.
  A 403 names the missing scope. A 404 attachment, unknown dropdown value or non-numeric number throws.
- Parent Development owns shared building data; a child Listing overrides unit fields only.
- Publishing is driven by the Development's `website_status`. Units set to Internal Only are excluded, and
  Packaging & Prep / Off-Market units are never published (`listingPublishEligibility`). Total units and units
  available are computed from associated Listings (`computeDevelopmentUnitCounts`), never stored.
- Signed file URLs expire and act as credentials: never log or persist them.
- The `floor_plan` File property is the primary floor plan input. Files in File properties are forced to
  floorplan/brochure (`websiteUse: upload`, source `property`); a wrong format throws. A file that is both a
  property value and a note attachment is listed once and the property decides its class.
- Note attachments are classified deterministically (`classify.ts`). Only `websiteUse: upload` may be uploaded;
  spec sheets are AI inputs only; `unclassified` is never used (record attachments include legal docs).
- Property names, types and dropdown values come only from `listing-properties.ts` (user-approved design).
  Built-ins in `BUILT_IN_PROPERTIES_REUSED` are read, never duplicated; Project `hs_name` is the building name AND
  street address (`building_address` archived); `hs_pipeline*` stay with agents; `jameson_brochure_link` is not read.
- Listing `rooms_override` (textarea) is read raw; `lib/ai/floorplan/override.ts` parses it to replace the AI rooms.
- Website Copy properties (group `website_copy`; `DEVELOPMENT_COPY_PROPERTIES`, `LISTING_COPY_PROPERTIES`) are read
  raw into each record's `copy` bag; a copy property missing from the portal throws. `fetchDevelopmentCopy` /
  `fetchListingCopy` re-read them (search by `hs_object_id IN`). Formats and limits live in `lib/ai/copy-fields.ts`.
- No Next.js-only APIs (`next/*`, `cookies()`, `revalidatePath`). Downstream, for reference: AI writes only to
  `drafts.<id>`. Published docs get structured-field patches and a verbatim mirror of the HubSpot Website Copy fields, only while the driver is Published. AI output never reaches a published doc except through Publish to Website.

## Key Files & Entry Points
- `http.ts` — `hubspotGet`, `hubspotSearch`, `HubSpotApiError` (status, category, correlationId, scope hint).
- `parse.ts` — boundary validators (`expectObject`, `expectString`, ...), `HubSpotResponseShapeError`.
- `object-types.ts` — `LISTING_OBJECT`, `DEVELOPMENT_OBJECT` (the single place that sets the Development type),
  scope hints, association type IDs. `companies.ts` — Project → Company (Primary 1299, else the only one;
  several without a Primary throw) = bundle `company`; `HALCYON_COMPANY_IDS` (both Halcyon companies).
- `listing-properties.ts` — property catalog, dropdown unions (`WebsiteStatus`, `ListingStatus`, ...),
  `BUILT_IN_PROPERTIES_REUSED`, `COMPUTED_NOT_STORED`, `buildPropertyCreatePayload`, `buildPropertyGroupPayload`.
- `records.ts` — `getPropertyDefinitionNames`, `fetchListing`, `fetchDevelopment`, `listListings`, `listDevelopments`,
  `search{Listings,Developments}ByWebsiteStatus` (status IN, `modifiedSince`), `fetchWebsiteStatusChange` (history).
- `associations.ts` — `listAssociatedIds` (paginated v4).
- `bundle.ts` — `resolveBundle({ objectType, recordId })` → `standalone` or `development` bundle;
  `listingPublishEligibility`, `computeDevelopmentUnitCounts`.
- `attachments.ts` — `collectBundleAttachments` (File properties then notes, deduped by fileId),
  `listingsWithoutFloorplan` (counts the property and notes), `downloadAttachment` (size + MD5 vs `fileMd5` or the
  CDN's MD5 ETag: HubSpot's `fileMd5` did not match the bytes of File-property uploads on 2026-12-13).
- `classify.ts` — `classifyFromProperty` (forced) and `classifyAttachment` →
  `floorplan | spec_sheet | photo | brochure | unclassified` + `websiteUse`.
- CLIs (gitignored `scripts/`, force-add to track): `scripts/hubspot-listing-dry-run.ts`,
  `scripts/hubspot-listing-properties.ts`.

## Verification Checklist
```bash
npm run typecheck && npm run lint && npm run build
# Read-only dry run (tree, found/missing properties, file manifest)
npx tsx scripts/hubspot-listing-dry-run.ts --object 0-970 --id 614298869294   # test Project "123 Test Project"
npx tsx scripts/hubspot-listing-dry-run.ts --object 0-420 --id 566805651052
npx tsx scripts/hubspot-listing-dry-run.ts --object 0-970 --list
# Download private attachments (requires --out outside the repo)
npx tsx scripts/hubspot-listing-dry-run.ts --object 0-420 --id <listingId> --download --out /tmp/hubspot-files
# Print property payloads (no HubSpot writes); --check compares with existing definitions (GET only)
npx tsx scripts/hubspot-listing-properties.ts --object all
npx tsx scripts/hubspot-listing-properties.ts --object listings --check
```
- `--apply` on the properties script writes to HubSpot: run it only after the user explicitly approves.
- Exit gate: dry run resolves a test Development with child units and downloads a private floor plan (PNG/JPG
  or PDF), with zero HubSpot or Sanity writes.

## Do Not Touch
- `lib/hubspot.ts` behavior (contacts, lists, subscriptions, vendor fetch, bulk email).
- Newsletter sync (`app/api/newsletters/`, `scripts/sync-newsletter-to-hubspot.ts`, newsletter templates).
- HubSpot marketing lists, contact properties, published listing pages and `lib/queries.ts` behavior.
- `studio/`, `types/index.ts`, `lib/ai/`, `components/` (owned by other phases).
