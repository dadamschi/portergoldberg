# AGENTS.md: Sanity schemas (listing, development, room)

Contract for agents changing `studio/schemas/` and the Studio desk structure.
Project `mw8duas2`, dataset `production` (public). History and general docs go to the Obsidian vault.

## Purpose & Ownership

- Owns the Studio schema types, `studio/deskStructure.js` and the listing templates in `studio/sanity.config.js`.
- Upstream: the brochure import (`lib/brochure/`, run from the Property Import tool at
  `/client/property-import` or `tools/import-brochure.ts`). It writes documents in these shapes.
  It never changes the schema.
  How the import maps a brochure onto these documents: `lib/brochure/README.md`.
- Downstream: GROQ in `lib/queries.ts`, types in `types/index.ts`, pages `/`, `/inventory`,
  `/halcyon-development`. Update `types/index.ts` in the same change as any field you add.

## Non-Negotiable Invariants

- The brochure PDF is the source of truth for imported copy, and the Property Import tool is the
  editing surface for agents (Lauren, Samantha): they upload the PDF and set price, status and MLS
  number per unit. Studio is for developer review and emergency fixes. Studio edits to imported
  fields are overwritten by the next import. Every import-owned field says so in its description
  (`../lib/import-notes.js`: `imported` on `development`, `importedOnUnits` on `listing`). Add that
  description to any new import-owned field (`DEVELOPMENT_FIELDS` / `UNIT_FIELDS` in
  `lib/brochure/sanity.ts`). Don't make imported fields readOnly: that would block emergency fixes.
- Additive only. Never rename, retype or remove a field or option value that production data uses.
  To retire one: `deprecated` + `readOnly` + hidden when empty, then a dry-run migration. New fields
  are optional at the document level, so existing `listing` docs stay valid.
- Production listings carry undeclared legacy fields: `propertySite`, `brochure`, `highlightStory`,
  `representedParty`, `closingHighlights`, `closingHighlightOrder`. Never reuse those names with a new shape.
- `price`, `beds`, `baths`, `sqft` stay strings (pages parse and format them). `statusType` stays
  `active | coming | sold | underContract` and required.
- Parent `development` owns shared building data: name, address, neighborhood, city, developer, headline,
  narrative, amenities, finish packages, brochure, shared photos, delivery date, base SEO. Its `isHalcyonProject` is
  set by the import tool's Halcyon checkbox; a listing's `isHalcyonProject` stays Studio-only.
  A child `listing` with `listingType: "developmentUnit"` holds unit fields only and points up through
  `parentDevelopment`. Never copy building copy onto units; read it via `parentDevelopment->`.
- The child-to-parent reference is the only link. No units array on `development`.
- `rooms[]` items are `room` objects: `name`, `level` (`Lower Level | Main Level | 2nd Floor |
  3rd Floor | Roof Deck`), `dimensionsRaw`, optional `widthFeet` / `lengthFeet` / `approxSqft` /
  `features`, and `confidence` (`high | medium | low`). Option values are stored exactly as listed.
- The brochure import owns the fields in `DEVELOPMENT_FIELDS` and `UNIT_FIELDS` (`lib/brochure/sanity.ts`),
  including the Brochure group and unit `residenceType`. `room.level` is optional because a brochure room table may not say which floor a room is on.
- The import and the tool's unit edits (price, status, MLS number) write to `drafts.<id>` only.
  Nothing goes live until someone clicks Approve & Publish in the tool.
- "Off the website" is not a field. The tool's Take off the website deletes the published version of a
  development and its units (or of one unit) and keeps the drafts; the public queries read published
  documents only. Don't add a hidden/visible flag to `listing` or `development` for this. What is off the
  website is remembered on the private `propertyImport` doc (`unpublishedAt`, `unpublishedUnits`).
- TypeScript consumers: no `any`, fail loudly, no `.catch(() => null)`.
- `clientPage` keeps its private dotted `_id`: leave its create and duplicate guards alone.

## Key Files & Entry Points

- `index.js`: `schemaTypes` registry. A type missing here does not exist in Studio.
- `listing.js`: flat listing. Legacy fields first, then collapsed fieldsets (Listing type &
  development, Unit details, Floor plan & rooms, Photos & copy).
- `development.js`: 4 to 10 unit building. Groups: Building, Copy, Media, Brochure, SEO.
- `room.js`, `seo.js`: reusable object types (`room`, `seo`).
- `../lib/photos.js` (`photoMember`), `../lib/import-notes.js`.
- `../deskStructure.js`: Listings (All, orderable Featured / Halcyon / Sold, Coming Soon,
  Standalone SFH / Condo) and Developments (building details + its units).
- `../sanity.config.js`: `listing-development-unit` template, used by the Units pane to create a
  unit already linked to its development. Hidden from the global Create menu.
- `../plugins/orderable-filtered-list/`: drag-and-drop for `featuredOrder`, `halcyonOrder`, `soldOrder`.

## Verification Checklist

Run all of these and fix every failure before sign-off.

1. `cd studio && npx sanity schema validate`
2. `cd studio && npm run build`
3. From the repo root: `npm run typecheck && npm run lint && npm run build`
4. Existing docs still valid (reads production, writes nothing): `cd studio && npx sanity documents validate -y`
5. `cd studio && npm run dev`, then check: Listings (all lists open, drag ordering works),
   Developments > a development > Units, a unit's preview (unit number + development name).
6. `cd studio && npm run deploy` is run by the user only, after reviewing the diff. Agents never
   deploy the Studio or the schema (`sanity deploy`, `sanity schema deploy`, MCP `deploy_schema`).

## Do Not Touch

- Existing listing field names, types and `statusType` options, and the Featured / Halcyon / Sold
  orderable lists.
- Live listing queries in `lib/queries.ts` and the pages that use them.
- `newsletter.js`, `halcyonNewsletter.js` and the newsletter sync (`scripts/sync-newsletter-to-hubspot.ts`).
- HubSpot marketing lists and contact properties.
- The parked `listing-editor-v2` model (`propertySite`, `flipbook`). Don't port it here.
