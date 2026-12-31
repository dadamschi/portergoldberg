/**
 * Brochure PDFs and replacement floor plan images reach the server through the private Vercel Blob store: the browser uploads them directly
 * (client uploads, so the 4.5 MB function body limit does not apply), the import reads them by pathname and
 * deletes them once the import has succeeded.
 *
 * The store's env vars carry a custom prefix, so the token is passed explicitly to every call instead of
 * relying on BLOB_READ_WRITE_TOKEN.
 */
import { del, get } from '@vercel/blob'

/** Every upload goes under this folder; the server refuses pathnames outside it. */
export const UPLOAD_PREFIX = 'property-import/'
export const MAX_PDF_BYTES = 50 * 1024 * 1024
export const MAX_PLAN_BYTES = 25 * 1024 * 1024

/** Floor plan images the tool accepts, by file extension. */
export const PLAN_CONTENT_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' } as const

const PDF_PATH = /^property-import\/[A-Za-z0-9._ -]+\.pdf$/i
const PLAN_PATH = /^property-import\/plan-[A-Za-z0-9._ -]+\.(png|jpe?g|webp)$/i

/** For the pages: whether this server can issue upload tokens at all. */
export function uploadsConfigured(): boolean {
  return Boolean(process.env.PORTERGOLDBERG_BLOB_READ_WRITE_TOKEN)
}

export function blobToken(): string {
  const token = process.env.PORTERGOLDBERG_BLOB_READ_WRITE_TOKEN
  if (!token) throw new Error('Uploads are not configured: PORTERGOLDBERG_BLOB_READ_WRITE_TOKEN is not set.')
  return token
}

/** The upload is not in the store (any more): uploads expire a day after they are made. */
export class UploadMissingError extends Error {
  constructor(what: string) {
    super(`The uploaded ${what} could not be found. Please choose the file and upload it again.`)
    this.name = 'UploadMissingError'
  }
}

/** What an upload path is for: a brochure PDF, or a floor plan image (`plan-` prefix). */
export function uploadKind(pathname: string): 'pdf' | 'plan' {
  if (pathname.startsWith(UPLOAD_PREFIX) && !pathname.includes('..')) {
    if (PDF_PATH.test(pathname)) return 'pdf'
    if (PLAN_PATH.test(pathname)) return 'plan'
  }
  throw new Error(`Refusing upload path "${pathname}"`)
}

/** Throws unless `pathname` is a PDF under the upload folder (no `..`, no other folders). */
export function assertUploadPathname(pathname: string): void {
  if (uploadKind(pathname) !== 'pdf') throw new Error(`Refusing upload path "${pathname}"`)
}

/** Reads an uploaded floor plan image (`property-import/plan-...`). */
export async function readUploadedPlan(pathname: string): Promise<Buffer> {
  if (uploadKind(pathname) !== 'plan') throw new Error(`Refusing upload path "${pathname}"`)
  const result = await get(pathname, { access: 'private', token: blobToken(), useCache: false })
  if (!result || result.statusCode !== 200) throw new UploadMissingError('floor plan')
  if (result.blob.size > MAX_PLAN_BYTES) throw new Error('The floor plan is larger than 25 MB.')
  return Buffer.from(await new Response(result.stream).arrayBuffer())
}

export async function deleteUploadedPlan(pathname: string): Promise<void> {
  if (uploadKind(pathname) !== 'plan') throw new Error(`Refusing upload path "${pathname}"`)
  await del(pathname, { token: blobToken() })
}

export async function readUploadedPdf(pathname: string): Promise<Buffer> {
  assertUploadPathname(pathname)
  const result = await get(pathname, { access: 'private', token: blobToken(), useCache: false })
  if (!result || result.statusCode !== 200) throw new UploadMissingError('PDF')
  if (result.blob.size > MAX_PDF_BYTES) throw new Error('The uploaded PDF is larger than 50 MB.')
  return Buffer.from(await new Response(result.stream).arrayBuffer())
}

export async function deleteUploadedPdfs(pathnames: string[]): Promise<void> {
  pathnames.forEach(assertUploadPathname)
  if (pathnames.length > 0) await del(pathnames, { token: blobToken() })
}
