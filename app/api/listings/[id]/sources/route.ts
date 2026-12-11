import { NextRequest, NextResponse } from 'next/server'
import { requireClientToolsSession } from '@/lib/auth/require-session'
import { AiReadError } from '@/lib/ai-result'
import { parseListingSnapshot, type ListingSnapshot } from '@/lib/listing-patch'
import { SOURCE_MAX_BODY_BYTES, SOURCE_MAX_FILES, SOURCE_MAX_TEXT_CHARS, type SourceMediaType } from '@/lib/source-material'
import { readSourceMaterial, type SourceFile } from '@/lib/source-material-reader'

export const dynamic = 'force-dynamic'
// Readings take ~10-40s; the reader gives up at 120s.
export const maxDuration = 150

function errorJson(error: string, code: string, status: number) {
  return NextResponse.json({ error, code }, { status })
}

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] // %PDF-
const JPEG_MAGIC = [0xff, 0xd8, 0xff]
const startsWith = (bytes: Uint8Array, magic: number[]) => magic.every((b, i) => bytes[i] === b)

async function parseForm(form: FormData): Promise<{ snapshot: ListingSnapshot; text: string; files: SourceFile[] }> {
  const extra = [...new Set(form.keys())].filter((k) => !['currentListing', 'text', 'files'].includes(k))
  if (extra.length > 0) throw new Error(`Unknown form fields: ${extra.join(', ')}`)

  const current = form.get('currentListing')
  if (typeof current !== 'string') throw new Error('currentListing is missing')
  let raw: unknown
  try {
    raw = JSON.parse(current)
  } catch {
    throw new Error('currentListing must be JSON')
  }
  const snapshot = parseListingSnapshot(raw)

  const text = form.get('text') ?? ''
  if (typeof text !== 'string') throw new Error('text must be a string')
  if (text.length > SOURCE_MAX_TEXT_CHARS) throw new Error(`text must be at most ${SOURCE_MAX_TEXT_CHARS} characters`)

  const entries = form.getAll('files')
  if (entries.length > SOURCE_MAX_FILES) throw new Error(`At most ${SOURCE_MAX_FILES} files can be read at once`)
  const files = await Promise.all(
    entries.map(async (entry, i): Promise<SourceFile> => {
      if (!(entry instanceof File)) throw new Error(`files[${i}] is not a file`)
      const bytes = new Uint8Array(await entry.arrayBuffer())
      let mediaType: SourceMediaType
      if (entry.type === 'application/pdf' && startsWith(bytes, PDF_MAGIC)) mediaType = 'application/pdf'
      else if (entry.type === 'image/jpeg' && startsWith(bytes, JPEG_MAGIC)) mediaType = 'image/jpeg'
      else throw new Error(`"${entry.name}" is not a PDF or a JPEG image (the editor converts images to JPEG before sending)`)
      return { name: entry.name.slice(0, 200) || `File ${i + 1}`, mediaType, bytes }
    })
  )
  if (text.trim() === '' && files.length === 0) throw new Error('Add some text or a file to read')
  return { snapshot, text, files }
}

/**
 * Drafts listing updates from source material (lib/source-material.ts). Multipart body: currentListing
 * (the editor's snapshot JSON), text, files (PDFs and JPEGs). Nothing is stored; the editor previews
 * the result for the agent to review and apply.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireClientToolsSession()
  } catch {
    return errorJson('Unauthorized', 'unauthorized', 401)
  }

  const { id } = await params
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return errorJson('Invalid listing id', 'bad_request', 400)

  const length = Number(request.headers.get('content-length') ?? 'NaN')
  if (!Number.isFinite(length)) return errorJson('The request has no Content-Length', 'bad_request', 411)
  if (length > SOURCE_MAX_BODY_BYTES) {
    return errorJson(`The material is ${(length / 1024 / 1024).toFixed(1)} MB; at most 4.4 MB can be read at once`, 'bad_request', 413)
  }

  let parsed: Awaited<ReturnType<typeof parseForm>>
  try {
    parsed = await parseForm(await request.formData())
  } catch (error) {
    return errorJson(error instanceof Error ? error.message : 'Invalid request', 'bad_request', 400)
  }

  try {
    return NextResponse.json(await readSourceMaterial({ listingId: id, ...parsed, signal: request.signal }))
  } catch (error) {
    if (error instanceof AiReadError) {
      console.error(`Source material read failed for listing ${id} (${error.code}):`, error.message)
      return errorJson(error.message, error.code, error.status)
    }
    throw error
  }
}
