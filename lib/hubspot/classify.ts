/**
 * Deterministic asset classification.
 *
 * Files set in a HubSpot File property are authoritative (`classifyFromProperty`): floor_plan → floorplan,
 * brochure → brochure, always `upload`. The format is still checked and a wrong format throws.
 *
 * Note attachments (secondary input) are classified from file name, extension, HubSpot file type and note text.
 * No AI here: anything ambiguous or signal-free comes back `unclassified` with the reason, and must
 * not be uploaded anywhere public (record attachments include legal documents).
 *
 * Order of evidence:
 * 1. File name keywords (floorplan, spec sheet, brochure). Several classes → unclassified (ambiguous).
 * 2. Note text keywords, only from notes that carry exactly one attachment (a note with several
 *    files cannot say which file it describes). Ambiguous note text falls through to step 3.
 * 3. File type: an image with no other signal is a photo.
 * 4. Otherwise unclassified.
 * Every class also requires a compatible format (e.g. a photo must be an image). Floor plans are
 * expected as PNG/JPG (one per unit) or PDF.
 *
 * `websiteUse` says what later phases may do with the file: floorplan, photo and brochure are uploaded
 * to the website; spec sheets are AI inputs only; unclassified files are never used.
 */

export type AssetClass = 'floorplan' | 'spec_sheet' | 'photo' | 'brochure'

export type WebsiteUse = 'upload' | 'ai_input_only' | 'never'

export const WEBSITE_USE_BY_CLASS = {
  floorplan: 'upload',
  photo: 'upload',
  brochure: 'upload',
  spec_sheet: 'ai_input_only',
  unclassified: 'never',
} as const satisfies Record<AssetClass | 'unclassified', WebsiteUse>

export type Classification =
  | {
      assetClass: AssetClass
      websiteUse: (typeof WEBSITE_USE_BY_CLASS)[AssetClass]
      signal: 'property' | 'file_name' | 'note_text' | 'file_type'
      reason: string
    }
  | { assetClass: 'unclassified'; websiteUse: 'never'; reason: string }

/** HubSpot File properties and the asset class their files always get. */
export const FILE_PROPERTY_ASSET_CLASS = {
  floor_plan: 'floorplan',
  brochure: 'brochure',
} as const satisfies Record<string, AssetClass>

export type FileProperty = keyof typeof FILE_PROPERTY_ASSET_CLASS

export type ClassifyInput = {
  fileName: string
  extension: string | null
  /** HubSpot Files v3 `type`, e.g. IMAGE, DOCUMENT. */
  hubspotType: string
  /** Text of each source note that has exactly one attachment. */
  singleAttachmentNoteTexts: string[]
}

const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'gif', 'tif', 'tiff', 'avif'] as const
const PDF_EXTENSIONS = ['pdf'] as const
const OFFICE_EXTENSIONS = ['doc', 'docx', 'xls', 'xlsx'] as const

const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  gif: 'image/gif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  avif: 'image/avif',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

/** MIME type implied by the extension, or null when the extension is unknown (reported, not guessed). */
export function mimeTypeForExtension(extension: string | null): string | null {
  if (!extension) return null
  return MIME_BY_EXTENSION[extension.toLowerCase()] ?? null
}

type KeywordRule = { assetClass: AssetClass; patterns: RegExp[] }

/** File-name rules. Photos are never inferred from a file name alone ("IMG_1234" says nothing). */
const NAME_RULES: KeywordRule[] = [
  { assetClass: 'floorplan', patterns: [/\bfloor ?plans?\b/, /\bplans?\b/, /\blayouts?\b/, /\bfp\b/] },
  {
    assetClass: 'spec_sheet',
    patterns: [
      /\bspecs?\b/,
      /\bspecifications?\b/,
      /\bspec ?sheets?\b/,
      /\bfinish(es)? (schedule|list|package|sheet|selections?)s?\b/,
      /\bfeature sheets?\b/,
    ],
  },
  { assetClass: 'brochure', patterns: [/\bbrochures?\b/, /\bflip ?books?\b/, /\blook ?books?\b/, /\bone ?pagers?\b/] },
]

const NOTE_RULES: KeywordRule[] = [
  ...NAME_RULES,
  { assetClass: 'photo', patterns: [/\bphotos?\b/, /\bphotographs?\b/, /\bpictures?\b/, /\bpics\b/] },
]

