# AGENTS.md: Property pages and draft preview (`components/inventory/`)

Contract for agents changing the public property pages and the draft preview.
History and general docs go to the Obsidian vault. Schema contract: `studio/schemas/AGENTS.md`.

## Purpose & Ownership

- Owns `/inventory/[slug]` (a development, or a standalone SFH/condo: one slug namespace),
  `/inventory/[slug]/[unit]` (a unit under its development), the development cards on `/inventory`
  and `/halcyon-development`, and the preview routes `/client/preview/[id]` and `/client/preview/exit`.
- Upstream: `development` and `listing` docs written by the brochure import (`lib/brochure/`, the
  Property Import tool at `/client/property-import`). This folder only reads. The import tool links
  its drafts to `/client/preview/<sanityId>`.
  How a brochure is parsed, end to end: `lib/brochure/README.md`.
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
- A listing card can stand for a development through `listing.propertyPage` (weak reference, so it
  can point at a draft). Card queries project `propertyPageSlug` (null until the development is
  published) and link through `listingCardPath()`. Development card lists and the Halcyon carousel
  drop any development a listing points at, so a property never gets two cards.
- A property or unit that the import tool took off the website has no published version (its drafts are
  kept). Pages and card queries must keep reading published documents only, so it 404s and drops out of
  the grids and the sitemap with no extra filter. Don't add a fallback that reads drafts outside draft mode.
- Draft content only through `getRequestClient()` (`lib/sanity/fetch-client.ts`): draft mode on AND
  a valid internal-tools session, else redirect to login. Pages must not use `client` directly.
- Draft mode pages are `noindex` (`propertyMetadata({ draft })`), show `DraftModeBanner`, never cached.
- The preview route calls `requireClientToolsSession()` even though middleware gates `/client/*`,
  and redirects only to a path computed from the doc, never to a URL from the request.
- Rooms are grouped by level in `ROOM_LEVEL_ORDER` (Lower Level, Main Level, 2nd Floor, 3rd Floor,
  Roof Deck last). `confidence` is internal: never render it.
- A standalone page needs a slug AND `listingType` sfh|condo (`standaloneListingPath`). Older
  listings have no type (three carry slugs from the parked editor) and render exactly as before.
- Design: the brochure layout (1658 N. Burling property site). All page styles are `pg-bro-*` under
  the `.pg-bro` wrapper in `styles/globals.css` (never leak outside it); fonts are self-hosted via
  `lib/property-fonts.ts` (`next/font/local`, no Google Fonts at build). Render a section only when its
  data exists, and link it in the section nav only then.
- A development's intro heading is its AI `headline` only; without one the intro has no heading (no computed text).
- `PROPERTY_EXTRAS_QUERY.halcyonCraft` holds at most `HALCYON_CRAFT_MAX_ITEMS` (15): developments first, then
  standalone listings by `halcyonOrder`; the current development (`$excludeId`) and all units never appear.
- Residence type comes from `residenceType()`: the unit's `residenceType` field (brochure import) when set,
  else PH in the unit number, else interior levels from rooms (2+ Duplex, 1 Simplex). Change it there only.
- Brochure-import fields on `development` (`heroFacts`, `atAGlance`, `deliveryLabel`, `pricingNote`,
  `residenceTypes`, `interiorHighlights`, `galleryNote`, neighborhood map + `mapLegend`, `developerAbout`,
  `developerStats`, `listingAgents`, `disclaimer`) are verbatim brochure copy written by
  `tools/import-brochure.ts`. When set they replace the computed text; when empty the page renders as before.
- A room's `level` is optional (a brochure table may not give it): rooms without one render first, with no
  level heading.
- Adding or renaming a route here means updating `app/sitemap.ts`, `public/llms.txt` and the
  breadcrumbs (`BreadcrumbJsonLd`) in the same change.

## Key Files & Entry Points

- Pages: `app/inventory/[slug]/page.tsx`, `app/inventory/[slug]/[unit]/page.tsx`.
- Preview: `app/client/preview/[id]/route.ts`, `app/client/preview/exit/route.ts`,
  `lib/sanity/fetch-client.ts` (`getRequestClient`, `isDraftModeEnabled`), banner in `app/layout.tsx`.
- Helpers (pure): `lib/inventory.ts` (paths, `summarizeUnits`, `groupRoomsByLevel`, `residenceType`,
  `bedroomsSummary`, `sharedValue`, `heroAddressParts`, `mosaicLayout`, `listingFactRows`).
- Pages: `DevelopmentDetail`, `ListingDetail` (unit + standalone). Pieces in `brochure/`: `BrochureParts`
  (nav, hero, glance box, features), `BrochureBands` (location, developer, contact), `PlanPanel` +
  `FloorPlanTabs` + `plan-data.ts`, `UnitButtons`, `PhotoMosaic`, `CraftCarousel` (client where needed).
- Also: `DevelopmentCard` (grids), `ListingJsonLd`, `PropertyBreadcrumbs`, `InquireButton`, `DraftModeBanner`.
- Queries: `INVENTORY_PAGE_QUERY`, `UNIT_PAGE_QUERY`, `PROPERTY_EXTRAS_QUERY` (agents, `halcyonCraft`,
  halcyonPage blurb; `lib/sanity/property-extras.ts`), params, `PREVIEW_TARGET_QUERY`, `SITEMAP_QUERY`.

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
- Newsletter pages and sync, `lib/hubspot*`, `lib/ai/`, `lib/brochure/`, `lib/slack.ts`.
- HubSpot marketing lists. This folder never writes to Sanity or HubSpot.
