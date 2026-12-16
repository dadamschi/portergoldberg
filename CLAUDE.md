# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Documentation (Obsidian Vault)

**CRITICAL: All project documentation lives in the Obsidian vault, NOT in the repository.**

- **Vault path**: Check using `mcp__obsidian-vault__vault_list` with path `portergoldberg`
- **Always check Obsidian first** for any documentation before creating new files
- **Never create `.md` files in the repo** for documentation (README.md is the exception)
- **Scoped `AGENTS.md` files are permitted in-repo** strictly to guide coding agents on subsystem contracts, invariants and verification commands (general docs still go to Obsidian)
- **Exception (user request, 2026-12-13):** `docs/hubspot-website-workflow.md`, linked from README.md, is the in-repo HubSpot → website workflow guide. Update it whenever the sync, its HubSpot fields or the Website Status rules change.
- **All documentation updates** must be made in the Obsidian vault using `mcp__obsidian-vault__vault_write`

**Documentation locations:**
- SEO analyses → `portergoldberg/SEO-ANALYSIS-*.md`
- TODO lists → `portergoldberg/TODO-*.md`
- Halcyon seasonal content → `portergoldberg/halcyon-seasonal/`
- Project notes → `portergoldberg/`

**Workflow:**
1. Check Obsidian vault for existing documentation
2. Read relevant docs using `mcp__obsidian-vault__vault_read`
3. Update docs in vault using `mcp__obsidian-vault__vault_write`
4. Never duplicate documentation in the repository

## Brand Guidelines

See **[BRAND.md](./BRAND.md)** for brand rules including:
- **PorterGoldberg** is always one word (never "Porter Goldberg")
- Team member names and titles
- Social media handles
- Legal disclaimer text

## Commands

```bash
# Development
npm run dev              # Start Next.js (localhost:3000)
npm run dev:clean        # Clear .next cache and start
cd studio && npm run dev # Start Sanity Studio (localhost:3333)

# Quality
npm run lint             # ESLint
npm run typecheck        # TypeScript check
npm run build            # Production build

# Testing
npm run test             # Playwright tests
npm run test:screenshots # Screenshot tests only
npx playwright test tests/screenshots.spec.ts --grep "homepage" # Run single test

# Utility Scripts
npm run check:sitemap    # Verify app/sitemap.ts lists every static route
npx tsx scripts/<script-name>.ts  # Run TypeScript scripts directly (preferred)
npx ts-node scripts/<script-name>.ts  # Alternative script runner

# Sanity Studio deployment
cd studio && npm run deploy
```

## Before Pushing

- **Check `app/sitemap.ts`** - update if routes were added/removed/renamed (property pages are added from Sanity automatically)
- **Check `public/llms.txt`** - update if site structure or content changed significantly
- **Check breadcrumb schemas** - update if navigation structure changed (see SEO section below)

## Code Standards

- **NEVER use `any` type** - look up types rather than guessing
- **Throw errors early** - no fallbacks, we are in pre-production
- **Break code when refactoring** - do not maintain backwards compatibility

## Architecture

### Data Flow Pattern

All CMS content flows through a single pattern:

1. **GROQ queries** defined in `lib/queries.ts` using `defineQuery()` from next-sanity
2. **Sanity client** in `lib/client.ts` executes queries with CDN in production
3. **Types** in `types/index.ts` match query return shapes
4. **Pages** are async Server Components that fetch and render directly

Example pattern:

```typescript
// lib/queries.ts - define query
export const MY_QUERY = defineQuery(`*[_type == "myType"]{...}`)

// app/page.tsx - fetch in Server Component
const data = await client.fetch<MyType[]>(MY_QUERY)
```

### Image Handling

All Sanity image queries use `imageFragment` from `lib/queries.ts`:

```groq
asset->{ _id, url, metadata { lqip, dimensions } }, alt
```

Use `SanityImage` type from `types/index.ts` for image fields.

### Global Layout Data

`app/layout.tsx` fetches agents at the root level and passes to:

