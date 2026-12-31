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

Nothing goes on the website until you click Approve & Publish. To take a property (or one unit) off the
website again, use **Take off the website**. Nothing is deleted, and you can publish it again later.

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
7. Click **Import brochure**. The tool shows each step as it goes, with a percentage while the files
   upload. Reading the brochure takes a minute or two.

When it finishes, you land on the property's page in the tool. If you close the page or lose the connection
while it runs, the import still finishes: wait a minute, then open the property from the list.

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

- Where the property stands: **Draft** (not on the website yet), **On the website**, or **Off the website**
  (it was live and someone took it off). The list of properties shows the same.
- A list of what will change: "new" for a page that is not live yet, or the number of changes for a page
  that is. Click **Show fields** to see each change.
- Notes worth a look before you publish, for example an Active unit with no price. They never stop you.
- **Preview development** and one link per unit. These open the draft pages exactly as they will look,
  with a banner across the top. Click **Exit preview** in the banner when you are done.
- **Approve & Publish**, **Discard changes** and, once the property is live, **Take off the website**.

**Units**

One row per unit:

| Column | What to do |
|---|---|
| Price | Type it as it should appear, for example `$1,895,000`. |
| Status | Active, Coming soon, Under contract or Sold. |
| MLS # | The unit's MLS number, if it has one. |
| Save | Saves that row as a draft. |
| Website | Whether the unit is on the website, with **Take off the website** / **Put back** (see below). |
| Floor plan | Shows the plan's size in pixels and whether it came from the brochure or was replaced. |

A unit marked **unpublished changes** has edits that are not live yet. A row marked **Not saved yet** has
something you typed but did not save: Approve & Publish waits until you click **Save** in that row, so a
typed price is never left behind.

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
| **Approve & Publish** | Every change for this property goes live together: the building page, every unit page, and your price, status, MLS and floor plan edits. The website updates right away, including the inventory page, the homepage, the Halcyon page and the sitemap. The drafts stay, matching the live pages, so you can keep editing and previewing. Units you keep off the website are skipped. |
| **Discard changes** | Throws away the unpublished changes. Pages that are live go back to their live version (their drafts stay). Live pages stay as they are. If the property was never published, its drafts are deleted and it disappears from the website side until you import it again (the settings stay). |

Discard also throws away **unpublished** price, status, MLS and floor plan edits. Publish first if you want
to keep them.

### Taking a property or a unit off the website

**The whole property.** On the property's page, click **Take off the website** and confirm.

- The building page and every unit page stop working right away (visitors get "page not found"), the card
  leaves the inventory page and the Halcyon page, and the pages leave the sitemap.
- Nothing is deleted. Everything stays in the tool as drafts, including price, status, MLS numbers,
  replaced floor plans and any changes you had not published yet. You can still preview and edit it.
- The list shows the property as **Off the website**.
- To put it back, click **Approve & Publish**. You do not need to upload the brochure again.
- **Discard changes** is switched off while a property is off the website, because there is no live version
  to go back to. To replace the drafts, import the brochure again.

**One unit.** In the units table, click **Take off the website** in that unit's row and confirm.

- That unit's page stops working right away, and the building page no longer lists it.
- The unit stays off when you publish other changes, and a new brochure does not bring it back. Its row
  shows **Off the website**.
- To put it back, click **Put back**, then **Approve & Publish**.
- For a unit that is not live yet, the button reads **Keep off the website**: Approve & Publish then skips
  it until you click Put back.
- The preview still shows a unit that is off the website, because the preview shows every draft.

**A property set up by mistake** (for example with the wrong web address): if it was published, take it off
the website; click **Discard changes** to delete its drafts; then click **Remove this property**. After that
you can set it up again.

### When the developer sends a new brochure version

1. Open the property in Property Import.
2. Under **Settings and re-import**, choose the new PDF and click **Re-import brochure for (address)**.
   The button names the property, so you can see which one you are updating.
3. Review the list of changes and the previews, then **Approve & Publish** (or **Discard changes**).

A re-import only writes drafts. The website does not change until you click Approve & Publish.

What a re-import does:

- **Only pages that actually changed are updated.** If unit 2N's text is the same as before, unit 2N is
  not touched, and the change list only shows what this brochure changed.
- **Price, status and MLS number are never overwritten** by a re-import, also when you save one while the
  import is still running. A replaced floor plan is kept too, and so is the web address.
