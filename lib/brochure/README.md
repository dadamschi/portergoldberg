# How a property brochure becomes property pages

This document explains how a developer's brochure PDF turns into the property pages under
`portergoldberg.com/inventory`. It has two parts:

1. **For agents (Lauren and Samantha):** what to do, what the tool does, and what to check. No code.
2. **For developers and coding agents:** the pipeline step by step, with file paths.

---

## Part 1: For agents

### The short version

1. Go to **Property Import** at `/client/property-import` (log in with the internal tools password).
2. Upload the brochure PDF. The tool reads it and builds the property pages as **drafts**. Nobody on the
   public website can see drafts.
3. Preview the pages, fill in each unit's price, status and MLS number, and fix any blurry floor plan.
4. Click **Approve & Publish**. The pages go live right away.

Nothing goes on the website until you click Approve & Publish.

### What you get

For each brochure, the website gets:

- **One building page** at `/inventory/<web address>`, for example `/inventory/1658-n-burling`. It shows
  the cover photo, the overview text, the features and finishes, the photo gallery, the neighborhood map,
  the developer section and the listing agents.
- **One page per unit** under it, for example `/inventory/1658-n-burling/unit-2n`. It shows the unit's
  beds, baths, outdoor space, room sizes and floor plan.

### Setting up a new property

1. Open **Property Import** and click **New property**.
2. Type the **building address**. The tool suggests a **web address** from it (for example
   `1658-n-burling`). You can change it now, but **not after the first import**, so check it before you
   start.
3. Tick **Halcyon project** if Halcyon Development Group is the developer. This adds the Halcyon
   craftsmanship section to the page.
4. Pick the **status for newly imported units** (Coming soon is the default). Units keep their own status
   after that, and you change it per unit later.
5. Optional: add **copy corrections**. A correction replaces some wording from the PDF everywhere it
   appears, for example a company's new name. Each one needs the text to replace, the new text and a
   reason. "Skip when followed by" stops a correction from doubling up (for example, do not turn
   "Halcyon Development Group" into "Halcyon Development Group Group").
6. Choose the **brochure PDF** (required) and, if you have one, a separate **renderings PDF** with the
   interior pictures. Each file can be up to 50 MB.
7. Click **Import brochure**. The tool shows each step as it goes. Reading the brochure takes a minute or
   two.

When it finishes, you land on the property's page in the tool.

### What the tool does with the PDF

- It reads every word and picture in the PDF.
- An AI model copies the brochure's text into the right places (address, overview, features, room sizes,
  and so on). The model is told to **copy, never rewrite**.
- The tool then **checks every copied word against the PDF**. If anything does not appear in the PDF, or
  something does not add up (for example, the brochure says 6 residences but only 5 units were found),
  the import stops and **nothing is saved**. You see a list of the problems.
- It picks the cover photo, the gallery pictures, the map and each unit's floor plan from the pictures
  in the PDF.
- It matches the agents on the brochure's contact page to the agents on the website, by email address.
- It saves everything as drafts.

The brochure does not include price, status or MLS number, so the tool never fills those in. You add them.

### Reviewing before you publish

The property's page in the tool has three parts.

**Review and publish**

- A list of what will change: "new" for a page that is not live yet, or the number of changes for a page
  that is. Click **Show fields** to see each change.
- **Preview development** and one link per unit. These open the draft pages exactly as they will look,
  with a banner across the top. Click **Exit preview** in the banner when you are done.
- **Approve & Publish** and **Discard changes**.

**Units**

One row per unit:

| Column | What to do |
|---|---|
| Price | Type it as it should appear, for example `$1,895,000`. |
| Status | Active, Coming soon, Under contract or Sold. |
| MLS # | The unit's MLS number, if it has one. |
| Save | Saves that row as a draft. |
| Floor plan | Shows the plan's size in pixels and whether it came from the brochure or was replaced. |

A unit marked **unpublished changes** has edits that are not live yet.

**Replacing a blurry floor plan.** Brochure PDFs often hold small floor plan pictures that look soft on a
large screen. Click **Replace plan** and choose a sharper image (PNG, JPEG or WebP, up to 25 MB, ideally
1,400 pixels wide or more). If the new file is narrower than that, the tool still uses it but warns you.
A PDF plan has to be exported as an image first. The replacement is kept for every later import. To go
back, click **Use brochure plan**.

