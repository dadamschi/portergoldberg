import { NextRequest, NextResponse } from 'next/server'
import { writeClient } from '@/lib/client'
import { requireClientToolsSession } from '@/lib/auth/require-session'
import { MAX_PDF_BYTES } from '@/lib/listing-editor'

export const dynamic = 'force-dynamic'

/** Uploads one brochure PDF to the Sanity asset store. Body: multipart form with a `file` field. */
export async function POST(request: NextRequest) {
  try {
    await requireClientToolsSession()
  } catch {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const form = await request.formData()
  const file = form.get('file')
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Missing file' }, { status: 400 })
  }
  if (file.type !== 'application/pdf') {
    return NextResponse.json({ error: `Unsupported file type "${file.type}". Upload a PDF.` }, { status: 415 })
  }
  if (file.size === 0 || file.size > MAX_PDF_BYTES) {
    return NextResponse.json(
      { error: `PDF must be between 1 byte and ${MAX_PDF_BYTES / 1024 / 1024}MB. Upload larger PDFs in Sanity Studio.` },
      { status: 413 }
    )
  }

  try {
    const asset = await writeClient.assets.upload('file', Buffer.from(await file.arrayBuffer()), {
      filename: file.name,
      contentType: file.type,
    })
    return NextResponse.json({ assetId: asset._id, url: asset.url, filename: asset.originalFilename ?? file.name })
  } catch (error) {
    console.error('Listing PDF upload failed:', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Upload failed' }, { status: 502 })
  }
}