- `Footer` - displays agent contact info
- `ConnectForm` - flyout contact form with agent selection

### Static Data

`lib/data.ts` contains:

- `NAV_ITEMS` - navigation structure (hardcoded, not CMS)
- `STATS`, `HERO`, `ABOUT` - fallback content
- `VENDORS` - large static vendor list (not from CMS)

### ISR Revalidation

Pages use `export const revalidate = 86400` (24 hours).
On-demand revalidation via `/api/revalidate` webhook from Sanity (requires `SANITY_REVALIDATE_SECRET` header).

### Middleware

`middleware.ts` runs on all routes and:

- Gates the internal tools (`/client/*` except `/client/login`, `/internal/*`, and the internal APIs) with the shared-password session: pages redirect to `/client/login?next=...`, APIs return 401 (see Internal Tools Password)
- Sets `x-url` and `x-pathname` headers for server components (used for 404 tracking)
- Adds security headers (X-Content-Type-Options, X-Frame-Options, etc.), plus `Cache-Control: private, no-store` on protected routes

## Sanity

**Project ID**: `mw8duas2` | **Dataset**: `production` | **API Version**: `2026-02-01` (`lib/client.ts`; default perspective is `published`)

Studio is standalone in `/studio` with separate `package.json`.

**Live Studio**: https://portergoldberg.sanity.studio/

### Sanity Clients

Two clients are available in `lib/client.ts`:

- **`client`** - Read-only client for fetching data (uses `SANITY_API_READ_TOKEN`)
- **`writeClient`** - Write client for creating/updating documents (uses `SANITY_API_WRITE_TOKEN`, server-side only)

### Singleton vs Collection Schemas

**Singletons** (one instance, fetched with `[0]`):

- `siteSettings`, `home`, `buyPage`, `sellingPage`, `schoolGuidancePage`

**Collections** (multiple documents):

- `listing`, `testimonial`, `zillowReview`, `agent`, `event`, `newsletter`, `vendor`, `emailTemplate`

### Client Pages (private IDs)

`clientPage` docs hold internal data. The `production` dataset is public, so they use a private dotted `_id` (`clientPage.<uuid>`), which is only returned to authenticated requests. The site reads them with `SANITY_API_READ_TOKEN` at `/client/[slug]` (behind the internal-tools password).

- Create them only from Studio > Client Pages > "New client page" (sets the dotted `_id`). The global Create menu and Duplicate are disabled for this type (`studio/sanity.config.js`), because both would make a public random `_id`.
- `scripts/migrate-client-pages-to-private-ids.ts` moves any root-ID client pages to dotted IDs (dry run by default, `--apply --backup <file>`).

### Property Pages & Draft Preview

Developments, their units and standalone SFH/condo listings have pages at `/inventory/<slug>` and `/inventory/<developmentSlug>/<unitSlug>`. HubSpot's `website_preview_url` is `/client/preview/<sanityId>`, which turns on Next draft mode behind the internal-tools session. Read `components/inventory/AGENTS.md` before working on these pages.

### HubSpot Listing Sync

A Vercel Schedule (`sync-hubspot-listings`, every 2 minutes, `vercel.json`) runs the HubSpot `website_status` state machine: Generate AI Draft → Draft Ready → Publish to Website → Published (price/status/MLS sync) → Unpublish, with Sync Error on failure. The HubSpot Website Copy fields are the source of truth for page copy: the AI only fills empty ones, and edits are mirrored to Sanity (live on the next run while Published). HubSpot is its only notification surface (`website_status` + `ai_sync_notes`); failed runs answer non-2xx so they show in the Vercel logs. Logic is in `lib/listing-sync/`; read `lib/listing-sync/AGENTS.md` first. CLI: `npx tsx scripts/pipeline/sync.ts` (staging only; HubSpot writes need `--allow-records`).

### Key Schema Fields

- `listing.statusType`: `'active' | 'coming' | 'sold'` - determines filtering
- `listing.featured`: boolean - shows on homepage
- `listing.isHalcyonProject`: boolean - shows on Halcyon page
- `testimonial.pinOnHomePage`: boolean - prioritized on homepage