**Settings and re-import** holds the same settings as the setup form, plus the upload for a new
brochure version.

### Approve & Publish vs Discard

| Button | What happens |
|---|---|
| **Approve & Publish** | Every change for this property goes live together: the building page, every unit page, and your price, status, MLS and floor plan edits. The website updates right away, including the inventory page, the homepage and the Halcyon page. The drafts stay, matching the live pages, so you can keep editing and previewing. |
| **Discard changes** | Throws away the unpublished changes. Pages that are live go back to their live version (their drafts stay). Live pages stay as they are. If the property was never published, its drafts are deleted and it disappears from the website side until you import it again (the settings stay). |

Discard also throws away **unpublished** price, status, MLS and floor plan edits. Publish first if you want
to keep them.

### When the developer sends a new brochure version

1. Open the property in Property Import.
2. Under **Settings and re-import**, choose the new PDF and click **Re-import brochure**.
3. Review the list of changes and the previews, then **Approve & Publish** (or **Discard changes**).

What a re-import does:

- **Only pages that actually changed are updated.** If unit 2N's text is the same as before, unit 2N is
  not touched, and the change list only shows what this brochure changed.
- **Price, status and MLS number are never overwritten** by a re-import. A replaced floor plan is kept too.
- If you upload the exact same PDF again, the tool reuses its earlier reading and nothing changes.
- If a unit is no longer in the brochure, the tool removes its unpublished draft. A unit that is already
  live is left alone and listed in the result, so ask the website developer to remove it.

### Linking an existing listing tile to the new page

Some properties already have a tile (a listing card) on the homepage, the inventory page or the Halcyon
page, from before the new property pages existed. To make that tile open the new property page:

1. In Sanity Studio, open the existing listing.
2. In its **Property Page** field, pick the imported property. This works even while the property is
   still a draft.
3. Publish the listing in Studio.

Until the property is published in Property Import, the tile stays exactly as it is. Once you click
**Approve & Publish**, the tile links to the new page, and the property does not get a second tile.

### When something goes wrong

| What you see | What to do |
|---|---|
| "The import found problems, so nothing was saved", with a list | The AI misread something. If the PDF itself is right, tick **Ask the AI to read the PDFs again** and re-import. If it fails the same way, send the list to the website developer. |
| "... is not in the PDF text" | A copied word was not found in the PDF. Same as above. |
| "The brochure lists agent ... but no published agent doc has that email" | An agent on the brochure is not on the website's team list with that email. Ask the website developer to add them, then import again. |
| A warning that an agent's phone number differs | The page shows the phone number from the website's team list. Fix whichever one is wrong. |
| A warning that a correction "did not match anything" | That correction no longer finds its text in the brochure. Remove it if it is not needed. |
| "A property with the web address ... is already set up" | Open that property from the list instead of creating a new one. |
| "Another development already uses the web address ..." | Pick a different web address. |
| "The import stopped before it finished" or an upload error | Check the connection and try again. |
| "Uploads are not set up on this server" | Tell the website developer. Imports cannot run there. |
| A floor plan looks blurry on the page | Replace the plan (see above). |

Uploaded PDFs are deleted after a successful import. After a failed import they are deleted
automatically within a day.

### Things the tool cannot do

- **Change a property's web address** after the first import.
- **Fill in price, status or MLS number** from the brochure.
- **Make a blurry plan sharp.** It can only use the pictures that are in the PDF. Get a better file from
  the developer and use Replace plan.
- **Read a scanned brochure** (a PDF that is only pictures of pages). The words must be selectable text in
  the PDF.

---

## Part 2: For developers and coding agents

### Map

