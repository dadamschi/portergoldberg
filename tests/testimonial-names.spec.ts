import { test, expect } from '@playwright/test'

// Full client names may only reach the browser when "Show Full Name" is on in Studio.
// Reads the names from the public dataset and checks the served HTML (which carries the visible
// text, the JSON-LD and the props of client components). Failures list document ids, never names.

const PROJECT_ID = 'mw8duas2'
// The same expression as lib/client.ts, so a local run reads the dataset the local app reads.
// Against a remote BASE_URL nothing ties the two together. The review count check below catches a
// wrong dataset only when it holds a different number of testimonials.
const DATASET = process.env.NEXT_PUBLIC_SANITY_DATASET || 'production'
// Names are matched as plain substrings, on purpose: in the serialized page an escape that ends in
// a letter ("\n", "\u003e") can sit right before a name, so a word-boundary match could miss a leak.
// A very short name would match by coincidence, so the test refuses to judge one.
const MIN_NAME_LENGTH = 5
const QUERY = '*[_type == "testimonial"]{_id, clientName, "full": showFullName == true, "pinned": pinOnHomePage == true}'

type NameRow = { _id: string; clientName: string; full: boolean; pinned: boolean }

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** The spellings a name can take in HTML text, in JSON-LD and in the serialized component props. */
function spellings(name: string): string[] {
  const json = JSON.stringify(name).slice(1, -1)
  return [...new Set([
    name,
    escapeHtml(name),
    escapeHtml(name).replace(/'/g, '&#x27;').replace(/"/g, '&quot;'),
    json,
    name.replace(/&/g, '\\u0026'),
    JSON.stringify(json).slice(1, -1),
  ])]
}

function idsFoundIn(body: string, rows: NameRow[]): string[] {
  return rows.filter((row) => spellings(row.clientName).some((s) => body.includes(s))).map((row) => row._id)
}

test('full names of testimonials with Show Full Name off are not in the page source', async ({ request }) => {
  const response = await request.get(
    `https://${PROJECT_ID}.api.sanity.io/v2024-01-01/data/query/${DATASET}?query=${encodeURIComponent(QUERY)}`
  )
  expect(response.ok()).toBe(true)
  const rows: NameRow[] = (await response.json()).result
  const hidden = rows.filter((row) => !row.full)
  const shown = rows.filter((row) => row.full)
  expect(hidden.length, 'the dataset has testimonials with Show Full Name off').toBeGreaterThan(0)
  expect(
    rows.filter((row) => row.clientName.trim().length < MIN_NAME_LENGTH).map((row) => row._id),
    `testimonials whose name is under ${MIN_NAME_LENGTH} characters, too short to look for in a page`
  ).toEqual([])

  const homeResponse = await request.get('/')
  const listResponse = await request.get('/testimonials')
  expect(homeResponse.status(), 'status of /').toBe(200)
  expect(listResponse.status(), 'status of /testimonials').toBe(200)
  const home = await homeResponse.text()
  const list = await listResponse.text()

  // The pages really rendered their testimonials: an error page or an empty list has no names
  // either. These hold whether or not any testimonial has Show Full Name on.
  expect(home, 'the homepage carousel rendered').toContain('pg-testimonial-avatar')
  expect(list, `the JSON-LD of /testimonials counts the ${rows.length} testimonials of the ${DATASET} dataset`)
    .toContain(`"reviewCount":${rows.length}`)

  expect(idsFoundIn(home, hidden), 'testimonials whose full name is in the source of /').toEqual([])
  expect(idsFoundIn(list, hidden), 'testimonials whose full name is in the source of /testimonials').toEqual([])
  expect(home).not.toContain('clientName')
  expect(list).not.toContain('clientName')

  // Show Full Name on: /testimonials still shows the name (the homepage carousel shows initials).
  expect(idsFoundIn(list, shown).sort()).toEqual(shown.map((row) => row._id).sort())
})