### Newsletter Images

Newsletter section images (`newsletter.imageSections[].image`) are displayed at **600x400 pixels (3:2 aspect ratio)** on the website.

**Important**: When cropping images in Sanity Studio for newsletters:
- Use crop handles to create a **3:2 ratio** (landscape)
- The aspect ratio is 600:400 = 1.5:1
- Crop and hotspot settings are respected via `components/newsletter/SectionImage.tsx`

### Newsletter Layouts

Newsletters use **date-based layout rendering**:
- **Before July 27, 2026**: Side-by-side layout (`components/newsletter/SideBySideLayout.tsx`) - legacy
- **On/after July 27, 2026**: Stacked layout (`components/newsletter/StackedLayout.tsx`) - matches exported email

The cutoff date is defined in `app/newsletters/[slug]/page.tsx:231`.

**Deprecation path**: When ready to remove side-by-side layout:
1. Delete `components/newsletter/SideBySideLayout.tsx`
2. In `app/newsletters/[slug]/page.tsx`: remove date check and always use `StackedLayout`

Routes:
- `/newsletters` - Archive page (grid of newsletter cards)
- `/newsletters/[slug]` - Individual newsletter detail page

### Newsletter Email Template

Email newsletters use a **fully div-based stacked layout** (`lib/newsletter-email-template.ts`):
- **No tables** (except MSO conditionals for Outlook compatibility)
- **No width prediction** - headings can wrap naturally
- **No rule/line** beside section headings
- **Structure**: Title → Image (600x400) → Content (centered 550px column) → Links
- **Aspect ratio**: 600x400 (3:2) for images - matches website stacked layout

**Halcyon seasonal newsletters** (`halcyonNewsletter`): read `app/halcyon-development/newsletters/AGENTS.md` before working on one.

### Testimonial Ordering

Testimonials use an `order` field for custom sorting:
- Lower numbers appear first
- New testimonials without an `order` appear at the TOP (sorted by creation date)
- Set `order` in Sanity Studio to position testimonials permanently
- Update via `scripts/update-testimonial-order.ts` for bulk changes

## Email

### Contact Form Emails (Resend)

