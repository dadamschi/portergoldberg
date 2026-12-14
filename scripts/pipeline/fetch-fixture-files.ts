/**
 * Downloads a fixture's files from the public Sanity CDN into a directory outside the repo, so large
 * binaries are never committed. Existing files are kept.
 *
 *   npx tsx scripts/pipeline/fetch-fixture-files.ts --fixture scripts/pipeline/fixtures/1658-burling-test.json --out /tmp/a4-fixtures
 */

import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fixtureFiles, readFixtureJson } from './fixture'

function parseArgs(argv: string[]): { fixture: string; out: string } {
  const values = new Map<string, string>()
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i]
    const value = argv[i + 1]
    if (flag !== '--fixture' && flag !== '--out') throw new Error(`Unknown argument "${flag}"`)
    if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value`)
    values.set(flag, value)
  }
  const fixture = values.get('--fixture')
  const out = values.get('--out')
  if (!fixture || !out) throw new Error('Usage: --fixture <fixture.json> --out <dir outside the repo>')
  return { fixture, out }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  const outDir = path.resolve(args.out)
  const relative = path.relative(process.cwd(), outDir)
  if (!relative.startsWith('..') && !path.isAbsolute(relative)) throw new Error(`--out ${outDir} is inside the repo`)
  await mkdir(outDir, { recursive: true })
  for (const file of fixtureFiles(await readFixtureJson(args.fixture))) {
    const target = path.join(outDir, file.localName)
    if (existsSync(target)) {
      console.log(`exists  ${file.localName}`)
      continue
    }
    const response = await fetch(file.sourceUrl)
    if (!response.ok) throw new Error(`GET ${file.sourceUrl} failed with ${response.status}`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    await writeFile(target, bytes)
    console.log(`fetched ${file.localName} (${bytes.byteLength} bytes)`)
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
