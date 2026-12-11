# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Documentation (Obsidian Vault)

**CRITICAL: All project documentation lives in the Obsidian vault, NOT in the repository.**

- **Vault path**: Check using `mcp__obsidian-vault__vault_list` with path `portergoldberg`
- **Always check Obsidian first** for any documentation before creating new files
- **Never create `.md` files in the repo** for documentation (README.md is the exception)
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
npm run check:sitemap    # Verify sitemap.xml is up-to-date
npx tsx scripts/<script-name>.ts  # Run TypeScript scripts directly (preferred)
npx ts-node scripts/<script-name>.ts  # Alternative script runner

# Sanity Studio deployment
cd studio && npm run deploy
```

## Before Pushing

- **Check `public/sitemap.xml`** - update if routes were added/removed/renamed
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

- Sets `x-url` and `x-pathname` headers for server components (used for 404 tracking)
- Adds security headers (X-Content-Type-Options, X-Frame-Options, etc.)

## Sanity

**Project ID**: `mw8duas2` | **Dataset**: `production` | **API Version**: `2024-01-01`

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

## Seller Questionnaire

Online version of the Seller's Questionnaire PDF at `/seller-questionnaire` (short link `/sq`, noindex). Agents build prefilled links at `/client/seller-questionnaire-link` (`?agent=samantha|lauren&address=&unit=`).

- **Form definition**: `lib/seller-questionnaire.ts` (sections, fields, validation, masking). Studio schema `studio/schemas/sellerQuestionnaire.js` mirrors it.
- **Server action**: `app/seller-questionnaire/actions.ts` → Sanity → HubSpot (find/create contact + note) → Resend email with Studio link.
- **PRIVACY**: `production` is a public dataset. Questionnaires MUST use a dotted `_id` (`sellerQuestionnaire.<uuid>`) — sub-path IDs are never returned to unauthenticated queries. Never query them from client-side code or expose them via a public route.
- **Condo PDFs** are emailed as Resend attachments only (≤4 MB total), never uploaded to Sanity (asset URLs are public).
- **Not collected online**: alarm code (get by phone). Utility account numbers are optional, masked in HubSpot/email, never saved to localStorage.
- **Env**: `SANITY_API_WRITE_TOKEN`, `HUBSPOT_API_KEY`, `RESEND_API_KEY` — the action throws if any is missing.

## Internal Tools Password & Listing Editor

- **Shared password**: Everything under `/client/*` except `/client/login` (the `/client/[slug]` CMS pages included), `/internal/*` and the internal APIs are gated in `middleware.ts` by `lib/auth/client-tools.ts` (HMAC-signed cookie). Env: `CLIENT_TOOLS_PASSWORD`, `CLIENT_TOOLS_SESSION_SECRET`. Server actions and upload routes also call `requireClientToolsSession()`.
- **Listing editor**: `/client/listings` (index + "New listing", created hidden from every public query) and `/client/listings/[id]` (`components/listing-editor/*`, `lib/listing-editor.ts`, `lib/listing-editor-server.ts`). Saves patch only changed fields with `ifRevisionId`. AI helpers (`SourceMaterialPanel` for pasted text / PDFs / images, `ListingInterviewPanel`, `floor-plans/FloorPlanReader`) share one review step (`ProposedUpdates`, `lib/listing-patch.ts`) and only change the draft form; Save still writes. Floor plan work: read `lib/floor-plans/AGENTS.md` first.
- **Property website section visibility**: `propertySite.hiddenSections` (keys in `lib/property-sections.ts`, mirrored in `studio/schemas/listingPropertySite.js`). Units have `hidden`, `status`, price/beds/baths/sqft, `level`, extra `floorPlans` and `photos`.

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
| `/api/listings/images` | POST | Listing editor image upload to Sanity (session required) |
| `/api/listings/files` | POST | Listing editor brochure PDF upload to Sanity, max 4MB (session required) |
| `/api/listings/[id]/interview` | POST | Listing interview assistant, streams the Hermes chat (`HERMES_API_URL` = the `/p/interview` profile base, `HERMES_API_KEY`; session required) |
| `/api/listings/[id]/floor-plan` | POST | Reads a unit's floor plans with Gemini on the Vercel AI Gateway (`lib/floor-plans/`; OIDC on Vercel, `VERCEL_OIDC_TOKEN` or `AI_GATEWAY_API_KEY` locally; session required) |
| `/api/listings/[id]/sources` | POST | Drafts listing fields from pasted text, PDFs and images (multipart, ≤4.4 MB, never stored) with Gemini on the AI Gateway (`lib/source-material-reader.ts`; session required) |

## SEO & Schema Markup

### Breadcrumb Schema

Pages use `BreadcrumbJsonLd` component from `components/JsonLd.tsx` for search engine breadcrumb navigation.

**Important**: When navigation structure changes, update breadcrumb schemas in corresponding pages.

**Current implementations:**
- `/buying` - Home → Buying a Home in Chicago
- `/selling/our-process` - Home → Sell Your Home → Our Process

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
| `/sq` | `/seller-questionnaire` (temporary; keeps `?agent=&address=`) |

## Environment Variables

```env
# Sanity CMS
NEXT_PUBLIC_SANITY_PROJECT_ID=mw8duas2
NEXT_PUBLIC_SANITY_DATASET=production
SANITY_API_READ_TOKEN=       # Server-side fetches (read-only)
SANITY_API_WRITE_TOKEN=      # Server-side writes (creating/updating documents)
SANITY_REVALIDATE_SECRET=    # Webhook auth for ISR

# External Services
HUBSPOT_API_KEY=             # HubSpot API access
RESEND_API_KEY=              # Resend email API (optional)
GITHUB_TOKEN=                # GitHub Issues for error tracking (fine-grained PAT)

# Email (SMTP - alternative to Resend)
SMTP_HOST=                   # SMTP server host
SMTP_PORT=                   # SMTP port (usually 587)
SMTP_USER=                   # SMTP username
SMTP_PASS=                   # SMTP password
SMTP_FROM_EMAIL=             # Sender email address
CONTACT_EMAIL=               # Primary contact form recipient
CONTACT_CC_EMAIL=            # CC recipient for contact forms
```
