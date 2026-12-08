/**
 * Seller's Questionnaire — single source of truth for the online form.
 *
 * Mirrors "Seller Questionnaire - PorterGoldberg.pdf" (3 pages, 92 AcroForm fields).
 * Shared by the client form, the server action, the HubSpot note and the
 * notification email. The Sanity schema (studio/schemas/sellerQuestionnaire.js)
 * uses the same section ids and field names.
 *
 * Deliberate differences from the PDF:
 * - `email` added (required to find/create the HubSpot contact).
 * - `isAssociation` added to drive the conditional Association section.
 * - `alarm_code` is NOT collected online (shown as a note: we get it by phone).
 * - The four "have these ready as PDFs" checkboxes become optional file uploads.
 */

export type YesNo = 'Yes' | 'No'

type BaseField = {
  name: string
  label: string
  hint?: string
  placeholder?: string
  required?: boolean
  /** Masked (last 4 digits) in HubSpot notes and emails; never saved to localStorage. */
  sensitive?: boolean
  /** Only shown (and only submitted) when another answer equals a value. */
  showIf?: { field: string; equals: string }
  /** Full-width on desktop grids. */
  wide?: boolean
}

export type TextField = BaseField & { kind: 'text' | 'tel' | 'email' | 'date' | 'age' }
export type TextareaField = BaseField & { kind: 'textarea' }
export type YesNoField = BaseField & { kind: 'yesno' }
export type ChoiceField = BaseField & { kind: 'choice'; options: readonly string[] }
export type QuestionField = TextField | TextareaField | YesNoField | ChoiceField

export type HeadingItem = { kind: 'heading'; label: string }
export type NoteItem = { kind: 'note'; label: string; body: string }
export type SectionItem = QuestionField | HeadingItem | NoteItem

export type SectionId =
  | 'contact'
  | 'propertyTaxes'
  | 'appliances'
  | 'features'
  | 'exterior'
  | 'parking'
  | 'association'
  | 'aboutHome'

export type QuestionSection = {
  id: SectionId
  /** Section number as printed on the PDF (header has none). */
  number: number | null
  title: string
  subtitle?: string
  items: readonly SectionItem[]
}

export const YES_NO: readonly YesNo[] = ['Yes', 'No']

const age = <N extends string>(name: N, label: string) =>
  ({ kind: 'age', name, label, placeholder: 'e.g. 5 yrs' }) as const

