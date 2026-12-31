/**
 * The contract between the import form and /api/property-import/import (shared by browser and server).
 * The route streams newline-delimited JSON events so the form can show progress during the AI step.
 */
import { z } from 'zod'
import type { ImportReport } from './import'
import { importSettingsSchema } from './settings'

const uploadedPdfSchema = z.object({ pathname: z.string().min(1), fileName: z.string().min(1) }).strict()

export const importRequestSchema = z
  .object({
    mode: z.enum(['new', 'update']),
    settings: importSettingsSchema,
    brochure: uploadedPdfSchema,
    renderings: uploadedPdfSchema.nullable(),
    fresh: z.boolean(),
    /** The agent confirmed that the brochure's address changed (see `AddressChangedError`). */
    allowAddressChange: z.boolean(),
  })
  .strict()

export type ImportRequest = z.infer<typeof importRequestSchema>

export type ImportEvent =
  | { type: 'progress'; message: string }
  | { type: 'done'; report: ImportReport }
  | {
      type: 'failed'
      message: string
      problems: string[]
      /**
       * `address-changed`: the form then offers the "address changed" tick box.
       * `upload-missing`: the uploaded PDF is gone, so the form uploads it again next time.
       */
      code?: 'address-changed' | 'upload-missing'
    }
