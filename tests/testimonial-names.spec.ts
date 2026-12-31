import { test, expect } from '@playwright/test'

// Full client names may only reach the browser when "Show Full Name" is on in Studio.
// Reads the names from the public dataset and checks the served HTML (which carries the visible
// text, the JSON-LD and the props of client components). Failures list document ids, never names.

const PROJECT_ID = 'mw8duas2'
const DATASET = process.env.NEXT_PUBLIC_SANITY_DATASET || 'production'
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

  const home = await (await request.get('/')).text()
  const list = await (await request.get('/testimonials')).text()

  expect(idsFoundIn(home, hidden), 'testimonials whose full name is in the source of /').toEqual([])
  expect(idsFoundIn(list, hidden), 'testimonials whose full name is in the source of /testimonials').toEqual([])
  expect(home).not.toContain('clientName')
  expect(list).not.toContain('clientName')

  // Show Full Name on: /testimonials still shows the name (the homepage carousel shows initials).
  expect(idsFoundIn(list, shown).sort()).toEqual(shown.map((row) => row._id).sort())
})