export const SECTIONS = [
  {
    id: 'contact',
    number: null,
    title: 'Your Home',
    subtitle: 'Start with the basics: who you are and which home we’re talking about.',
    items: [
      { kind: 'text', name: 'propertyAddress', label: 'Property address', required: true, wide: true },
      { kind: 'text', name: 'unit', label: 'Unit' },
      { kind: 'date', name: 'date', label: 'Date' },
      { kind: 'text', name: 'sellerNames', label: 'Seller name(s)', required: true, wide: true },
      { kind: 'email', name: 'email', label: 'Email', required: true },
      { kind: 'tel', name: 'phone', label: 'Best phone', required: true },
      {
        kind: 'yesno',
        name: 'isAssociation',
        label: 'Is the home part of a condo association or HOA?',
        hint: 'If yes, we will ask a few association questions in section 6.',
        wide: true,
      },
    ],
  },
  {
    id: 'propertyTaxes',
    number: 1,
    title: 'Property, Taxes & Utilities',
    items: [
      { kind: 'text', name: 'propertyTaxes', label: 'Property taxes ($)' },
      { kind: 'text', name: 'taxYear', label: 'Tax year' },
      { kind: 'text', name: 'pin', label: 'PIN (on your tax bill)' },
      { kind: 'yesno', name: 'homeownersExemption', label: 'Homeowner’s exemption?' },
      {
        kind: 'text',
        name: 'peoplesGasAccount',
        label: 'Peoples Gas account # (for heat disclosure)',
        hint: 'Optional — you can also give this to us by phone.',
        sensitive: true,
      },
      {
        kind: 'text',
        name: 'comedAccount',
        label: 'ComEd account # (for electric disclosure)',
        hint: 'Optional — you can also give this to us by phone.',
        sensitive: true,
      },
    ],
  },
  {
    id: 'appliances',
    number: 2,
    title: 'Appliances & Systems',
    subtitle: 'Approximate age of each, where applicable.',
    items: [
      { kind: 'heading', label: 'Kitchen & Laundry' },
      age('ageRefrigerator', 'Refrigerator'),
      age('ageOven', 'Oven'),
      age('ageCooktop', 'Cooktop'),
      age('ageHood', 'Hood'),
      age('ageMicrowave', 'Microwave'),
      age('ageDishwasher', 'Dishwasher'),
      age('ageBeverageCenter', 'Beverage center'),
      age('ageIceMachine', 'Ice machine'),
      age('ageWasher', 'Washer'),
      age('ageDryer', 'Dryer'),
      age('ageSteamShower', 'Steam shower'),
      { kind: 'heading', label: 'Systems & Structure' },
      age('ageFurnace', 'Furnace'),
      age('ageAirConditioning', 'Air conditioning'),
      age('ageHotWaterTank', 'Hot water tank'),
      age('ageElectrical', 'Electrical'),
      age('agePlumbing', 'Plumbing'),
      age('ageEjectorPit', 'Ejector pit'),
      age('ageSumpPump', 'Sump pump'),
      age('ageRoof', 'Roof'),
      age('ageWindows', 'Windows'),
      age('ageGarage', 'Garage'),
      { kind: 'heading', label: 'Details' },
      { kind: 'text', name: 'hotWaterTankSize', label: 'Hot water tank size' },
      { kind: 'text', name: 'ampService', label: 'Amp service size' },
      { kind: 'text', name: 'furnaceLastService', label: 'Date of last furnace service' },
      { kind: 'yesno', name: 'furnaceServiced', label: 'Furnace serviced & filters changed?' },
      { kind: 'yesno', name: 'sumpBatteryBackup', label: 'Sump pump has battery backup?' },
    ],
  },
  {
    id: 'features',
    number: 3,
    title: 'Features & Amenities',
    items: [
      { kind: 'yesno', name: 'zonedHvac', label: 'Zoned heating/air' },
      { kind: 'yesno', name: 'wiredSound', label: 'Wired for sound' },
      { kind: 'yesno', name: 'wiredSecurity', label: 'Wired for security' },
      { kind: 'yesno', name: 'irrigation', label: 'Irrigation system' },
      { kind: 'yesno', name: 'garbageDisposal', label: 'Garbage disposal' },
      { kind: 'yesno', name: 'centralVacuum', label: 'Central vacuum' },
      { kind: 'yesno', name: 'safeInHome', label: 'Safe in home' },
      { kind: 'yesno', name: 'snowMelt', label: 'Snow melt system' },
      {
        kind: 'text',
        name: 'snowMeltLocation',
        label: 'Snow melt location',
        showIf: { field: 'snowMelt', equals: 'Yes' },
        wide: true,
      },
      { kind: 'text', name: 'fireplaceType', label: 'Fireplace type (if any)' },
      { kind: 'text', name: 'ceilingHeights', label: 'Ceiling heights' },
      { kind: 'text', name: 'homeRunLocation', label: 'Home run location' },
      {
        kind: 'textarea',
        name: 'securitySystemDetails',
        label: 'Security system (number of cameras, motion sensors, provider)',
        wide: true,
      },
      {
        kind: 'textarea',
        name: 'avEquipmentStaying',
        label: 'Audio/visual equipment and systems staying with the home',
        wide: true,
      },
    ],
  },
  {
    id: 'exterior',
    number: 4,
    title: 'Exterior & Building',
    items: [
      { kind: 'text', name: 'exteriorMaterials', label: 'Exterior materials' },
      { kind: 'text', name: 'lastTuckpointed', label: 'Last tuckpointed' },
      { kind: 'text', name: 'blockLastSealed', label: 'If block building: last sealed' },
      { kind: 'text', name: 'nextSealing', label: 'Next sealing anticipated' },
      {
        kind: 'textarea',
        name: 'landscapingDetails',
        label: 'Landscaping service, if professionally maintained (company, services, how often)',
        wide: true,
      },
    ],
  },
  {
    id: 'parking',
    number: 5,
    title: 'Parking, Storage & Access',
    items: [
      { kind: 'choice', name: 'parking', label: 'Parking', options: ['None', 'Garage', 'Exterior'] },
      { kind: 'text', name: 'parkingSpaceLocation', label: 'Space # & location' },
      { kind: 'choice', name: 'parkingType', label: 'Parking type', options: ['Assigned', 'Deeded'] },
      {
        kind: 'text',
        name: 'deededParkingDetails',
        label: 'If deeded: PIN, taxes & assessments',
        showIf: { field: 'parkingType', equals: 'Deeded' },
      },
      { kind: 'text', name: 'parkingRentalOptions', label: 'Parking rental options' },
      { kind: 'text', name: 'storageUnit', label: 'Storage unit #' },
      {
        kind: 'note',
        label: 'Alarm code',
        body: 'Please don’t enter your alarm code online. We’ll get it from you by phone closer to showings.',
      },
    ],
  },
  {
    id: 'association',
    number: 6,
    title: 'Association',
    subtitle: 'Condo / HOA only.',
    items: [
      {
        kind: 'textarea',
        name: 'associationContact',
        label: 'Management company or association president (name, phone, email)',
        wide: true,
      },
      { kind: 'text', name: 'monthlyAssessment', label: 'Monthly assessment ($)' },
      { kind: 'text', name: 'assessmentIncludes', label: 'Assessment includes' },
      { kind: 'yesno', name: 'assessSnowRemoval', label: 'Snow removal included in assessment?' },
      { kind: 'yesno', name: 'assessLandscaping', label: 'Landscaping included in assessment?' },
      { kind: 'yesno', name: 'assocAllowsSign', label: 'Association allows sign installation?' },
      {
        kind: 'yesno',
        name: 'wantSign',
        label: 'If yes, would you like a sign?',
        showIf: { field: 'assocAllowsSign', equals: 'Yes' },
      },
      { kind: 'yesno', name: 'petsAllowed', label: 'Pets allowed?' },
      {
        kind: 'text',
        name: 'petLimits',
        label: 'Pet max weight / limits',
        showIf: { field: 'petsAllowed', equals: 'Yes' },
      },
      { kind: 'yesno', name: 'windowsCleaned', label: 'Windows professionally cleaned?' },
      {
        kind: 'text',
        name: 'windowCleaningFreq',
        label: 'Window cleaning: how often',
        showIf: { field: 'windowsCleaned', equals: 'Yes' },
      },
      { kind: 'yesno', name: 'specialAssessment', label: 'Special assessment?' },
      {
        kind: 'textarea',
        name: 'specialAssessmentDetails',
        label: 'Special assessment: reason, amount, remaining balance',
        showIf: { field: 'specialAssessment', equals: 'Yes' },
        wide: true,
      },
      { kind: 'text', name: 'totalUnits', label: 'Total units' },
      { kind: 'text', name: 'unitsResidential', label: 'Residential' },
      { kind: 'text', name: 'unitsCommercial', label: 'Commercial' },
      { kind: 'text', name: 'pctOwnership', label: 'Percentage of ownership' },
      { kind: 'text', name: 'totalRentals', label: 'Total rentals' },
      { kind: 'text', name: 'reserves', label: 'Reserves at listing ($)' },
      { kind: 'textarea', name: 'rentalRestrictions', label: 'Rental restrictions', wide: true },
    ],
  },
  {
    id: 'aboutHome',
    number: 7,
    title: 'About Your Home',
    items: [
      {
        kind: 'textarea',
        name: 'improvements',
        label: 'Recent repairs or notable improvements (what, when, approximate cost)',
        wide: true,
      },
      {
        kind: 'yesno',
        name: 'insuranceClaims',
        label: 'Any insurance claims on the property in the past five years?',
        wide: true,
      },
      {
        kind: 'textarea',
        name: 'insuranceClaimsDetails',
        label: 'If yes, please explain',
        showIf: { field: 'insuranceClaims', equals: 'Yes' },
        wide: true,
      },
      { kind: 'textarea', name: 'favoriteThings', label: 'What are your favorite things about your home?', wide: true },
      { kind: 'textarea', name: 'additionalNotes', label: 'Additional notes', wide: true },
    ],
  },
] as const satisfies readonly QuestionSection[]