```text
Browser (components/property-import/PropertyImportForm.tsx)
  1. upload()  ──►  /api/property-import/upload        client-upload token, private Vercel Blob
  2. POST      ──►  /api/property-import/import        NDJSON progress stream
                      └─ runBrochureImport()  lib/brochure/import.ts
                           readPdf()            pdf.ts         text + images
                           extractBrochure()    extraction.ts  one AI Gateway call (cached)
                           normalizeExtraction  normalize.ts   hyphens, gallery order
                           unverifiedStrings +  verify.ts      every string in the PDF text,
                           structureProblems                    structure checks
                           applyCorrections()   corrections.ts settings' copy corrections
                           listingAgents()      sanity.ts      agent refs by email
                           planDocuments()      sanity.ts      development + unit docs, assets
                           writePlan()          sanity.ts      drafts + settings, one transaction
Review page (/client/property-import/[slug])
  ReviewPanel / UnitTable  ──►  server actions (app/client/property-import/actions.ts)
                                   └─ lib/brochure/review.ts  unit edits, plans, publish, discard
Preview: /client/preview/<id>  ──►  draft mode  ──►  /inventory/[slug], /inventory/[slug]/[unit]
```

All routes and actions require the internal-tools session (`clientToolsUnauthorizedResponse()` in the API
routes, `requireClientToolsSession()` in every server action and the preview route).

### 1. Upload

- The form uploads straight from the browser to the **private** Vercel Blob store with
  `upload()` from `@vercel/blob/client`, so the 4.5 MB function body limit does not apply. PDFs over 8 MB
  use multipart.
- `app/api/property-import/upload/route.ts` only issues client tokens (`handleUpload`, no
  upload-completed callback). `onBeforeGenerateToken` classifies the pathname with `uploadKind()`:
  - PDFs: `property-import/<name>.pdf`, `application/pdf`, at most 50 MB.
  - Floor plans: `property-import/plan-<name>.(png|jpg|jpeg|webp)`, at most 25 MB.
  - Any other path (another folder, `..`) is refused.
  - `addRandomSuffix: true`, `ttlDays: 1`: leftovers from a failed import expire after a day.
- `lib/brochure/blob.ts` reads and deletes uploads by pathname. The store's token is
  `PORTERGOLDBERG_BLOB_READ_WRITE_TOKEN` (custom prefix), passed explicitly to every call.
  `uploadsConfigured()` lets the pages disable the form when it is missing.

### 2. Import route and progress

- `app/api/property-import/import/route.ts` (`maxDuration = 300`) validates the body with
  `importRequestSchema` (`lib/brochure/import-events.ts`): `mode` (`new` | `update`), `settings`,
  `brochure`, optional `renderings`, `fresh`.
- It responds with `application/x-ndjson` and streams `ImportEvent`s: `progress` (one line per step),
  then `done` with the `ImportReport`, or `failed` with a message and a `problems` list.
- It reads the PDFs from Blob, runs `runBrochureImport()` with `dryRun: false`, and deletes the uploaded
  PDFs only after success.
- The dataset is always the site's own (`siteDataset()`, from `NEXT_PUBLIC_SANITY_DATASET`).
- On `done`, a new property redirects to `/client/property-import/<slug>?imported=1`; an update refreshes.

### 3. `runBrochureImport()` (`lib/brochure/import.ts`)

Shared by the route and the CLI. In order:

1. Load the settings doc. `mode: 'new'` fails if it exists; `mode: 'update'` fails if it does not. Fails
   if another development already uses the slug.
2. Read the PDFs (`pdf.ts`).
3. Get the AI answer: reuse `extractionCache` from the settings doc when its key matches and `fresh` is
   false, else call the model. The key is a SHA-256 of `EXTRACTION_VERSION`, `EXTRACTION_MODEL` and both
   PDFs' SHA-256. Bump `EXTRACTION_VERSION` whenever the prompt or schema changes.
4. Normalize, then verify. Any problem throws `ImportProblemsError`; nothing is written.
5. Apply copy corrections (never to ids, emails, phones, unit numbers or enum fields: `NOT_COPY`).
6. Match agents, plan the documents, write the drafts.

The report says `written`, `unchanged` or `dry-run`, with per-document field diffs, stale units,
warnings, the model, cost (null when reused or unknown) and asset counts.

### 4. Reading the PDF (`lib/brochure/pdf.ts`)

Plain JavaScript, so it runs the same locally and on Vercel Functions (no poppler):

