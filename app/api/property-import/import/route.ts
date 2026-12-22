import { NextResponse } from 'next/server'
import { z } from 'zod'
import { clientToolsUnauthorizedResponse } from '@/lib/auth/require-session'
import { deleteUploadedPdfs, readUploadedPdf } from '@/lib/brochure/blob'
import { ImportProblemsError, runBrochureImport } from '@/lib/brochure/import'
import { importRequestSchema, type ImportEvent } from '@/lib/brochure/import-events'
import { siteDataset } from '@/lib/brochure/sanity'

/**
 * Property import tool (/client/property-import): runs the brochure import (lib/brochure/import.ts, the
 * same code as the CLI) on PDFs already uploaded to the private Blob store, and streams progress as
 * newline-delimited JSON. Writes drafts to the site's own dataset; nothing is published. Problems come back
 * as a list and nothing is saved. Requires the internal-tools session.
 */
export const maxDuration = 300

export async function POST(request: Request) {
  const unauthorized = await clientToolsUnauthorizedResponse()
  if (unauthorized) return unauthorized

  const parsed = importRequestSchema.safeParse(await request.json())
  if (!parsed.success) return NextResponse.json({ error: z.prettifyError(parsed.error) }, { status: 400 })
  const input = parsed.data
  const dataset = siteDataset()

  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ImportEvent) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
      try {
        send({ type: 'progress', message: 'Fetching the uploaded PDFs' })
        const brochure = { fileName: input.brochure.fileName, bytes: await readUploadedPdf(input.brochure.pathname) }
        const renderings = input.renderings
          ? { fileName: input.renderings.fileName, bytes: await readUploadedPdf(input.renderings.pathname) }
          : null
        const report = await runBrochureImport({
          dataset,
          settings: input.settings,
          mode: input.mode,
          brochure,
          renderings,
          dryRun: false,
          fresh: input.fresh,
          onProgress: (message) => send({ type: 'progress', message }),
        })
        await deleteUploadedPdfs([input.brochure.pathname, ...(input.renderings ? [input.renderings.pathname] : [])])
        send({ type: 'done', report })
      } catch (error) {
        if (error instanceof ImportProblemsError) {
          send({ type: 'failed', message: 'The import found problems, so nothing was saved.', problems: error.problems })
        } else {
          console.error('[property-import]', error)
          send({ type: 'failed', message: error instanceof Error ? error.message : 'The import failed.', problems: [] })
        }
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}