type AllItems = (typeof SECTIONS)[number]['items'][number]
export type FieldName = Extract<AllItems, { name: string }>['name']
export type Answers = Partial<Record<FieldName, string>>

// =============================================================================
// Condo documents ("Please have these ready as PDFs")
// =============================================================================

export const CONDO_DOCUMENTS = [
  { key: 'declarations', label: 'Condo declarations' },
  { key: 'bylaws', label: 'By-laws' },
  { key: 'minutes', label: 'Last 12 months of meeting minutes (if kept)' },
  { key: 'budget', label: 'Current budget' },
] as const

export type CondoDocumentKey = (typeof CONDO_DOCUMENTS)[number]['key']

/**
 * Vercel caps function request bodies at 4.5 MB, so uploads travel in the
 * server action body with headroom. Larger files: email them to your agent.
 */
export const MAX_UPLOAD_BYTES_TOTAL = 4 * 1024 * 1024
export const UPLOAD_ACCEPT = 'application/pdf'

export const FORM_FIELD_PREFIX_DOC = 'doc_'

// =============================================================================
// Agents & links
// =============================================================================

export const QUESTIONNAIRE_AGENTS = {
  samantha: { name: 'Samantha Porter', email: 'samantha@portergoldberg.com', phone: '773-988-7898' },
  lauren: { name: 'Lauren Goldberg', email: 'lauren@portergoldberg.com', phone: '773-576-0053' },
} as const

