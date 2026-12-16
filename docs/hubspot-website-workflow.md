# HubSpot → Website Workflow

How a building or listing goes from HubSpot to a page on portergoldberg.com. Agents work only in HubSpot:
they fill in the record, ask for an AI draft, review it through a preview link, and publish. Nobody needs to
open Sanity Studio.

## How it works

```mermaid
flowchart LR
  A["Agent edits a HubSpot record<br/>and sets Website Status"] --> S["Website sync<br/>(Vercel, every 2 minutes)"]
  S --> AI["AI reads the floor plans and photos<br/>and fills empty Website Copy fields"]
  AI --> D["Draft pages in Sanity"]
  D --> H["HubSpot gets the status,<br/>AI Sync Notes and preview link"]
  H --> A
```

- The sync is code in this website (`lib/listing-sync/`, `lib/ai/`, `lib/hubspot/`). It is not inside HubSpot.
  HubSpot is the control panel.
- A Vercel schedule runs it every 2 minutes in production. Each run handles at most **one AI draft**; any
  others wait for the next run. Publishing, unpublishing and live updates are not limited.
- HubSpot's "Project Pipeline" stages (Planning, Execution, Review…) are separate. The website ignores them.
- HubSpot is the only place the sync reports back: **Website Status**, **AI Sync Notes** and **Website Out of
  Date**. There are no emails or chat messages.
- The text on the page lives in HubSpot too, in the **Website Copy** fields (section 4). The AI only fills the
  empty ones; whatever is in them is what the website shows.

## Which record drives the page

| What you're marketing | HubSpot record | Where you set Website Status |
|---|---|---|
| A building with units (a development) | One **Project**, with a **Listing** for each unit associated with it | On the **Project**. It drafts and publishes the building and all its units together. |
| A single-family home or condo | One **Listing**, not associated with a Project | On the **Listing** |

On a unit Listing, the only Website Status that matters is **Internal Only**, which keeps that unit off the
website.

## 1. Set up the records

### Building (Project)

| Field | Notes |
|---|---|
| **Name** | The building's street address, e.g. "1658 N. Burling". This is also the building's name on the website. Required. |
| **Building City** | Required. The building's city always comes from the Project, never from unit addresses. |
| Neighborhood, Building Zip | Shown with the address. |
| Project Type | New Construction, Gut Rehab or Teardown. |
| Target due date | Estimated delivery. |
| Description | Your brief for the AI: what matters about the building. Facts only. The AI uses no facts from anywhere else. |
| Shared Amenities, Finish Highlights | One per line. Generate AI Draft turns the finishes (and any spec sheets) into **Website Finishes** when that field is empty. |
| **Brochure** | The building brochure or flipbook as a PDF. |
| Photos | Attach the images to a **Note** on the Project. The AI writes alt text and a short caption for each one. |
| Spec sheets | Attach them to a Note as a PDF with "spec" or "specifications" as a word in the file name, e.g. `finishes-spec-sheet.pdf`. The AI reads them for finishes; they are never posted. |
| Company | For a Halcyon building, associate the Project with the Halcyon Development company. That puts it on the Halcyon page. |

### Each unit (Listing associated with the Project)

| Field | Notes |
|---|---|
| Website Listing Type | Optional: leave it empty or choose Condo. A Listing is a unit because it is linked to the Project, and the website ignores this field for units. |
| **Unit Number** | As marketed, e.g. 1F, 2F, PH. Required. The website always shows it in capitals ("3n" appears as 3N). |
| **Website Listing Status** | Coming Soon, Active, Under Contract or Sold appear on the website. Packaging & Prep and Off-Market are never published. Required. |
| Unit Floor | 1, 2, 3, Garden, PH… A one-level unit takes its level from this field. |
| Price, Bedrooms, Bathrooms, Square Footage | The website uses these numbers as entered. Bathrooms use the MLS full.half format: **2.1** means 2 full and 1 half bath and shows as "2.5". Square Footage can be left empty: the page then shows no size, with no warning. |
| **Floor Plan** | One PNG or JPG (a PDF is fine as well), up to 8 MB. The AI reads the rooms and sizes from it. |
| MLS Number, Monthly HOA, Annual Taxes, Parking, Outdoor Space, Exposure | Optional. Shown on the unit page. |
| Brochure | Optional unit brochure as a PDF. |
| Photos | Attach to a Note on the Listing, as for the building. |

