/**
 * Reads a PDF in plain JavaScript, so it runs the same in the CLI and on Vercel Functions (no poppler):
 * - text per page with unpdf (pdf.js). Line-break hyphens are kept ("three-\nbedroom").
 * - every embedded JPEG as its original bytes, read straight from the PDF's image streams with pdf-lib.
 *   These are byte-for-byte what `pdfimages -j` writes, so nothing is re-encoded.
 * - other content-sized images (Flate-compressed, e.g. a logo with transparency) decoded by pdf.js and
 *   saved as PNG.
 */
import { createHash } from 'node:crypto'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, type PDFObject } from 'pdf-lib'
import sharp from 'sharp'
import { extractImages, extractText, getDocumentProxy } from 'unpdf'

export type PdfPage = {
  number: number
  /** Text layer of the page. Keeps hyphens at line breaks ("full-\nextension"). */
  text: string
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
  fileName: string
  bytes: Buffer
  sha1: string
  sha256: string
  pages: PdfPage[]
  images: PdfImage[]
}

function hash(algorithm: 'sha1' | 'sha256', bytes: Buffer): string {
  return createHash(algorithm).update(bytes).digest('hex')
}

function numberValue(value: PDFObject | undefined, what: string): number {
  if (!(value instanceof PDFNumber)) throw new Error(`PDF image has no ${what}`)
  return value.asNumber()
}

function filters(stream: PDFRawStream): string[] {
  const filter = stream.dict.lookup(PDFName.of('Filter'))
  if (filter === undefined) return []
  if (filter instanceof PDFArray) return filter.asArray().map((item) => item.toString())
  return [filter.toString()]
}

/** Photos, plans and maps; leaves out thin banners (logo strips) and tiny icons. */
export function isContentImage(image: { width: number; height: number }): boolean {
  const ratio = Math.max(image.width, image.height) / Math.min(image.width, image.height)
  return Math.min(image.width, image.height) >= 200 && ratio <= 4
}

/** Every image a page draws, including images inside form XObjects, in resource order, each once. */
function pageImages(pdf: PDFDocument, resources: PDFDict | undefined, seen: Set<string>): PDFRawStream[] {
  if (!resources) return []
  const xObjects = resources.lookup(PDFName.of('XObject'))
  if (!(xObjects instanceof PDFDict)) return []
  const out: PDFRawStream[] = []
  for (const [, ref] of xObjects.entries()) {
    const id = ref.toString()
    if (seen.has(id)) continue
    seen.add(id)
    const object = pdf.context.lookup(ref)
    if (!(object instanceof PDFRawStream)) continue
    const subtype = object.dict.lookup(PDFName.of('Subtype'))?.toString()
    if (subtype === '/Form') {
      const nested = object.dict.lookup(PDFName.of('Resources'))
      out.push(...pageImages(pdf, nested instanceof PDFDict ? nested : undefined, seen))
    } else if (subtype === '/Image') {
      out.push(object)
    }
  }
  return out
}

type DecodedImage = Awaited<ReturnType<typeof extractImages>>[number]

/** A pdf.js-decoded image (RGBA, RGB or gray pixels) as PNG. */
async function toPng(image: DecodedImage, where: string): Promise<Buffer> {
  const channels = image.data.length / (image.width * image.height)
  if (channels !== 1 && channels !== 2 && channels !== 3 && channels !== 4) {
    throw new Error(`Could not decode the picture on ${where} (${image.width}×${image.height}).`)
  }
  return sharp(Buffer.from(image.data), { raw: { width: image.width, height: image.height, channels } }).png().toBuffer()
}

/** Reads one PDF. `prefix` names its images (`b` brochure, `r` renderings). */
export async function readPdf(bytes: Buffer, fileName: string, prefix: string): Promise<PdfDocument> {
  if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error(`${fileName} is not a PDF file.`)

  const pdf = await PDFDocument.load(bytes, { updateMetadata: false })
  const proxy = await getDocumentProxy(new Uint8Array(bytes))
  const { text } = await extractText(proxy, { mergePages: false })
  if (text.length !== pdf.getPageCount()) {
    throw new Error(`${fileName}: the text reader found ${text.length} pages, the image reader ${pdf.getPageCount()}.`)
  }
  // pdf.js reads some fonts' apostrophe as U+02BC (modifier letter); the PDF shows a right single quote.
  const pages: PdfPage[] = text.map((pageText, index) => ({ number: index + 1, text: pageText.replace(/\u02BC/g, '\u2019') }))

  const images: PdfImage[] = []
  for (const [pageIndex, page] of pdf.getPages().entries()) {
    const number = pageIndex + 1
    const where = `page ${number} of ${fileName}`
    let decoded: DecodedImage[] | null = null
    let index = 0
    for (const stream of pageImages(pdf, page.node.Resources(), new Set())) {
      const width = numberValue(stream.dict.lookup(PDFName.of('Width')), 'width')
      const height = numberValue(stream.dict.lookup(PDFName.of('Height')), 'height')
      const streamFilters = filters(stream)
      const isJpeg = streamFilters.length === 1 && streamFilters[0] === '/DCTDecode'
      // Small images and thin strips (icons, rules) are never offered to the model; skip decoding them.
      if (!isJpeg && !isContentImage({ width, height })) continue
      let imageBytes: Buffer
      if (isJpeg) {
        imageBytes = Buffer.from(stream.contents)
      } else {
        decoded ??= await extractImages(proxy, number)
        const matchIndex = decoded.findIndex((candidate) => candidate.width === width && candidate.height === height)
        if (matchIndex === -1) throw new Error(`Could not decode the ${width}×${height} picture on ${where}.`)
        const [match] = decoded.splice(matchIndex, 1)
        imageBytes = await toPng(match, where)
      }
      images.push({
        id: `${prefix}${number}-${index++}`,
        page: number,
        width,
        height,
        ext: isJpeg ? 'jpg' : 'png',
        mimeType: isJpeg ? 'image/jpeg' : 'image/png',
        bytes: imageBytes,
        sha1: hash('sha1', imageBytes),
      })
    }
  }

  return { fileName, bytes, sha1: hash('sha1', bytes), sha256: hash('sha256', bytes), pages, images }
}