export type AgentKey = keyof typeof QUESTIONNAIRE_AGENTS

export function isAgentKey(value: string | null | undefined): value is AgentKey {
  return value === 'samantha' || value === 'lauren'
}

export const QUESTIONNAIRE_PATH = '/seller-questionnaire'
export const QUESTIONNAIRE_SHORT_PATH = '/sq'

// =============================================================================
// Field helpers
// =============================================================================

export const MAX_TEXT_LENGTH = 300
export const MAX_TEXTAREA_LENGTH = 4000

export function isQuestionField(item: SectionItem): item is QuestionField {
  return item.kind !== 'heading' && item.kind !== 'note'
}

export function sectionFields(section: QuestionSection): QuestionField[] {
  return section.items.filter(isQuestionField)
}

export const ALL_FIELDS: readonly QuestionField[] = SECTIONS.flatMap((s) => sectionFields(s))

const FIELD_BY_NAME = new Map<string, QuestionField>(ALL_FIELDS.map((f) => [f.name, f]))

export function getField(name: string): QuestionField {
  const field = FIELD_BY_NAME.get(name)
  if (!field) {
    throw new Error(`Unknown seller questionnaire field: ${name}`)
  }
  return field
}

export function isFieldName(name: string): name is FieldName {
  return FIELD_BY_NAME.has(name)
}

export const SENSITIVE_FIELDS: readonly FieldName[] = ALL_FIELDS.filter((f) => f.sensitive).map(
  (f) => f.name as FieldName,
)

export function isSectionVisible(section: QuestionSection, answers: Answers): boolean {
  return section.id !== 'association' || answers.isAssociation === 'Yes'
}

export function isFieldVisible(field: QuestionField, answers: Answers): boolean {
  if (!field.showIf) return true
  const controlling = answers[field.showIf.field as FieldName]
  return controlling === field.showIf.equals
}