Transactional emails are sent via [Resend](https://resend.com).

**Domain**: `portergoldberg.com` (verified in Resend dashboard)

**How It Works:**

```text
Contact Form (ContactPageForm.tsx)
    → submitConnectForm() (app/actions.ts)
        → sendEmail() (lib/email.ts)
            → Resend API
```

**Key Files:**
- `lib/email.ts` - Resend client and `sendEmail()` function
- `lib/constants.ts` - `EMAIL_NOTIFICATION_RECIPIENTS` (where notifications go)
- `app/actions.ts` - Server action that sends contact form emails

**Configuration:**
- **From address**: `noreply@portergoldberg.com` (no real mailbox needed, just verified domain)
- **Reply-To**: Set to the submitter's email so replies go to them
- **Recipients**: `info@portergoldberg.com` in dev

### Bulk Email System

Internal tool for sending personalized emails to HubSpot contact lists.

**URL**: `/client/bulk-email` (noindex, internal use only)

**How It Works:**

1. Select a HubSpot contact list
2. Create/edit email templates with mustache variables (stored in Sanity)
3. Preview contacts from selected list
4. Send test email with sample data
5. Send personalized bulk emails to selected contacts

**Template Variables:**
- `{{firstname}}`, `{{lastname}}`, `{{email}}`, `{{tier}}`, `{{interested_property}}`
- **Defaults**: `{{firstname|There}}` - uses "There" if firstname is empty
- Line breaks are automatically preserved

**Key Files:**
- `components/BulkEmailSender.tsx` - Main UI component
- `app/client/bulk-email/page.tsx` - Internal client page
- `app/api/email-templates/route.ts` - Template CRUD operations
- `app/api/send-test-email/route.ts` - Test email with sample data
- `app/api/send-bulk-email/route.ts` - Bulk send to HubSpot contacts
- `app/api/hubspot/lists/route.ts` - Fetch HubSpot lists
- `studio/schemas/emailTemplate.js` - Email template schema
- `lib/utils/newsletter.ts` - Email template rendering logic

**Environment Variables:**

```env
RESEND_API_KEY=              # Resend API key (required for both systems)
```

## Internal Tools Password

Everything under `/client/*` except `/client/login` (the `/client/[slug]` CMS pages included), everything under `/internal/*`, and the internal APIs (`/api/email-templates*`, `/api/send-test-email`, `/api/send-bulk-email`, `/api/hubspot/*`, `/api/search-contacts`, `/api/search-deals`, `/api/newsletters/*`, `/api/review-links/*`, `/api/listing-sync/*`) need the shared password.

- **Gate**: `middleware.ts` uses `lib/auth/client-tools.ts`. Pages without a session redirect to `/client/login?next=...`; internal APIs return 401 JSON.
- **Session**: HMAC-SHA256 signed cookie `pg_client_tools` (`<expiryMs>.<hmac>`, 30 days, httpOnly, secure, sameSite=lax). Log out via the button in `components/ClientToolsNav.tsx`.
- **Defense in depth**: internal API routes call `clientToolsUnauthorizedResponse()` and any server action used only by the tools must call `requireClientToolsSession()` (`lib/auth/require-session.ts`), because server actions can be invoked from any URL.
- **Adding a tool**: new pages under `/client` or `/internal` are covered automatically. A new internal API route must be added to `PROTECTED_API_PREFIXES` and call `clientToolsUnauthorizedResponse()`.
- **Env**: `CLIENT_TOOLS_PASSWORD`, `CLIENT_TOOLS_SESSION_SECRET` (required; protected routes throw if missing).
- **Public on purpose**: `/api/subscribe`, `/api/unsubscribe`, `/api/vendor-list`, `/api/submit-testimonial`, `/api/error-notify`, `/api/revalidate` (own secret), `/api/cron/sync-hubspot-listings` (Vercel Schedule; requires `Authorization: Bearer $CRON_SECRET`, compared timing-safe), `/api/generate-review-link` (HubSpot workflow webhook; requires `Authorization: Bearer $HUBSPOT_WEBHOOK_SECRET` and returns 503 if the secret is unset). The Review Links tool uses the session-gated `/api/review-links/generate` instead; both share `lib/review-links.ts`.

## API Routes

| Route | Method | Purpose |
|-------|--------|---------|
| `/api/error-notify` | POST | Creates GitHub Issue for errors |
| `/api/revalidate` | POST | Sanity webhook for ISR cache revalidation (requires `x-revalidate-secret` header) |
| `/api/subscribe` | POST | Newsletter subscription (HubSpot) |
| `/api/unsubscribe` | POST | Newsletter unsubscribe (HubSpot) |
| `/api/vendor-list` | POST | Vendor list signup request |
| `/api/email-templates` | GET | Fetch all email templates from Sanity |
| `/api/email-templates` | POST | Create new email template in Sanity |
| `/api/email-templates/[id]` | PATCH | Update existing email template |
| `/api/send-test-email` | POST | Send test email with sample data (requires `templateId`, `recipientEmail`) |
| `/api/send-bulk-email` | POST | Send personalized emails to HubSpot contacts (requires `templateId`, `contacts[]`) |
| `/api/hubspot/lists` | GET | Fetch all HubSpot contact lists |
| `/api/hubspot/lists/[id]/contacts` | GET | Fetch contacts from specific HubSpot list |
| `/api/review-links/generate` | POST | Review Links tool: create a review link and save it to HubSpot contacts (session required) |
| `/api/generate-review-link` | POST | HubSpot workflow webhook for review links (requires `Authorization: Bearer $HUBSPOT_WEBHOOK_SECRET`) |
| `/api/cron/sync-hubspot-listings` | POST | HubSpot → Sanity listing sync, run by the `sync-hubspot-listings` schedule every 2 min (requires `Authorization: Bearer $CRON_SECRET`; `maxDuration` 800) |
| `/api/listing-sync/run` | POST | Manual listing sync run (session required). Empty body = full scan; `{ "recordId", "objectType": "0-970"\|"0-420" }` = one record |

## SEO & Schema Markup

### Breadcrumb Schema

Pages use `BreadcrumbJsonLd` component from `components/JsonLd.tsx` for search engine breadcrumb navigation.

**Important**: When navigation structure changes, update breadcrumb schemas in corresponding pages.

**Current implementations:**
- `/buying` - Home → Buying a Home in Chicago
- `/selling/our-process` - Home → Sell Your Home → Our Process
- `/inventory/[slug]` (development or standalone listing) - Home → Inventory → {name} (`components/inventory/PropertyBreadcrumbs.tsx`)
- `/inventory/[slug]/[unit]` - Home → Inventory → {Development} → Unit {n}

**Example:**
```tsx
<BreadcrumbJsonLd
  items={[
    { name: 'Home', item: 'https://www.portergoldberg.com' },
    { name: 'Page Name', item: 'https://www.portergoldberg.com/path' },
  ]}
/>
```

### FAQ Schema

FAQ sections on homepage, buying, and selling pages use proper Question schema markup for SEO/GEO optimization.

**Visibility**: FAQs are controlled by `?showfaq=true` query parameter:
- Default: Hidden from users, visible to search engines (`.pg-hidden-for-users` class)
- With `?showfaq=true`: Fully visible to users

All FAQ answers are 134-167 words (optimal for AI citation).

**Preview URLs:**
- `/?showfaq=true`
- `/buying?showfaq=true`
- `/selling/our-process?showfaq=true`

## Analytics & Tracking

Both tracking scripts are **production-only** (disabled on localhost) and configured in `app/layout.tsx`.

### Google Analytics (GA4)

- **Property**: PorterGoldberg Residential
- **Measurement ID**: `G-JX5PSVD7FM`
- **Owner**: dadams.chi@gmail.com
- **Dashboard**: [analytics.google.com](https://analytics.google.com)

### HubSpot Tracking

- **Portal ID**: `46095216`
- **Script**: `js.hs-scripts.com/46095216.js`
- **Dashboard**: [app.hubspot.com](https://app.hubspot.com)

CSP domains for HubSpot are configured in `next.config.ts` (script-src, connect-src, img-src, frame-src).

## HubSpot

**NEVER make changes to HubSpot (create properties, update contacts, create associations, etc.) without explicitly asking first.** Read-only operations (fetching contacts, listing properties) are fine.

Scripts in `scripts/` for HubSpot and data operations (run with `npx ts-node scripts/<name>.ts`):

- **Contact Management**: `export-hubspot-contacts.ts`, `find-duplicate-contacts.ts`, `generate-duplicate-report.ts`, `hubspot-associations.ts`, `list-hubspot-contacts.ts`
- **Property Management**: `create-team-property.ts`, `create-vendor-category-property.ts`, `create-contact-type-property.ts`, `check-property-usage.ts`
- **Vendors**: `populate-vendor-categories.ts`, `test-one-vendor.ts`
- **Testimonials**: `match-testimonials.ts`, `create-testimonial-mapping.ts`, `generate-review-token.ts`, `generate-review-links.ts`
- **Listings**: `update-sold-listings.ts`, `merge-sold-listings.ts`
- **Deals/Pipelines**: `list-pipelines.ts`, `list-deals.ts`, `analyze-deal-properties.ts`, `get-pipeline-config.ts`, `get-pipeline-details.ts`
- **Newsletters**: `sync-newsletter-to-hubspot.ts`, `update-newsletter-content.ts`
- **Other**: `check-sitemap.ts`, `fetch-google-reviews.ts`

## Error Tracking (GitHub Issues)

Errors are automatically tracked as GitHub Issues instead of email notifications.

**Setup:** Create a fine-grained PAT with `issues:write` permission, add as `GITHUB_TOKEN` env var.

**How it works:**
- 404 errors create issues titled `404: /path` with `bug/404` label
- Runtime errors create issues with `bug/runtime` label
- Global errors create issues with `bug/global-error` label
- Duplicate errors add comments to existing open issues instead of creating new ones
- Closing an issue resets tracking (new occurrence = new issue)

**Key files:**
- `app/not-found.tsx` - 404 tracking (uses `x-pathname` from middleware)
- `app/error.tsx` - Page-level error tracking
- `app/global-error.tsx` - Root error tracking
- `lib/github.ts` - GitHub Issues API client
- `middleware.ts` - Sets `x-url` and `x-pathname` headers for error context

## Styling

**Single CSS file**: `styles/globals.css` - all styles in one file using CSS variables

**Key colors** (see BRAND.md for full palette):
- Navy: `--pg-navy` (#000035)
- Sage: `--pg-sage` (#79A52C)
- Teal: `--pg-teal` (#50B08A)
- Cream: `--pg-cream` (#F5F3EE)

**Typography**: Quicksand (primary), Nunito Sans, Proxima Nova

**Breakpoint**: 768px (mobile/desktop)

**Class naming**: Prefix with `pg-` (e.g., `pg-newsletter-section`)

## Redirects

Configured in `next.config.ts`:

| From | To |
|------|-----|
| `/buy` | `/buying` |
| `/sell` | `/selling` |
| `/lets-connect` | `/contact` |
| `/our-trusted-vendors` | `/client-resources` |
| `/local-school-guidance` | `/client-resources` |
| `/eblasts` | `/newsletters` |
| `/active-listings` | `/inventory` |
| `/listings` | `/inventory` |

## Environment Variables

```env
# Sanity CMS
NEXT_PUBLIC_SANITY_PROJECT_ID=mw8duas2
NEXT_PUBLIC_SANITY_DATASET=production
SANITY_API_READ_TOKEN=       # Server-side fetches (read-only)
SANITY_API_WRITE_TOKEN=      # Server-side writes (creating/updating documents)
SANITY_REVALIDATE_SECRET=    # Webhook auth for ISR

# Bulk email

# External Services
HUBSPOT_API_KEY=             # HubSpot API access
RESEND_API_KEY=              # Resend email API (optional)
GITHUB_TOKEN=                # GitHub Issues for error tracking (fine-grained PAT)

# Internal tools (/client/*, /internal/*)
CLIENT_TOOLS_PASSWORD=       # Shared password for the internal tools
CLIENT_TOOLS_SESSION_SECRET= # Signs the pg_client_tools session cookie

# HubSpot listing sync (lib/listing-sync, lib/ai)
CRON_SECRET=                 # Bearer secret for /api/cron/sync-hubspot-listings (random, >= 16 chars)
PIPELINE_SITE_URL=           # Base URL for website_preview_url / live_website_url (https://www.portergoldberg.com in production)
LISTING_SYNC_HUBSPOT_ALLOW_RECORDS= # HubSpot record ids the sync may write (comma-separated), or "all" at rollout
# AI Gateway auth: Vercel OIDC on deployments (automatic); locally `vercel env pull .env.development.local`
# (VERCEL_OIDC_TOKEN, ~12 h) or AI_GATEWAY_API_KEY
# Local runs of the routes only (writes are refused outside Vercel production without these):
LISTING_SYNC_DATASET=        # e.g. staging (production is refused)
LISTING_SYNC_HUBSPOT=        # print | write

# Email (SMTP - alternative to Resend)
SMTP_HOST=                   # SMTP server host
SMTP_PORT=                   # SMTP port (usually 587)
SMTP_USER=                   # SMTP username
SMTP_PASS=                   # SMTP password
SMTP_FROM_EMAIL=             # Sender email address
CONTACT_EMAIL=               # Primary contact form recipient
CONTACT_CC_EMAIL=            # CC recipient for contact forms
```