/** Used only to explain an `unclassified` result. */
const LEGAL_HINT = /\b(addendum|addenda|disclosures?|contracts?|agreements?|exemption|amendment|lease|deed|title)\b/

function normalise(text: string): string {
  return text
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .toLowerCase()
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function matchingClasses(text: string, rules: KeywordRule[]): AssetClass[] {
  const normalised = normalise(text)
  return rules.filter((rule) => rule.patterns.some((pattern) => pattern.test(normalised))).map((rule) => rule.assetClass)
}

function isImage(input: ClassifyInput): boolean {
  const ext = input.extension?.toLowerCase() ?? null
  if (ext) return (IMAGE_EXTENSIONS as readonly string[]).includes(ext)
  return input.hubspotType === 'IMAGE'
}

function formatAllowed(assetClass: AssetClass, input: ClassifyInput): boolean {
  const ext = input.extension?.toLowerCase() ?? ''
  const pdf = (PDF_EXTENSIONS as readonly string[]).includes(ext)
  const office = (OFFICE_EXTENSIONS as readonly string[]).includes(ext)
  switch (assetClass) {
    case 'photo':
      return isImage(input)
    case 'floorplan':
    case 'brochure':
      return pdf || isImage(input)
    case 'spec_sheet':
      return pdf || office || isImage(input)
  }
}

function formatLabel(input: ClassifyInput): string {
  return input.extension ? `.${input.extension}` : `HubSpot type ${input.hubspotType}`
}

function classified(
  assetClass: AssetClass,
  signal: 'property' | 'file_name' | 'note_text' | 'file_type',
  reason: string
): Classification {
  return { assetClass, websiteUse: WEBSITE_USE_BY_CLASS[assetClass], signal, reason }
}

function unclassified(reason: string): Classification {
  return { assetClass: 'unclassified', websiteUse: WEBSITE_USE_BY_CLASS.unclassified, reason }
}

export function classifyAttachment(input: ClassifyInput): Classification {
  // 1. File name
  const nameClasses = matchingClasses(input.fileName, NAME_RULES)
  if (nameClasses.length > 1) return unclassified(`file name matches several classes: ${nameClasses.join(', ')}`)
  if (nameClasses.length === 1) {
    const assetClass = nameClasses[0]
    if (!formatAllowed(assetClass, input)) {
      return unclassified(`file name says ${assetClass} but ${formatLabel(input)} is not a supported ${assetClass} format`)
    }
    return classified(assetClass, 'file_name', `file name mentions ${assetClass}`)
  }

  // 2. Note text (single-attachment notes only)
  const noteClasses = [...new Set(input.singleAttachmentNoteTexts.flatMap((text) => matchingClasses(text, NOTE_RULES)))]
  let noteDetail = ''
  if (noteClasses.length === 1) {
    const assetClass = noteClasses[0]
    if (formatAllowed(assetClass, input)) return classified(assetClass, 'note_text', `its note mentions ${assetClass}`)
    noteDetail = `; note says ${assetClass} but ${formatLabel(input)} is not a supported ${assetClass} format`
  } else if (noteClasses.length > 1) {
    noteDetail = `; note text is ambiguous (${noteClasses.join(', ')})`
  }

  // 3. File type
  if (isImage(input)) {
    return classified('photo', 'file_type', `image with no floorplan/spec/brochure signal${noteDetail}`)
  }

  // 4. Unclassified
  const legal = normalise(input.fileName).match(LEGAL_HINT)
  if (legal) {
    return unclassified(`looks like a legal or transaction document ("${legal[1]}"); not a website asset${noteDetail}`)
  }
  return unclassified(`no signal in file name, note text or file type${noteDetail}`)
}

/**
 * Classification for a file set in a HubSpot File property. The property is the agent's explicit
 * choice, so the class is forced; a file in an unsupported format throws so the agent can fix it.
 */
export function classifyFromProperty(
  property: FileProperty,
  file: Pick<ClassifyInput, 'fileName' | 'extension' | 'hubspotType'>
): Classification {
  const assetClass = FILE_PROPERTY_ASSET_CLASS[property]
  const input: ClassifyInput = { ...file, singleAttachmentNoteTexts: [] }
  if (!formatAllowed(assetClass, input)) {
    throw new Error(
      `The ${property} property holds "${file.fileName}" (${formatLabel(input)}), which is not a supported ` +
        `${assetClass} format. Upload a PNG, JPG or PDF instead.`
    )
  }
  return classified(assetClass, 'property', `set in the ${property} property`)
}