/** Removes answers the seller can't see (hidden section or unmet showIf). */
export function visibleAnswers(answers: Answers): Answers {
  const result: Answers = {}
  for (const section of SECTIONS) {
    if (!isSectionVisible(section, answers)) continue
    for (const field of sectionFields(section)) {
      const name = field.name as FieldName
      const value = answers[name]
      if (value && value.trim() && isFieldVisible(field, answers)) {
        result[name] = value.trim()
      }
    }
  }
  return result
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Returns an error message for one field, or null if valid. */
export function validateField(field: QuestionField, value: string | undefined): string | null {
  const v = (value ?? '').trim()
  if (!v) {
    return field.required ? `${field.label} is required.` : null
  }
  const max = field.kind === 'textarea' ? MAX_TEXTAREA_LENGTH : MAX_TEXT_LENGTH
  if (v.length > max) {
    return `${field.label} must be ${max} characters or fewer.`
  }
  switch (field.kind) {
    case 'email':
      return EMAIL_RE.test(v) ? null : 'Please enter a valid email address.'
    case 'tel':
      return v.replace(/\D/g, '').length >= 10 ? null : 'Please enter a phone number with area code.'
    case 'date':
      return /^\d{4}-\d{2}-\d{2}$/.test(v) ? null : 'Please enter a valid date.'
    case 'yesno':
      return v === 'Yes' || v === 'No' ? null : `${field.label}: please choose Yes or No.`
    case 'choice':
      return field.options.includes(v) ? null : `${field.label}: please choose one of the options.`
    default:
      return null
  }
}

export type FieldErrors = Partial<Record<FieldName, string>>

export function validateSection(section: QuestionSection, answers: Answers): FieldErrors {
  const errors: FieldErrors = {}
  if (!isSectionVisible(section, answers)) return errors
  for (const field of sectionFields(section)) {
    if (!isFieldVisible(field, answers)) continue
    const name = field.name as FieldName
    const error = validateField(field, answers[name])
    if (error) errors[name] = error
  }
  return errors
}

export function validateAnswers(answers: Answers): FieldErrors {
  return SECTIONS.reduce<FieldErrors>((acc, s) => ({ ...acc, ...validateSection(s, answers) }), {})
}

/** Parses untrusted JSON into Answers, rejecting unknown keys and non-string values. */
export function parseAnswers(raw: unknown): Answers {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('Questionnaire answers must be an object.')
  }
  const answers: Answers = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!isFieldName(key)) {
      throw new Error(`Unknown questionnaire field: ${key}`)
    }
    if (typeof value !== 'string') {
      throw new Error(`Questionnaire field ${key} must be a string.`)
    }
    answers[key] = value
  }
  return answers
}

/** "1234567890" → "•••• 7890". Never returns more than the last 4 characters. */
export function maskValue(value: string): string {
  const compact = value.replace(/\s/g, '')
  if (compact.length <= 4) return '••••'
  return `•••• ${compact.slice(-4)}`
}

// =============================================================================
// Summary (HubSpot note + notification email)
// =============================================================================

export type SummaryRow = { label: string; value: string }
export type SummarySection = { title: string; rows: SummaryRow[] }

/** Readable summary of visible, non-empty answers. Sensitive fields are masked. */
export function buildSummary(answers: Answers): SummarySection[] {
  const visible = visibleAnswers(answers)
  const sections: SummarySection[] = []
  for (const section of SECTIONS) {
    if (!isSectionVisible(section, visible)) continue
    const rows: SummaryRow[] = []
    for (const field of sectionFields(section)) {
      const value = visible[field.name as FieldName]
      if (!value) continue
      rows.push({ label: field.label, value: field.sensitive ? maskValue(value) : value })
    }
    if (rows.length > 0) {
      const title = section.number ? `${section.number}. ${section.title}` : section.title
      sections.push({ title, rows })
    }
  }
  return sections
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function summaryToHtml(summary: SummarySection[]): string {
  return summary
    .map(
      (section) =>
        `<h3>${escapeHtml(section.title)}</h3><p>${section.rows
          .map((row) => `<strong>${escapeHtml(row.label)}:</strong> ${escapeHtml(row.value).replace(/\n/g, '<br>')}`)
          .join('<br>')}</p>`,
    )
    .join('')
}

export { escapeHtml }