- **Text** per page with `unpdf` (pdf.js), hyphens at line breaks kept. U+02BC is mapped to U+2019.
  The page count must match pdf-lib's.
- **Images** with `pdf-lib`, walking each page's XObjects (including nested form XObjects):
  - JPEGs (`/DCTDecode`) are kept as their original bytes, never re-encoded.
  - Other images are decoded by pdf.js and saved as PNG with sharp, but only if they are
    content-sized.
  - `isContentImage()`: shorter side at least 200 px and aspect ratio at most 4. Smaller images and thin
    strips (logos, rules) are never offered to the model.
- Image ids are `<prefix><page>-<index>`: `b4-0` is the first image on brochure page 4, `r` is the
  renderings PDF.

### 5. AI extraction (`lib/brochure/extraction.ts`)

- Model: `EXTRACTION_MODEL = 'google/gemini-2.5-flash'`, through the Vercel AI Gateway with
  `generateStructured()` from `lib/ai/gateway.ts` (AI SDK `generateText` with `Output.object`, 240 s
  timeout, waits and retries on rate limits). Auth is `AI_GATEWAY_API_KEY` or the Vercel OIDC token.
- Input: each PDF's page text, then each content image as a 512 px JPEG thumbnail labelled with its id,
  page and original size.
- Output: `extractionSchema` (zod). Building facts, headline, narrative, hero facts, "at a glance" rows,
  pricing note, residence types (`Duplex | Simplex | Penthouse` with their unit numbers, beds, baths,
  outdoor space), every unit with its room table and floor plan image id, feature groups, interior
  highlights, gallery (image id + caption), hero image id, neighborhood (heading, intro, map image id,
  credit, numbered legend), developer section, agents, disclaimer.
- The instructions say: copy verbatim, never invent, nulls for anything not printed (price, square
  footage, availability), list every unit separately, room rows only from the text tables, pick image ids
  only from the list.

### 6. Normalize, verify, correct

- `normalize.ts`: restores hyphens the model dropped at line breaks ("threebedroom" back to
  "three-bedroom", when the PDF text breaks the word there). Sorts the gallery into document order.
- `verify.ts`:
  - **Verbatim check.** `matchKey()` lowercases, applies NFKC and keeps only `a-z0-9`, so line breaks,
    hyphenation, letter-spacing, quotes and the times sign don't matter, but any changed word does.
    Every copied string must be a substring of the PDFs' combined key. A map legend place is checked as
    "number name", then as the name alone.
  - **Structure checks.** City without digits or commas; address not all caps (that would be a page
    footer); at least one unit; unique unit numbers; unit count equals `totalResidences`; every unit has
    rooms and a floor plan image; every unit belongs to exactly one residence type; image ids exist and
    are content images; no repeated gallery image, legend number or feature group title; a legend needs a
    map; at least one agent with a valid email and a 10 digit phone.
  - All problems are collected and thrown together.
- `corrections.ts`: literal, case-sensitive replacements from the settings, skipped when the following
  text starts with one of `skipWhenFollowedBy`. A correction that matched nothing becomes a warning.
  Corrections run **after** verification, so corrected text is not checked against the PDF.

### 7. Sanity documents (`lib/brochure/sanity.ts`)

**Write client.** `sanityClient(dataset)` uses `SANITY_API_WRITE_TOKEN`, `perspective: 'raw'`, no CDN.
The `production` dataset throws unless `PROPERTY_IMPORT_ALLOW_PRODUCTION=true`. This is the production
switch: on a deployment whose site dataset is `production`, every Property Import page and action fails
until it is set.

**Ids.** Fixed per slug, so a re-import updates the same documents:

| Document | Id |
|---|---|
| Development | `development-brochure-<slug>` |
| Unit listing | `listing-brochure-<slug>-<unit>` (unit number lowercased, non-alphanumerics to `-`) |
| Unit page slug | `unit-<unit>` |
| Settings | `propertyImport.<slug>` |

`_key`s are SHA-1 of their content, and assets are named by content hash
(`image-<sha1>-<w>x<h>-<ext>`, `file-<sha1>-pdf`), so the same PDF always yields the same documents.
The upload checks that Sanity assigned the expected id.

**Mapping (`planDocuments`).**