- **Photos, text and floor plans from the brochure are replaced** by what the new brochure has.
- If you upload the exact same PDF again, the tool reuses its earlier reading and nothing changes.
- **A new unit** in the brochure gets a draft with the status for newly imported units, and goes live with
  the next Approve & Publish.
- **A unit that is no longer in the brochure:** if it was never published, its draft is removed. If it is
  live, it stays live and its row is marked **not in the latest brochure**. Click **Take off the website**
  in that row if it should go.
- **The wrong PDF.** If the brochure's street number is not this property's, the import stops and nothing
  is saved. Choose the right PDF. If the address really changed, tick **The address on the brochure
  changed** (it appears after that message) and import again. The web address stays the same.
- **The renderings PDF.** If the last import used one, the form says so. Choose it again, or the pictures
  that came from it are removed from the drafts (the result warns you).
- If the import fails, try again without choosing the files again: the tool reuses what it already
  uploaded.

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
| "This brochure is for ..., but this property is ..." | You chose a brochure for another building. Choose the right PDF. If the address really changed, tick **The address on the brochure changed** and import again. |
| "The connection closed before the import reported back" | The import may have finished anyway. Wait a minute, reload the page (or look in the list), and import again only if nothing changed. |
| "The uploaded PDF could not be found" | The upload is older than a day. Click the import button again; the file is uploaded again. |
| "You are logged out" | Log in again in a new tab, then come back and click the import button again. |
| "... has a change that you typed but did not save" | Click **Save** in that unit's row, then Approve & Publish. |
| An upload error | Check the connection and try again. |
| "Uploads are not set up on this server" | Tell the website developer. Imports cannot run there. |
| A floor plan looks blurry on the page | Replace the plan (see above). |

Uploaded PDFs are deleted after a successful import. After a failed import they are deleted
automatically within a day.

### Things the tool cannot do

- **Change a property's web address** after the first import. (A property that was set up by mistake can
  be removed and set up again; see above.)
- **Change settings without the PDF.** The Halcyon tick box, the status for new units and the copy
  corrections are saved with an import, so changing one means importing the brochure again.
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
                                   └─ lib/brochure/review.ts  unit edits, plans, publish, discard,
                                                               off the website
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
  `uploadsConfigured()` lets the pages disable the form when it is missing. A missing upload throws
  `UploadMissingError`.
- The form shows the upload percentage (`onUploadProgress`) and remembers what it uploaded (per `File`),
  so a retry after a failed import sends only the import request. The memory is cleared after a
  successful import (the server deletes the uploads) and after an `upload-missing` failure.

### 2. Import route and progress

- `app/api/property-import/import/route.ts` (`maxDuration = 300`) validates the body with
  `importRequestSchema` (`lib/brochure/import-events.ts`): `mode` (`new` | `update`), `settings`,
  `brochure`, optional `renderings`, `fresh`, `allowAddressChange`.
- It responds with `application/x-ndjson` and streams `ImportEvent`s: `progress` (one line per step),
  then `done` with the `ImportReport`, or `failed` with a message, a `problems` list and sometimes a
  `code` (`address-changed`: the form offers the tick box; `upload-missing`: the form uploads again).
- It reads the PDFs from Blob, runs `runBrochureImport()` with `dryRun: false`, and deletes the uploaded
  PDFs only after success. A failed delete is logged, not reported: the drafts are saved by then and the
  uploads expire anyway.
- The import does not depend on the browser. When the stream is cancelled (closed tab, dropped
  connection) the events are dropped and the import runs on; `after()` keeps the function alive until it
  has finished.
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
6. Wrong-brochure guard: when the property already has a development (draft first) and its address is
   not the same building as the brochure's (`sameBuilding()` in `verify.ts`: same street number), throw
   `AddressChangedError` unless `allowAddressChange` is set. Nothing is written, the AI answer included,
   so the confirmed retry asks the model again.
7. Match agents, plan the documents, write the drafts. A warning is added when the last import used a
   renderings PDF (`brochureImport.renderingsFileName`) and this one does not.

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
- The development draft also gets `brochureImport` (file name, SHA-256, model, time, and
  `renderingsFileName` when a renderings PDF was used).
- Stale units (pointing at this development but not in the brochure, `findStaleUnits()`): a unit that is
  live is left alone, its kept draft included, and reported as `live`. A `listing-brochure-*` unit with no
  published version loses its draft (`draftDeleted`) and its id leaves `unpublishedUnits`.
