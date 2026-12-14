/**
 * Scores the rooms in the drafted unit listings against a fixture's expected rooms (read-only).
 *
 *   npx tsx scripts/pipeline/score-floorplan.ts --fixture scripts/pipeline/fixtures/1658-burling-test.json --dataset staging
 *
 * A room matches when its size is the same (either orientation) and its name shares a key word with
 * the expected name. Levels are counted with lib/ai's own rule (floorplan/levels.ts).
 */

import { config } from 'dotenv'
import { parseDimensions } from '../../lib/ai/floorplan/dimensions'
import { interiorLevels } from '../../lib/ai/floorplan/levels'
import { createPipelineClient } from '../../lib/ai/sanity-client'
import type { Room } from '../../types'
import { fixtureExpected, readFixtureJson } from './fixture'

config({ path: '.env.local', quiet: true })

const STOP_WORDS = new Set(['room', 'the', 'and', 'private', 'a', 'of'])

function keyWords(name: string): Set<string> {
  return new Set(
    name
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((word) => word.length > 0 && !STOP_WORDS.has(word))
  )
}

function sameSize(a: string, b: string): boolean {
  const x = parseDimensions(a)
  const y = parseDimensions(b)
  if (!x || !y) return false
  const close = (p: number, q: number) => Math.abs(p - q) < 0.01
  return (
    (close(x.widthFeet, y.widthFeet) && close(x.lengthFeet, y.lengthFeet)) ||
    (close(x.widthFeet, y.lengthFeet) && close(x.lengthFeet, y.widthFeet))
  )
}

function nameMatches(expected: string, actual: string): boolean {
  const want = keyWords(expected)
  const got = keyWords(actual)
  // "Bedroom 2" must keep its number; otherwise one shared key word is enough.
  const numbers = [...want].filter((word) => /^\d+$/.test(word))
  if (numbers.some((number) => !got.has(number))) return false
  return [...want].some((word) => !/^\d+$/.test(word) && got.has(word))
}

function parseArgs(argv: string[]): { fixture: string; dataset: string } {
  const values = new Map<string, string>()
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] !== '--fixture' && argv[i] !== '--dataset') throw new Error(`Unknown argument "${argv[i]}"`)
    values.set(argv[i], argv[i + 1])
  }
  const fixture = values.get('--fixture')
  const dataset = values.get('--dataset')
  if (!fixture || !dataset) throw new Error('Usage: --fixture <fixture.json> --dataset staging')
  return { fixture, dataset }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  const expected = fixtureExpected(await readFixtureJson(args.fixture))
  const client = createPipelineClient(args.dataset)
  let failures = 0

  for (const [hubspotId, unit] of expected) {
    const draftId = `drafts.listing-hs-${hubspotId}`
    const doc = await client.fetch<{ rooms: Room[] | null } | null>(`*[_id == $id][0]{rooms}`, { id: draftId })
    if (!doc) throw new Error(`${draftId} does not exist in ${args.dataset}; run build-draft.ts first`)
    const rooms = doc.rooms ?? []
    const unmatched = [...rooms]
    const lines: string[] = []
    let matched = 0
    for (const want of unit.rooms) {
      const index = unmatched.findIndex((room) => sameSize(want.size, room.dimensionsRaw) && nameMatches(want.name, room.name))
      if (index >= 0) {
        const room = unmatched.splice(index, 1)[0]
        matched++
        lines.push(`  ok    ${want.name.padEnd(22)} ${want.size.padEnd(12)} ← ${room.name} ${room.dimensionsRaw} [${room.level}, ${room.confidence}]`)
      } else {
        const sameName = rooms.find((room) => nameMatches(want.name, room.name))
        lines.push(
          `  MISS  ${want.name.padEnd(22)} ${want.size.padEnd(12)}` +
            (sameName ? ` ← read as ${sameName.name} ${sameName.dimensionsRaw} [${sameName.confidence}]` : ' ← not found')
        )
      }
    }
    const levels = interiorLevels(rooms)
    const levelsOk = levels.length === unit.interiorLevels
    console.log(
      `\n${unit.label} (${draftId}): sizes ${matched} of ${unit.rooms.length}; interior levels ${levels.length} ` +
        `(${levels.join(', ') || 'none'}), expected ${unit.interiorLevels} ${levelsOk ? 'ok' : 'MISMATCH'}`
    )
    for (const line of lines) console.log(line)
    for (const extra of unmatched) console.log(`  extra ${extra.name} ${extra.dimensionsRaw} [${extra.level}, ${extra.confidence}]`)
    if (!levelsOk) failures++
  }
  if (failures > 0) process.exitCode = 1
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
