import { NextRequest, NextResponse } from 'next/server'
import { writeClient } from '@/lib/client'
import { requireClientToolsSession } from '@/lib/auth/require-session'
import { ALLOWED_IMAGE_MIME_TYPES, MAX_IMAGE_BYTES } from '@/lib/listing-editor'

export const dynamic = 'force-dynamic'

/** Uploads one image to the Sanity asset store. Body: multipart form with a `file` field. */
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
  if (!(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(file.type)) {
    return NextResponse.json(
      { error: `Unsupported file type "${file.type}". Use JPEG, PNG, WebP, GIF or AVIF.` },
      { status: 415 }
    )
  }
  if (file.size === 0 || file.size > MAX_IMAGE_BYTES) {
    return NextResponse.json(
      { error: `Image must be between 1 byte and ${MAX_IMAGE_BYTES / 1024 / 1024}MB` },
      { status: 413 }
    )
  }

  try {
    const asset = await writeClient.assets.upload('image', Buffer.from(await file.arrayBuffer()), {
      filename: file.name,
      contentType: file.type,
    })
    return NextResponse.json({ assetId: asset._id, url: asset.url })
  } catch (error) {
    console.error('Listing image upload failed:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Upload failed' },
      { status: 502 }
    )
  }
}