- Order: missing assets are uploaded first (the slow part), then the current documents are read, diffed
  and written at once, so a price saved in the tool while the import ran is not overwritten. The drafts
  and the settings are written in one transaction with `visibility: 'sync'`.
- Settings: a new property's doc is created. An existing one is patched, and only the fields the import
  owns (`IMPORT_OWNED_SETTINGS`: slug, unit status, Halcyon flag, corrections, AI answer). Replaced floor
  plans and the off-the-website state are tool state and are never rewritten by an import.

### 8. Settings doc (`lib/brochure/settings.ts`)

`propertyImport.<slug>` is private: the production dataset is public, and dotted ids are only returned to
authenticated requests. It holds:

- `slug`, `unitStatus` (status for new units), `isHalcyonProject` and `corrections`.
- `floorPlans`: replaced plans, each with `previousAssetId` so the brochure plan can be restored without
  a re-import.
- `extractionCache`: the last AI answer and its key. The review also reads its unit numbers, to mark a
  unit that is "not in the latest brochure".
- `unpublishedAt`: when the whole property was taken off the website. Only meaningful while the
  development has no published version; Approve & Publish unsets it.
- `unpublishedUnits`: published ids of the units kept off the website.

The import's fields are saved with every successful import; the rest changes only through the tool's
actions. The Studio type (`studio/schemas/propertyImport.js`) is read-only and hidden from the Create menu
and the desk. `tools/migrate-property-settings.ts` was a one-off move from old JSON configs.

### 9. Review, unit edits, publish, discard, off the website

The page is `app/client/property-import/[slug]/page.tsx`; the list is `app/client/property-import/page.tsx`.
`propertyState()` gives one of five states:

| State | Meaning | List label |
|---|---|---|
| `not imported` | Settings only, no documents | No pages yet |
| `draft only` | Drafts, never published | Draft, not on the website yet |
| `published` | Live, drafts match | On the website |
| `unpublished changes` | Live, a draft differs | On the website, with unpublished changes |
| `off the website` | No published development and `unpublishedAt` is set | Off the website (drafts kept) |

A property keeps drafts of the development and every unit after publishing (`restoreDrafts`), so
"unpublished changes" means a draft that differs from the live version (`hasUnpublishedChanges`), not
any draft. A held unit (`heldUnitIds()`: listed in `unpublishedUnits` and without a published version) is
not a change: it is left out of the change list, of publish and of discard.
Data comes from `loadPropertyReview()` and `listProperties()` in `lib/brochure/review.ts`.

Server actions (`app/client/property-import/actions.ts`) each check the session, validate input with
zod and return `{ ok, message | error }`:

| Action | `review.ts` | Effect |
|---|---|---|
| `saveUnitDetailsAction` | `saveUnitDetails` | Writes price, status, MLS number to the unit's draft (copied from the published unit if there is no draft). No write if nothing changed. |
| `replaceFloorPlanAction` | `replaceFloorPlan` | Reads the uploaded `plan-*` blob, checks PNG/JPEG/WebP magic bytes, uploads it to Sanity, and in one transaction sets the unit draft's `floorplanImage` and records the override in the settings. Warns under 1,400 px wide. Deletes the blob after success. |
| `restoreFloorPlanAction` | `restoreBrochureFloorPlan` | Puts `previousAssetId` back on the draft and removes the override. |
| `publishPropertyAction` | `publishProperty` | Publishes the drafts that differ from the live version (development first, then units, held units skipped: `publishActions()`) in one Sanity Actions transaction (API `2025-02-19`), guarded by `ifDraftRevisionId`, unsets `unpublishedAt`, then puts a draft copy of the live version back for every document (`restoreDrafts`). Revalidates the website (below). |
| `discardChangesAction` | `discardChanges` | Discards the drafts with unpublished changes (units first, then the development: `discardActions()`) in one Actions transaction, then `restoreDrafts` copies the live version back. Never-published documents are deleted. Held units keep their draft while the development is live. Refused in the `off the website` state. |
| `unpublishPropertyAction` | `unpublishProperty` | Takes the whole property off the website in one mutation transaction (`unpublishPropertyMutations()`): per unit, delete the published version (creating a draft copy first if it has none) and make the draft's `parentDevelopment` weak again; then the same for the development; then set `unpublishedAt`. Revalidates the website. |
| `holdUnitAction` | `holdUnit` | Keeps one unit off the website (`holdUnitMutations()`): deletes its published version if it has one (draft copy first if needed) and adds its id to `unpublishedUnits`. Revalidates the website when the unit was live. |
| `releaseUnitAction` | `releaseUnit` | Removes the id from `unpublishedUnits`. Nothing goes live: the unit is back in the change list for the next Approve & Publish. |
| `removePropertyAction` | `removeProperty` | Deletes the settings doc of a property in the `not imported` state. Refused while any document exists. |