- Development: name and address from the body copy; a feature group titled "Building" becomes
  `sharedAmenities` and the rest `finishPackages`; the brochure PDF is attached as `brochureFile`;
  `isHalcyonProject` comes from the settings.
- Units: `listingType: 'developmentUnit'`, a weak `parentDevelopment` reference (strengthened on
  publish), residence type, beds and baths from its residence type row, rooms with
  `confidence: 'high'`, and the floor plan (a replaced plan from the settings wins over the brochure
  image).
- Agents are references to published `agent` docs matched by email. A missing agent throws; a phone
  mismatch is a warning.

**Writing (`writePlan`).**

- Only `drafts.*` ids are ever written. The import never publishes.
- For each document it diffs only the fields it owns (`DEVELOPMENT_FIELDS`, `UNIT_FIELDS`) against the
  existing draft, else the published doc.
  - An unchanged document is not written.
  - A changed one gets a draft built from the existing version with the owned fields replaced, so
    price, `mlsNumber`, SEO and anything else not owned is kept.
- `statusType` is create-only (`UNIT_CREATE_ONLY_FIELDS`): set from `settings.unitStatus` for a new unit,
  never on a re-import.
- The development draft also gets `brochureImport` (file name, SHA-256, model, time).
- Stale units (pointing at this development but not in the brochure): `drafts.listing-brochure-*` drafts
  are deleted; anything else is left alone and reported.
- Missing assets are uploaded first. The drafts and the settings doc are then written in one
  transaction with `visibility: 'sync'`.

### 8. Settings doc (`lib/brochure/settings.ts`)

`propertyImport.<slug>` is private: the production dataset is public, and dotted ids are only returned to
authenticated requests. It holds:

- `slug`, `unitStatus` (status for new units), `isHalcyonProject` and `corrections`.
- `floorPlans`: replaced plans, each with `previousAssetId` so the brochure plan can be restored without
  a re-import.
- `extractionCache`: the last AI answer and its key.

It is saved with every successful import. The Studio type (`studio/schemas/propertyImport.js`) is
read-only and hidden from the Create menu and the desk. `tools/migrate-property-settings.ts` was a one-off
move from old JSON configs.

### 9. Review, unit edits, publish, discard

The page is `app/client/property-import/[slug]/page.tsx`; the list is `app/client/property-import/page.tsx`
with states "Not imported", "Draft, not published", "Published", "Published, with unpublished changes".
A property keeps drafts of the development and every unit after publishing (`restoreDrafts`), so
"unpublished changes" means a draft that differs from the live version (`hasUnpublishedChanges`), not
any draft.
Data comes from `loadPropertyReview()` and `listProperties()` in `lib/brochure/review.ts`.

Server actions (`app/client/property-import/actions.ts`) each check the session, validate input with
zod and return `{ ok, message | error }`:

| Action | `review.ts` | Effect |
|---|---|---|
| `saveUnitDetailsAction` | `saveUnitDetails` | Writes price, status, MLS number to the unit's draft (copied from the published unit if there is no draft). No write if nothing changed. |
| `replaceFloorPlanAction` | `replaceFloorPlan` | Reads the uploaded `plan-*` blob, checks PNG/JPEG/WebP magic bytes, uploads it to Sanity, and in one transaction sets the unit draft's `floorplanImage` and records the override in the settings. Warns under 1,400 px wide. Deletes the blob after success. |
| `restoreFloorPlanAction` | `restoreBrochureFloorPlan` | Puts `previousAssetId` back on the draft and removes the override. |
| `publishPropertyAction` | `publishProperty` | Publishes the drafts that differ from the live version (development first, then units) in one Sanity Actions transaction (API `2025-02-19`), guarded by `ifDraftRevisionId`, then puts a draft copy of the live version back for every document (`restoreDrafts`, a second transaction). Revalidates `/inventory`, `/`, `/halcyon-development`, the property layout and the tool pages. |
| `discardChangesAction` | `discardChanges` | Discards the drafts with unpublished changes (units first, then the development) in one Actions transaction, then `restoreDrafts` copies the live version back. Never-published documents are deleted. |

