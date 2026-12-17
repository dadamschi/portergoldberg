import { NextResponse } from 'next/server'
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client'
import { clientToolsUnauthorizedResponse } from '@/lib/auth/require-session'
import { MAX_PDF_BYTES, assertUploadPathname, blobToken } from '@/lib/brochure/blob'

/**
 * Property import tool (/client/property-import): issues short-lived client-upload tokens so the browser
 * can put brochure PDFs straight into the private Blob store. PDF only, 50 MB at most, under
 * property-import/. Requires the internal-tools session. No upload-completed callback: the form starts
 * the import itself once the upload returns.
 */
export async function POST(request: Request) {
  const unauthorized = await clientToolsUnauthorizedResponse()
  if (unauthorized) return unauthorized

  const body = (await request.json()) as HandleUploadBody
  if (body.type !== 'blob.generate-client-token') {
    return NextResponse.json({ error: 'Only upload tokens are issued here' }, { status: 400 })
  }

  try {
    const result = await handleUpload({
      token: blobToken(),
      request,
      body,
      onBeforeGenerateToken: async (pathname) => {
        assertUploadPathname(pathname)
        return {
          allowedContentTypes: ['application/pdf'],
          maximumSizeInBytes: MAX_PDF_BYTES,
          addRandomSuffix: true,
          // Deleted after a successful import; anything left behind (a failed import) expires.
          ttlDays: 1,
        }
      },
    })
    return NextResponse.json(result)
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Upload failed' }, { status: 400 })
  }
}
