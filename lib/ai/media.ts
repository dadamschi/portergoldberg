/**
 * Turns attachment bytes into model file parts: images become JPEGs with a fixed long edge (sharp),
 * PDFs go as-is. Anything over the size limit or of another type throws.
 */

import sharp from 'sharp'
import type { FilePart } from 'ai'
import { AiError } from './gateway'
import { fileLabel, type AttachmentFile } from './inputs'

export const MAX_MODEL_FILE_BYTES = 8 * 1024 * 1024

export type PreparedFile = { part: FilePart; bytes: number; width: number | null; height: number | null }

/** Resizes so the long edge is exactly `longEdge` px (small plans are enlarged to help the model read text). */
async function toJpeg(bytes: Uint8Array, longEdge: number): Promise<{ data: Buffer; width: number; height: number }> {
  const { data, info } = await sharp(bytes, { failOn: 'error' })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize({ width: longEdge, height: longEdge, fit: 'inside' })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

export async function prepareForModel(file: AttachmentFile, options: { imageLongEdge: number }): Promise<PreparedFile> {
  if (file.size > MAX_MODEL_FILE_BYTES) {
    throw new AiError('file_too_large', `${fileLabel(file)} is ${(file.size / 1024 / 1024).toFixed(1)} MB; the limit is 8 MB`, {
      status: 413,
    })
  }
  const bytes = await file.load()
  if (file.mimeType === 'application/pdf') {
    return { part: { type: 'file', data: bytes, mediaType: 'application/pdf' }, bytes: bytes.byteLength, width: null, height: null }
  }
  if (file.mimeType === null || !file.mimeType.startsWith('image/')) {
    throw new AiError('unsupported_file', `${fileLabel(file)} is ${file.mimeType ?? 'of unknown type'}; the AI reads images and PDFs`, {
      status: 415,
    })
  }
  const jpeg = await toJpeg(bytes, options.imageLongEdge)
  if (jpeg.data.byteLength > MAX_MODEL_FILE_BYTES) {
    throw new AiError('file_too_large', `${fileLabel(file)} is still over 8 MB after conversion to JPEG`, { status: 413 })
  }
  return {
    part: { type: 'file', data: new Uint8Array(jpeg.data), mediaType: 'image/jpeg' },
    bytes: jpeg.data.byteLength,
    width: jpeg.width,
    height: jpeg.height,
  }
}