The pending-changes list compares draft and published versions field by field, ignoring
`brochureImport` and `parentDevelopment`.

UI: `components/property-import/PropertyImportForm.tsx` (setup and re-import, progress list, report),
`ReviewPanel.tsx` (changes, preview links, publish and discard with a confirm dialog), `UnitTable.tsx`
(unit rows and floor plan cell).

### 10. Preview

`/client/preview/<publishedId>` (`app/client/preview/[id]/route.ts`):

- Checks the session and accepts only dot-free ids.
- Reads the doc with the drafts client and computes the page path from it (development, unit or
  standalone listing). It never redirects to a URL taken from the request.
- Enables draft mode and redirects.

The pages read through `getRequestClient()` (`lib/sanity/fetch-client.ts`), which serves drafts only in
draft mode with a valid session. Draft pages are `noindex` and show `DraftModeBanner`;
`/client/preview/exit` turns draft mode off.

### 11. The pages

- `/inventory/[slug]`: `components/inventory/DevelopmentDetail.tsx`.
- `/inventory/[slug]/[unit]`: `ListingDetail.tsx`.
- Both use the `brochure/` parts and `pg-bro-*` styles, with ISR at 24 hours plus the revalidation on
  publish.
- Units never appear in grids. A development shows as one card ("N of M available").
- Contract: `components/inventory/AGENTS.md`. Schemas: `studio/schemas/AGENTS.md`.

**Listing tile link.** `listing.propertyPage` (`studio/schemas/listing.js`) is a weak reference to a
`development`, set in Studio (hidden on development units).

- Card queries project `propertyPageSlug: propertyPage->slug.current`. In the published perspective that
  is null until the development is published.
- `listingCardPath()` (`lib/inventory.ts`) links to the property page when it is set, else the listing's
  own standalone page.
- Development card lists and the Halcyon carousel drop any development a listing points at, so the
  property never gets two cards.

### 12. CLI (`tools/import-brochure.ts`)

```bash
npx tsx tools/import-brochure.ts --brochure <pdf> [--renderings <pdf>] --slug <slug> \
  [--dataset staging|production] [--dry-run] [--fresh]
```

- Same `runBrochureImport()` in `update` mode, with settings read from `propertyImport.<slug>`. Set a
  property up in the tool first.
- Default dataset `staging`. Production also needs `PROPERTY_IMPORT_ALLOW_PRODUCTION=true`.
- `--dry-run` diffs without writing. `--fresh` asks the model again.
- Loads `.env.development.local` and `.env.local`.

### 13. Environment variables

| Name | Used for |
|---|---|
| `NEXT_PUBLIC_SANITY_PROJECT_ID`, `NEXT_PUBLIC_SANITY_DATASET` | Project and the tool's dataset |
| `SANITY_API_WRITE_TOKEN` | All import and review writes |
| `PROPERTY_IMPORT_ALLOW_PRODUCTION` | Must be `true` to touch the `production` dataset |
| `PORTERGOLDBERG_BLOB_READ_WRITE_TOKEN` | Private Blob store for uploads |
| `AI_GATEWAY_API_KEY` (or Vercel OIDC) | The model call |
| `CLIENT_TOOLS_PASSWORD`, `CLIENT_TOOLS_SESSION_SECRET` | Internal-tools session |

### 14. Known limits

- **The slug cannot change** after the first import. Ids, the settings doc and the unit pages are all
  keyed by it. A new slug means a new property.
- **Floor plans are only as sharp as the PDF.** Brochures often embed small plan images; the tool keeps
  their original bytes and cannot improve them. Use Replace plan (1,400 px or wider looks sharp).
- **Scanned PDFs fail.** Verification needs a text layer.
- **One residence type per unit**, each type (`Duplex`, `Simplex`, `Penthouse`) at most once.
- **Units removed from the brochure** that are already published are not deleted; remove them in Studio.
- **Studio edits to import-owned fields are overwritten** by the next import (the diff sees the edit as a
  difference from the brochure). Fix brochure wording with a copy correction instead.
- **Agents must exist** as published `agent` docs with the brochure's email before the import.
- **The function limit is 300 s.** The model call times out at 240 s, which leaves little room on a slow
  run.
