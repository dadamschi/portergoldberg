# AGENTS.md: Property pages and draft preview (`components/inventory/`)

Contract for agents changing the public property pages and the HubSpot draft preview.
History and general docs go to the Obsidian vault. Schema contract: `studio/schemas/AGENTS.md`.

## Purpose & Ownership

- Owns `/inventory/[slug]` (a development, or a standalone SFH/condo: one slug namespace),
  `/inventory/[slug]/[unit]` (a unit under its development), the development cards on `/inventory`
  and `/halcyon-development`, and the preview routes `/client/preview/[id]` and `/client/preview/exit`.
- Upstream: `development` and `listing` docs written by the sync (`lib/ai/`, `lib/listing-sync/`).
  This folder only reads. HubSpot's `website_preview_url` is `/client/preview/<sanityId>`.
- Downstream: sitemap (`app/sitemap.ts`), `public/llms.txt`, breadcrumb JSON-LD.

## Non-Negotiable Invariants

- Strict TypeScript, no `any`. Fail loudly: no `.catch(() => null)`, no empty-array fallbacks on
  fetch errors (ISR keeps serving the last good page). Unknown slug: `notFound()`. Two docs with one
  slug, or a room with an unknown level: throw.
- Server Components by default. Queries live in `lib/queries.ts` (`defineQuery`, `imageFragment`),
  types in `types/index.ts`, path and display helpers in `lib/inventory.ts`.
- The parent development owns shared building data. Unit pages read it through `parentDevelopment->`
  at query time. Never copy building copy onto a unit or into a unit query result by hand.
- A development's name is normally its street address. Show it through `developmentNaming()` (title,
  breadcrumb, JSON-LD, `<title>`, kickers) so the address appears once; a distinct name still works.
- Units never appear in grids: `ALL_LISTINGS_QUERY`, `HOME_PAGE_QUERY` and `HALCYON_LISTINGS_QUERY`
  keep `!defined(parentDevelopment)`. A development shows as one card, "N of M available".
  Available = units with `statusType` in `active | coming` (`AVAILABLE_STATUSES`). M = published units.
- Draft content only through `getRequestClient()` (`lib/sanity/fetch-client.ts`): draft mode on AND
  a valid internal-tools session, else redirect to login. Pages must not use `client` directly.
- Draft mode pages are `noindex` (`previewRobots()`), show `DraftModeBanner`, and are never cached.
- The preview route calls `requireClientToolsSession()` even though middleware gates `/client/*`,
  and redirects only to a path computed from the doc, never to a URL from the request.
- Rooms are grouped by level in `ROOM_LEVEL_ORDER` (Lower Level, Main Level, 2nd Floor, 3rd Floor,
  Roof Deck last). `confidence` is internal: never render it.
- A standalone page needs a slug AND `listingType` sfh|condo (`standaloneListingPath`). Pre-pipeline
  listings have no type (three carry slugs from the parked editor) and render exactly as before.
- Styles: `pg-property-*` / `pg-dev-*` classes in `styles/globals.css`, CSS variables, 768px breakpoint.
- Adding or renaming a route here means updating `app/sitemap.ts`, `public/llms.txt` and the
  breadcrumbs (`BreadcrumbJsonLd`) in the same change.

## Key Files & Entry Points

- Pages: `app/inventory/[slug]/page.tsx`, `app/inventory/[slug]/[unit]/page.tsx`.
- Preview: `app/client/preview/[id]/route.ts`, `app/client/preview/exit/route.ts`,
  `lib/sanity/fetch-client.ts` (`getRequestClient`, `isDraftModeEnabled`), banner in `app/layout.tsx`.
- Helpers: `lib/inventory.ts` (`developmentPath`, `unitPath`, `listingPath`, `summarizeUnits`,
  `groupRoomsByLevel`, `formatPrice`, `STATUS_LABEL`).
- Components: `DevelopmentHeader`, `DevelopmentCard`, `UnitAvailabilityTable`, `RoomsTable`,
  `FloorplanViewer`, `ListingHeader`, `ListingFacts`, `ListingGallery` (client lightbox),
  `ListingJsonLd`, `PropertyBreadcrumbs`, `InquireButton` (client), `DraftModeBanner`.
- Queries: `INVENTORY_PAGE_QUERY`, `UNIT_PAGE_QUERY`, `INVENTORY_PAGE_PARAMS_QUERY`,
  `UNIT_PAGE_PARAMS_QUERY`, `PREVIEW_TARGET_QUERY`, `SITEMAP_PROPERTIES_QUERY`.

## Verification Checklist

1. `npm run typecheck && npm run lint && npm run build` (production data: the new routes may have no params).
2. `npm run check:sitemap` (local script; it skips dynamic `[param]` routes).
3. Staging: `NEXT_PUBLIC_SANITY_DATASET=staging npm run dev`, then load `/inventory`, a development,
   a unit, a standalone listing and `/sitemap.xml` at desktop and 390px width.
4. Preview: `/client/preview/<draft id>` logged out redirects to `/client/login`; after login it lands
   on the draft page with the banner and `noindex`; "Exit preview" clears it; a published page
   without draft mode never shows draft values.
5. Production in dev: `/`, `/inventory`, `/halcyon-development` look unchanged.

## Do Not Touch

- `ListingsGrid` sold logic (`soldOrder` curation), Closing Highlights, featured/Halcyon ordering.
- Newsletter pages and sync, `lib/hubspot*`, `lib/ai/`, `lib/listing-sync/`, `lib/slack.ts`.
- HubSpot marketing lists. This folder never writes to Sanity or HubSpot.
