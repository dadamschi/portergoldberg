/**
 * Reads a PDF with poppler (pdftotext, pdfimages, pdftoppm): text per page, a small render of each page,
 * and every embedded raster image as its original bytes. Install poppler with `brew install poppler`.
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

export type PdfPage = {
  number: number
  /** Text in content order (`pdftotext`). */
  text: string
  /** Text laid out like the page (`pdftotext -layout`). */
  layoutText: string
  /** Text in stream order (`pdftotext -raw`). Unlike `text`, it keeps hyphens at line breaks ("full-\nextension"). */
  rawText: string
  /** Small JPEG render of the page, for the model to see the layout. */
  render: Buffer
}

export type PdfImage = {
  /** `<prefix><page>-<index on page>`, e.g. b4-0 for the first image on brochure page 4. */
  id: string
  page: number
  width: number
  height: number
  ext: 'jpg' | 'png'
  mimeType: 'image/jpeg' | 'image/png'
  bytes: Buffer
  sha1: string
}

export type PdfDocument = {
  file: string
  fileName: string
  bytes: Buffer
  sha1: string
  sha256: string
  pages: PdfPage[]
  images: PdfImage[]
}

async function tool(command: string, args: string[]): Promise<string> {
  try {
    const { stdout } = await run(command, args, { maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' })
    return stdout
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      throw new Error(`${command} is not installed. Install poppler: brew install poppler`, { cause: error })
    }
    throw new Error(`${command} ${args.join(' ')} failed: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    })
  }
}

function hash(algorithm: 'sha1' | 'sha256', bytes: Buffer): string {
  return createHash(algorithm).update(bytes).digest('hex')
}

async function pageCount(file: string): Promise<number> {
  const info = await tool('pdfinfo', [file])
  const match = /^Pages:\s+(\d+)$/m.exec(info)
  if (!match) throw new Error(`pdfinfo did not report a page count for ${file}`)
  return Number(match[1])
}

type ListedImage = { page: number; num: number; width: number; height: number; type: string; enc: string }

/** Parses `pdfimages -list`. Only `image` rows are pictures; `smask` rows are their transparency masks. */
function parseImageList(list: string): ListedImage[] {
  const rows: ListedImage[] = []
  for (const line of list.split('\n').slice(2)) {
    const cols = line.trim().split(/\s+/)
    if (cols.length < 9) continue
    const [page, num, type, width, height, , , , enc] = cols
    rows.push({ page: Number(page), num: Number(num), type, width: Number(width), height: Number(height), enc })
  }
  return rows
}

/**
 * Reads one PDF. `prefix` names its images (`b` brochure, `r` renderings). `workDir` must be an empty
 * directory for the extracted image files.
 */
export async function readPdf(file: string, prefix: string, workDir: string): Promise<PdfDocument> {
  const bytes = await readFile(file)
  if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error(`${file} is not a PDF`)
  const count = await pageCount(file)

  const pages: PdfPage[] = []
  for (let number = 1; number <= count; number++) {
    const range = ['-f', String(number), '-l', String(number)]
    const text = await tool('pdftotext', [...range, '-enc', 'UTF-8', file, '-'])
    const layoutText = await tool('pdftotext', [...range, '-layout', '-enc', 'UTF-8', file, '-'])
    const rawText = await tool('pdftotext', [...range, '-raw', '-enc', 'UTF-8', file, '-'])
    const renderBase = path.join(workDir, `${prefix}-page-${number}`)
    await tool('pdftoppm', [...range, '-r', '60', '-jpeg', '-singlefile', file, renderBase])
    pages.push({ number, text, layoutText, rawText, render: await readFile(`${renderBase}.jpg`) })
  }

  const listed = parseImageList(await tool('pdfimages', ['-list', file])).filter((row) => row.type === 'image')
  const imageDir = path.join(workDir, `${prefix}-images`)
  await run('mkdir', ['-p', imageDir])
  await tool('pdfimages', ['-j', '-png', file, path.join(imageDir, 'img')])
  const written = await readdir(imageDir)

  const perPage = new Map<number, number>()
  const images: PdfImage[] = []
  for (const row of listed) {
    const stem = `img-${String(row.num).padStart(3, '0')}.`
    const name = written.find((candidate) => candidate.startsWith(stem))
    if (!name) throw new Error(`pdfimages did not write image ${row.num} of ${file}`)
    const ext = name.endsWith('.jpg') ? 'jpg' : name.endsWith('.png') ? 'png' : null
    if (!ext) throw new Error(`Unexpected image file ${name} from ${file} (only JPEG and PNG are supported)`)
    const index = perPage.get(row.page) ?? 0
    perPage.set(row.page, index + 1)
    const imageBytes = await readFile(path.join(imageDir, name))
    images.push({
      id: `${prefix}${row.page}-${index}`,
      page: row.page,
      width: row.width,
      height: row.height,
      ext,
      mimeType: ext === 'jpg' ? 'image/jpeg' : 'image/png',
      bytes: imageBytes,
      sha1: hash('sha1', imageBytes),
    })
  }

  return { file, fileName: path.basename(file), bytes, sha1: hash('sha1', bytes), sha256: hash('sha256', bytes), pages, images }
}

/** Photos, plans and maps; leaves out thin banners (logo strips) and tiny icons. */
export function isContentImage(image: PdfImage): boolean {
  const ratio = Math.max(image.width, image.height) / Math.min(image.width, image.height)
  return Math.min(image.width, image.height) >= 200 && ratio <= 4
}