Every action goes through `run()`: session check, zod validation, then the work, with any error returned
as a message.

**Why "off the website" is a delete.** The public pages, cards and the sitemap read with the published
perspective, so a document without a published version is not on the website: `/inventory/<slug>` and
the unit pages call `notFound()`, the card queries skip it, and a listing card's `propertyPageSlug`
becomes null. Nothing else is needed, and nothing in the schema says "hidden".

**Why the references are made weak.** A published unit points at its development with a strong
reference, and so does the draft copy the tool keeps. Sanity refuses to delete a document that is
strongly referenced, drafts included, so `unpublishPropertyMutations()` first gives every unit draft the
weak `_strengthenOnPublish` form the import uses (`weakDevelopmentReference()`). Publishing again makes
them strong, development first.

**Revalidation (`revalidateWebsite()` in `actions.ts`).** `/inventory`, `/`, `/halcyon-development`,
`revalidatePath('/inventory/[slug]', 'layout')` and `/sitemap.xml`. Two things to know:

- With a type, `revalidatePath` matches the route file, so it must get the route pattern. A real URL plus
  `'layout'` (what this code did before) matches nothing.
- The property pages and grids are rendered per request today, so they are fresh anyway. The sitemap is
  the route that is cached (a day), and it is why the call is needed.

The pending-changes list compares draft and published versions field by field, ignoring
`brochureImport` and `parentDevelopment`. `publishNotes()` adds the notes above the buttons.

UI: `components/property-import/PropertyImportForm.tsx` (setup and re-import, progress list, report),
`ReviewPanel.tsx` (state, changes, notes, preview links; publish, discard, take off the website and remove,
each with a confirm dialog), `UnitTable.tsx` (unit rows, website cell, floor plan cell) and `UnitEdits.tsx`
(a context that tells the review panel which rows hold unsaved input, so it can block publishing).

Tests: `tests/property-import.spec.ts` runs this logic against an in-memory dataset
(`BASE_URL=http://localhost:3000 npx playwright test tests/property-import.spec.ts`; no browser, no Sanity).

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
- Both use the `brochure/` parts and `pg-bro-*` styles. They declare `revalidate = 86400`, but without
  `generateStaticParams` they are rendered per request, so a publish or a take-down shows at once.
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
  [--dataset staging|production] [--dry-run] [--fresh] [--address-changed]
```

- Same `runBrochureImport()` in `update` mode, with settings read from `propertyImport.<slug>`. Set a
  property up in the tool first.
- Default dataset `staging`. Production also needs `PROPERTY_IMPORT_ALLOW_PRODUCTION=true`.
- `--dry-run` diffs without writing. `--fresh` asks the model again. `--address-changed` lets a brochure
  with another street number through (`allowAddressChange`).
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
  keyed by it. A new slug means a new property (take the old one off the website, discard, remove).
- **Floor plans are only as sharp as the PDF.** Brochures often embed small plan images; the tool keeps
  their original bytes and cannot improve them. Use Replace plan (1,400 px or wider looks sharp).
- **Scanned PDFs fail.** Verification needs a text layer.
- **One residence type per unit**, each type (`Duplex`, `Simplex`, `Penthouse`) at most once.
- **Units removed from the brochure** that are already published stay live until someone clicks Take
  off the website in the unit's row. Nothing deletes a published unit for good; do that in Studio.
- **Two imports of one property at the same time**: both write a complete set of drafts and the later
  one wins. There is no lock.
- **Settings need a PDF.** Halcyon flag, default status and corrections are only saved by an import.
- **A failed import leaves no trace** in the list. The form shows the failure; nothing records it.
- **Draft preview shows held units.** The drafts perspective cannot know about `unpublishedUnits`.
- **Studio edits to import-owned fields are overwritten** by the next import (the diff sees the edit as a
  difference from the brochure). Fix brochure wording with a copy correction instead.
- **Agents must exist** as published `agent` docs with the brochure's email before the import.
- **The function limit is 300 s.** The model call times out at 240 s, which leaves little room on a slow
  run.
