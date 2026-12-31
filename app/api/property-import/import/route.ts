import { after, NextResponse } from 'next/server'
import { z } from 'zod'
import { clientToolsUnauthorizedResponse } from '@/lib/auth/require-session'
import { UploadMissingError, deleteUploadedPdfs, readUploadedPdf } from '@/lib/brochure/blob'
import { AddressChangedError, ImportProblemsError, runBrochureImport } from '@/lib/brochure/import'
import { importRequestSchema, type ImportEvent, type ImportRequest } from '@/lib/brochure/import-events'
import { siteDataset } from '@/lib/brochure/sanity'

/**
 * Property import tool (/client/property-import): runs the brochure import (lib/brochure/import.ts, the
 * same code as the CLI) on PDFs already uploaded to the private Blob store, and streams progress as
 * newline-delimited JSON. Writes drafts to the site's own dataset; nothing is published. Problems come back
 * as a list and nothing is saved. Requires the internal-tools session.
 *
 * The import runs to the end even when the browser goes away (a closed tab, a dropped connection): the
 * drafts are then waiting in the tool's list. `after()` keeps the function alive for that.
 */
export const maxDuration = 300

/** The import itself. Never rejects: every outcome is sent as an event. */
async function runImport(input: ImportRequest, send: (event: ImportEvent) => void): Promise<void> {
  try {
    send({ type: 'progress', message: 'Fetching the uploaded PDFs' })
    const brochure = { fileName: input.brochure.fileName, bytes: await readUploadedPdf(input.brochure.pathname) }
    const renderings = input.renderings
      ? { fileName: input.renderings.fileName, bytes: await readUploadedPdf(input.renderings.pathname) }
      : null
    const report = await runBrochureImport({
      dataset: siteDataset(),
      settings: input.settings,
      mode: input.mode,
      brochure,
      renderings,
      dryRun: false,
      fresh: input.fresh,
      allowAddressChange: input.allowAddressChange,
      onProgress: (message) => send({ type: 'progress', message }),
    })
    // The drafts are saved at this point. A failed clean-up must not turn that into "the import failed":
    // the uploads expire on their own after a day.
    try {
      await deleteUploadedPdfs([input.brochure.pathname, ...(input.renderings ? [input.renderings.pathname] : [])])
    } catch (error) {
      console.error('[property-import] could not delete the uploaded PDFs', error)
    }
    send({ type: 'done', report })
  } catch (error) {
    if (error instanceof ImportProblemsError) {
      send({ type: 'failed', message: 'The import found problems, so nothing was saved.', problems: error.problems })
    } else if (error instanceof AddressChangedError) {
      send({ type: 'failed', message: error.message, problems: [], code: 'address-changed' })
    } else if (error instanceof UploadMissingError) {
      send({ type: 'failed', message: error.message, problems: [], code: 'upload-missing' })
    } else {
      console.error('[property-import]', error)
      send({ type: 'failed', message: error instanceof Error ? error.message : 'The import failed.', problems: [] })
    }
  }
}

export async function POST(request: Request) {
  const unauthorized = await clientToolsUnauthorizedResponse()
  if (unauthorized) return unauthorized

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'The request was not valid JSON.' }, { status: 400 })
  }
  const parsed = importRequestSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: z.prettifyError(parsed.error) }, { status: 400 })

  const encoder = new TextEncoder()
  // False once the browser stops listening (a closed tab, a dropped connection). Enqueueing on a cancelled
  // stream throws, which used to abort the import halfway; now the import carries on to the end and only
  // the progress lines are dropped.
  let listening = true
  let finished: Promise<void> = Promise.resolve()
  const stream = new ReadableStream<Uint8Array>({
    cancel() {
      listening = false
    },
    start(controller) {
      const send = (event: ImportEvent) => {
        if (!listening) return
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
        } catch {
          listening = false
        }
      }
      finished = runImport(parsed.data, send).finally(() => {
        if (listening) controller.close()
      })
    },
  })
  // Keeps the function alive until the import has finished, also when nobody is listening any more.
  after(finished)

  return new Response(stream, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}