### Single-family home or condo (standalone Listing)

The same fields as a unit, except: fill in **Address 1**, and fill in Unit Number only for a condo.
Website Listing Type is optional: SFH or Condo puts the home type on the page; left empty, the page shows none.
A Unit Number becomes part of the page address unless the type is SFH.

## 2. Website Status, step by step

```mermaid
stateDiagram-v2
  direction LR
  [*] --> InternalOnly
  InternalOnly --> GenerateAIDraft: agent
  GenerateAIDraft --> DraftReady: sync
  DraftReady --> GenerateAIDraft: agent (after changes)
  DraftReady --> PublishToWebsite: agent
  PublishToWebsite --> Published: sync
  Published --> GenerateAIDraft: agent (after fact changes)
  Published --> Unpublish: agent
  Unpublish --> InternalOnly: sync
  GenerateAIDraft --> SyncError: sync (problem)
  PublishToWebsite --> SyncError: sync (problem)
  SyncError --> GenerateAIDraft: agent (after fixing)
  SyncError --> PublishToWebsite: agent (after fixing)

  InternalOnly: Internal Only
  GenerateAIDraft: Generate AI Draft
  DraftReady: Draft Ready
  PublishToWebsite: Publish to Website
  SyncError: Sync Error
```

| Website Status | Set by | What happens |
|---|---|---|
| Internal Only (or empty) | Agent | Nothing. The record stays off the website. |
| **Generate AI Draft** | Agent | The next run reads the record, its units, floor plans and photos, and writes draft pages. Live pages are not touched. |
| Draft Ready | Sync | The drafts are ready. **Website Preview Link** opens the draft page. **AI Sync Notes** lists what the AI read and any warnings. Later runs keep price, listing status, MLS number and the Website Copy up to date on the drafts and check them against HubSpot (see Website Out of Date below). |
| **Publish to Website** | Agent | The next run makes the drafts live. **Live Website Link** gets the page address. |
| Published | Sync | The pages are live. Later runs keep price, listing status, MLS number and the Website Copy up to date (see section 5) and check the pages against HubSpot. |
| **Unpublish** | Agent | The next run takes the pages down. The building goes to Internal Only and its units to Draft Ready. The drafts are kept, so the building can be published again later. |
| Sync Error | Sync | Something needs fixing. AI Sync Notes says what and where. |

## 3. Review and fix a draft

1. Open **Website Preview Link** (it asks for the internal tools password).
2. Read **AI Sync Notes**. Warnings flag things to check, e.g. "the floor plan shows 3 bedrooms but HubSpot
   says 2".
3. Fix anything wrong, using the table below, then set Website Status to **Generate AI Draft** again. When
   the draft looks right, set **Publish to Website**.

| Problem in the draft | Fix it here |
|---|---|
| A wrong fact (price, beds, baths, sq ft, address, amenity) | Correct the **HubSpot field**, then Generate AI Draft. HubSpot's numbers always win. |
| Wording, tone or emphasis | Edit the **Website Copy** field itself (section 4). The next run puts it on the draft (and the live page, if published). |
| You want new AI wording for a field | **Clear** that Website Copy field, add **Revision Notes** if you like (e.g. "Emphasize the roof deck and Lincoln Park schools"), then Generate AI Draft. Revision Notes can change the wording but cannot add facts. |
| Wrong room sizes | **Revision Notes**, e.g. "Kitchen is 12' x 14'", then Generate AI Draft. |
| Missing or wrong rooms | Upload a clearer **Floor Plan** image. If that doesn't help, fill in **Rooms Override** (below). Then Generate AI Draft. |
| A HubSpot vs floor plan warning | Decide which one is right and correct it (HubSpot field or floor plan), then Generate AI Draft. |

