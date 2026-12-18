/**
 * Brochure PDFs reach the server through the private Vercel Blob store: the browser uploads them directly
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

/** For the pages: whether this server can issue upload tokens at all. */
export function uploadsConfigured(): boolean {
  return Boolean(process.env.PORTERGOLDBERG_BLOB_READ_WRITE_TOKEN)
}

export function blobToken(): string {
  const token = process.env.PORTERGOLDBERG_BLOB_READ_WRITE_TOKEN
  if (!token) throw new Error('Uploads are not configured: PORTERGOLDBERG_BLOB_READ_WRITE_TOKEN is not set.')
  return token
}

/** Throws unless `pathname` is a PDF under the upload folder (no `..`, no other folders). */
export function assertUploadPathname(pathname: string): void {
  if (!pathname.startsWith(UPLOAD_PREFIX) || pathname.includes('..') || !/^property-import\/[A-Za-z0-9._ -]+\.pdf$/i.test(pathname)) {
    throw new Error(`Refusing upload path "${pathname}"`)
  }
}

export async function readUploadedPdf(pathname: string): Promise<Buffer> {
  assertUploadPathname(pathname)
  const result = await get(pathname, { access: 'private', token: blobToken(), useCache: false })
  if (!result || result.statusCode !== 200) throw new Error('The uploaded PDF could not be found. Please upload it again.')
  if (result.blob.size > MAX_PDF_BYTES) throw new Error('The uploaded PDF is larger than 50 MB.')
  return Buffer.from(await new Response(result.stream).arrayBuffer())
}

export async function deleteUploadedPdfs(pathnames: string[]): Promise<void> {
  pathnames.forEach(assertUploadPathname)
  if (pathnames.length > 0) await del(pathnames, { token: blobToken() })
}
