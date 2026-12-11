import { ALLOWED_IMAGE_MIME_TYPES, MAX_IMAGE_BYTES, MAX_PDF_BYTES, type EditorFile } from '@/lib/listing-editor'

// Vercel serverless request bodies are capped at ~4.5MB, so larger photos are
// downscaled in the browser before upload. The server still enforces 20MB.
const DIRECT_UPLOAD_LIMIT_BYTES = 4 * 1024 * 1024
const DOWNSCALE_MAX_EDGE = 2800

export type UploadedImage = { assetId: string; url: string }

type UploadResponse = { assetId?: string; url?: string; filename?: string; error?: string }

async function prepareImage(file: File): Promise<File> {
  if (!(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(file.type)) {
    throw new Error(`${file.name}: unsupported type "${file.type || 'unknown'}". Use JPEG, PNG, WebP, GIF or AVIF.`)
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error(`${file.name} is larger than ${MAX_IMAGE_BYTES / 1024 / 1024}MB`)
  }
  if (file.size <= DIRECT_UPLOAD_LIMIT_BYTES) return file
  if (file.type === 'image/gif') {
    throw new Error(`${file.name}: GIFs over 4MB cannot be uploaded. Use a smaller file.`)
  }

  const jpeg = await toJpeg(file, DOWNSCALE_MAX_EDGE)
  if (jpeg.size > 4.4 * 1024 * 1024) {
    throw new Error(`${file.name} is still too large after compression. Use a smaller file.`)
  }
  return jpeg
}

/** Re-encodes an image as a JPEG (white background) no larger than `maxEdge` on its long side. */
export async function toJpeg(file: File, maxEdge: number): Promise<File> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not prepare the image')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
  if (!blob) throw new Error(`${file.name}: could not compress the image`)
  return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
}

async function post(endpoint: string, file: File): Promise<UploadResponse> {
  const body = new FormData()
  body.set('file', file)
  const res = await fetch(endpoint, { method: 'POST', body })
  if (res.status === 401) throw new Error('Your session has expired. Log in again in another tab, then retry.')
  const data: UploadResponse = await res.json()
  if (!res.ok) throw new Error(data.error ?? `Upload failed (${res.status})`)
  return data
}

export async function uploadImage(file: File): Promise<UploadedImage> {
  const data = await post('/api/listings/images', await prepareImage(file))
  if (!data.assetId || !data.url) throw new Error('Upload response was missing the asset')
  return { assetId: data.assetId, url: data.url }
}

export async function uploadPdf(file: File): Promise<EditorFile> {
  if (file.type !== 'application/pdf') throw new Error(`${file.name} is not a PDF`)
  if (file.size > MAX_PDF_BYTES) {
    throw new Error(`${file.name} is larger than ${MAX_PDF_BYTES / 1024 / 1024}MB. Upload it in Sanity Studio instead.`)
  }
  const data = await post('/api/listings/files', file)
  if (!data.assetId || !data.url) throw new Error('Upload response was missing the asset')
  return { assetId: data.assetId, url: data.url, filename: data.filename ?? file.name }
}

export function thumb(url: string, width = 240): string {
  return `${url}?w=${width}&auto=format`
}