**Generating again never replaces Website Copy.** The AI writes only into Website Copy fields that are empty,
whether a person or the AI wrote the text in the others. To get new AI wording for a field, clear it first:
Revision Notes then guide the new text. Revision Notes that ask for a rewrite ("rewrite from scratch", "start
over"…) while every field is filled change nothing, and AI Sync Notes says "clear the field to get new AI copy".
Generate AI Draft with nothing changed and nothing cleared makes no AI calls.

The AI also writes the photo captions. If a headline or caption comes back too long or too short, the sync asks
the AI again once automatically. It only reports a Sync Error if the second answer is also wrong.

### Website Out of Date

Changing a field on a Draft Ready or Published building or listing does not rewrite the draft by itself: only
**Generate AI Draft** runs the AI. The sync does notice the change, though, and tells you on the record that
drives the page (the Project, or the standalone Listing):

- **Website Out of Date** gets checked.
- **AI Sync Notes** gets a block at the top (the rest of the notes stays below it), for example:

  ```
  Website out of date (checked 2026-12-13 21:40 UTC):
  - Bedrooms (#2): 2 → 3
  Copy that may mention the old facts (not rewritten automatically): Unit #2 Website Copy. Edit it here, or clear it and Generate AI Draft for new AI copy.
  ```

  When a floor plan or photo changed, a line "Generate AI Draft will redo: …" names what the AI will read
  again. When only page facts changed (e.g. Monthly HOA), the last line says "No AI rewrite is needed:
  Generate AI Draft only updates the page facts."

Website Copy is never rewritten by itself: check the fields the block names, and either edit them or clear
them before Generate AI Draft. Then set **Generate AI Draft**, review, and publish. That unchecks Website Out
of Date and replaces the notes. If you undo the change instead, the next runs uncheck it and remove the block.
Publishing does not uncheck it: it makes the drafts live as they are.

- Field changes show up within a few minutes. New photos or other attachments added as a Note are found by the
  hourly check, so allow up to an hour.
- Price, Website Listing Status, MLS Number and Website Copy edits never set the flag: the sync copies them by
  itself (sections 4 and 5).
- The check never changes Website Status and never runs the AI.
- Website Copy that breaks its format or length also checks Website Out of Date, with a "Copy not applied"
  block (section 4).
- Records drafted before this check existed start being checked from their current state: changes made before
  that are not listed. Generate AI Draft once to be sure.

### Rooms Override

One room per line, `Room | Level | Size`, with features optional as a fourth part:

```
Kitchen | Main Level | 10' x 16'
Primary bedroom | 2nd Floor | 14' x 13' | Walk-in closet
Roof deck | Roof Deck | 20' x 18'
```

Level must be one of Lower Level, Main Level, 2nd Floor, 3rd Floor or Roof Deck. When the field is filled in,
these rooms replace what the AI read from the floor plan. If any line is wrong, the record shows Sync Error and
AI Sync Notes names the line. Clear the field to go back to the floor plan reading.

## 4. Website Copy fields

The **Website Copy** group on the Project and on each Listing holds the text the website shows. These fields
are the source of truth: the sync copies them to the website, never the other way round (one exception below).

| Field | Record | Limits |
|---|---|---|
| Website Headline | Project | 1 to 20 words (6 to 12 reads best). The heading at the top of the building page. |
| Website Building Description | Project | Up to 6,000 characters. A blank line between paragraphs. Shown on the building page and every unit page. |
| Website Finishes | Project | Up to 6,000 characters, in the format below. |
| Website Description | Listing | Up to 4,000 characters. A blank line between paragraphs. |
| Website SEO Title | Both | Up to 70 characters (60 or fewer is best). |
| Website SEO Description | Both | Up to 200 characters (160 or fewer is best). |

Website Finishes: a heading line, then one `- item` line per finish, and a blank line between groups:

```
Kitchen
- Quartz counters
- Wolf range

Primary bath
- Heated floors
```

- **Empty fields are filled by Generate AI Draft.** Filled fields are never replaced by the AI. To get new AI
  wording, clear the field, add Revision Notes if you like, and set Generate AI Draft.
- **Edits on a Published record go live on the next run** (within a few minutes), on the live page and on any
  draft. On a Draft Ready record, edits go to the draft only; the live page changes when you publish.
- **Clearing a field never removes text from the website.** The page keeps its current text until the field
  has new text (from you, or from Generate AI Draft).
- **Text that breaks the format or a limit is not applied.** The website keeps its current text, Website Out of
  Date is checked, and AI Sync Notes gets a block on top, e.g. `Copy not applied (checked …): fix these in
  HubSpot; the website keeps its current text.` with the field and line to fix. Once fixed, the next run applies
  it and removes the block.
- **Typing while a draft is being made is safe.** Generate AI Draft reads the fields again right before it
  writes; text you typed in the meantime is kept, and AI Sync Notes says so.
- **The one exception (first run only):** for pages made before these fields existed, when a field is empty and
  the website already has text, the sync copies the website text into the field once. After that, the field
  is yours.
- The sync keeps the last 10 versions of each field in a private backup, so text can be restored by a
  developer.
- Photo captions and alt text are still written by the AI only; they have no HubSpot fields yet.

## 5. After publishing

The next runs copy these changes to the live pages (and to the drafts) on their own:

- The Website Copy fields (section 4).
- Price, Website Listing Status and MLS Number on units and standalone listings.
- The building's "units available" count.
- A unit set to Internal Only, Packaging & Prep or Off-Market is taken off the website.

Anything else needs a new draft: beds, baths, square footage, photos, floor plan, description (the AI brief) or
amenities. **Website Out of Date** tells you when that is the case. Set **Generate AI Draft**, review the
preview, then set **Publish to Website**. The live page keeps showing the current version until you publish
again.

While a live building or listing is back in Draft Ready for a new draft, these automatic updates carry on:
they reach both the live page and the new draft.

## 6. Sync Error

1. Read **AI Sync Notes**. It lists each problem, e.g. "Development 123: Building City is empty." or
   "Unit Listing 456 (2F): Website Listing Status is empty."
2. Fix those items in HubSpot.
3. Set Website Status back to what you were doing: **Generate AI Draft** or **Publish to Website**.

Publishing also refuses a page address that another building or listing already uses. AI Sync Notes says
which one.

## For developers

| What | Where |
|---|---|
| Sync engine (status machine, publish, live updates) | `lib/listing-sync/`. Read `lib/listing-sync/AGENTS.md` first. |
| AI draft builder (floor plans, copy, alt text) | `lib/ai/`. Read `lib/ai/AGENTS.md`. |
| HubSpot reads and property definitions | `lib/hubspot/` (read-only). Read `lib/hubspot/AGENTS.md`. |
| Property pages and preview | `app/inventory/`, `components/inventory/` (read `components/inventory/AGENTS.md`), `app/client/preview/[id]/` |
| Schedule | `vercel.json` → `sync-hubspot-listings`, every 2 minutes, `POST /api/cron/sync-hubspot-listings` with `CRON_SECRET`. Production only. |
| Production settings | `CRON_SECRET`, `PIPELINE_SITE_URL`, `LISTING_SYNC_HUBSPOT_ALLOW_RECORDS` (comma-separated record IDs, or `all`) |
| AI | Vercel AI Gateway, `google/gemini-2.5-flash`. The free tier allows 5 requests a minute, which is why each run handles one AI draft. |

Run the sync by hand against the `staging` dataset (the CLI refuses `production`):

```bash
# One record, printing the HubSpot writes instead of sending them
npx tsx scripts/pipeline/sync.ts --record <id> --object 0-970 --dataset staging --hubspot print

# Write to HubSpot (only the listed record IDs)
npx tsx scripts/pipeline/sync.ts --record <id> --object 0-970 --dataset staging --hubspot write --allow-records <ids>

# Full scan with the hourly out-of-date sweep forced now (every Draft Ready / Published driver)
npx tsx scripts/pipeline/sync.ts --scan --dataset staging --hubspot print --sweep

# Website Copy backup for one driver (read-only; --restore prints the HubSpot write, --apply needs approval)
npx tsx scripts/pipeline/copy-history.ts --record <id> --object 0-970 --dataset staging

# Checks (no network)
npx tsx scripts/pipeline/check-pure.ts
npx tsx scripts/pipeline/check-sync.ts
```

Use `--object 0-970` for a Project and `0-420` for a standalone Listing.
