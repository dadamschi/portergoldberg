'use server'

import { randomUUID } from 'crypto'
import { writeClient } from '@/lib/client'
import { addContact, buildHubspotContactLink, createContactNote } from '@/lib/hubspot'
import { sendEmail, type EmailAttachment } from '@/lib/email'
import { EMAIL_INFO, EMAIL_NOTIFICATION_RECIPIENTS, SANITY_STUDIO_URL, SITE_URL } from '@/lib/constants'
import {
  CONDO_DOCUMENTS,
  FORM_FIELD_PREFIX_DOC,
  MAX_UPLOAD_BYTES_TOTAL,
  QUESTIONNAIRE_AGENTS,
  SECTIONS,
  buildSummary,
  escapeHtml,
  isAgentKey,
  isSectionVisible,
  parseAnswers,
  sectionFields,
  summaryToHtml,
  validateAnswers,
  visibleAnswers,
  type AgentKey,
  type Answers,
  type CondoDocumentKey,
  type FieldErrors,
  type FieldName,
} from '@/lib/seller-questionnaire'

export type SubmitQuestionnaireResult =
  | { ok: true; reference: string }
  | { ok: false; message: string; fieldErrors?: FieldErrors }

const REQUIRED_ENV = [
  'NEXT_PUBLIC_SANITY_PROJECT_ID',
  'SANITY_API_WRITE_TOKEN',
  'HUBSPOT_API_KEY',
  'RESEND_API_KEY',
] as const

function assertConfigured(): void {
  const missing = REQUIRED_ENV.filter((key) => !process.env[key])
  if (missing.length > 0) {
    throw new Error(
      `Seller questionnaire is not configured: missing environment variable(s) ${missing.join(', ')}. ` +
        'Submissions cannot be saved until these are set.',
    )
  }
}

type UploadedDocument = {
  kind: CondoDocumentKey
  label: string
  file: File
}

function readUploads(formData: FormData): UploadedDocument[] {
  const uploads: UploadedDocument[] = []
  for (const doc of CONDO_DOCUMENTS) {
    const entry = formData.get(`${FORM_FIELD_PREFIX_DOC}${doc.key}`)
    if (entry === null) continue
    if (typeof entry === 'string') {
      throw new Error(`Upload ${doc.key} must be a file.`)
    }
    if (entry.size === 0) continue
    uploads.push({ kind: doc.key, label: doc.label, file: entry })
  }
  return uploads
}

function validateUploads(uploads: UploadedDocument[]): string | null {
  const total = uploads.reduce((sum, u) => sum + u.file.size, 0)
  if (total > MAX_UPLOAD_BYTES_TOTAL) {
    return 'Your PDFs are larger than 4 MB in total. Please remove them and email them to your agent instead.'
  }
  const notPdf = uploads.find((u) => u.file.type !== 'application/pdf' && !u.file.name.toLowerCase().endsWith('.pdf'))
  if (notPdf) {
    return `${notPdf.label} must be a PDF.`
  }
  return null
}

/** Splits "Jane & John Smith" → { firstName: "Jane", lastName: "Smith" }. */
function primarySellerName(sellerNames: string): { firstName: string; lastName: string } {
  const all = sellerNames.trim().split(/\s+/)
  const first = sellerNames.split(/\s*(?:&|\band\b|,|\/|\+)\s*/i)[0].trim().split(/\s+/)
  const firstName = first[0]
  const lastName = first.length > 1 ? first.slice(1).join(' ') : all.length > 1 ? all[all.length - 1] : ''
  return { firstName, lastName }
}

function buildSanitySections(answers: Answers): Record<string, Record<string, string>> {
  const result: Record<string, Record<string, string>> = {}
  for (const section of SECTIONS) {
    if (!isSectionVisible(section, answers)) continue
    const values: Record<string, string> = {}
    for (const field of sectionFields(section)) {
      const value = answers[field.name as FieldName]
      if (value) values[field.name] = value
    }
    if (Object.keys(values).length > 0) {
      result[section.id] = values
    }
  }
  return result
}

function notificationRecipients(agent: AgentKey | null): string[] {
  if (process.env.NODE_ENV !== 'production') {
    return EMAIL_NOTIFICATION_RECIPIENTS
  }
  const agents = agent ? [QUESTIONNAIRE_AGENTS[agent]] : Object.values(QUESTIONNAIRE_AGENTS)
  return [EMAIL_INFO, ...agents.map((a) => a.email)]
}

function studioLink(documentId: string): string {
  return `${SANITY_STUDIO_URL}/intent/edit/id=${documentId};type=sellerQuestionnaire`
}

export async function submitSellerQuestionnaire(formData: FormData): Promise<SubmitQuestionnaireResult> {
  assertConfigured()

  // Honeypot: real people never see or fill this field.
  const honeypot = formData.get('website')
  if (typeof honeypot === 'string' && honeypot.trim() !== '') {
    return { ok: true, reference: 'received' }
  }

  const rawAnswers = formData.get('answers')
  if (typeof rawAnswers !== 'string') {
    throw new Error('Seller questionnaire submission is missing answers.')
  }
  const parsed: unknown = JSON.parse(rawAnswers)
  const answers = visibleAnswers(parseAnswers(parsed))

  const fieldErrors = validateAnswers(answers)
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, message: 'Please fix the highlighted fields.', fieldErrors }
  }

  const agentRaw = formData.get('agent')
  const agent = typeof agentRaw === 'string' && isAgentKey(agentRaw) ? agentRaw : null

  const uploads = answers.isAssociation === 'Yes' ? readUploads(formData) : []
  const uploadError = validateUploads(uploads)
  if (uploadError) {
    return { ok: false, message: uploadError }
  }

  const email = answers.email
  const sellerNames = answers.sellerNames
  const propertyAddress = answers.propertyAddress
  if (!email || !sellerNames || !propertyAddress) {
    throw new Error('Validated questionnaire is missing email, seller names or property address.')
  }
  const addressLine = answers.unit ? `${propertyAddress}, Unit ${answers.unit}` : propertyAddress

  // ---------------------------------------------------------------------------
  // 1. Sanity — source of truth. The dotted _id ("sellerQuestionnaire.<uuid>")
  //    puts the document under a sub-path, which the public `production`
  //    dataset never returns to unauthenticated requests.
  // ---------------------------------------------------------------------------
  const documentId = `sellerQuestionnaire.${randomUUID()}`
  const submittedAt = new Date().toISOString()
  await writeClient.create({
    _id: documentId,
    _type: 'sellerQuestionnaire',
    status: 'new',
    submittedAt,
    agent: agent ?? undefined,
    ...buildSanitySections(answers),
    condoDocuments: uploads.map((u) => ({
      _key: u.kind,
      _type: 'condoDocumentReceipt',
      kind: u.kind,
      filename: u.file.name,
      sizeBytes: u.file.size,
    })),
  })

  const summary = buildSummary(answers)
  const syncErrors: string[] = []

  // ---------------------------------------------------------------------------
  // 2. HubSpot — find or create the contact, then attach a note.
  // ---------------------------------------------------------------------------
  let hubspotContactId: string | null = null
  try {
    const { firstName, lastName } = primarySellerName(sellerNames)
    const { contact } = await addContact({ email, firstName, lastName })
    hubspotContactId = contact.id
    const noteHtml =
      `<p><strong>Seller’s Questionnaire</strong> submitted on portergoldberg.com for ${escapeHtml(addressLine)}.</p>` +
      summaryToHtml(summary) +
      (uploads.length > 0
        ? `<p><strong>PDFs emailed to the team:</strong> ${uploads.map((u) => escapeHtml(u.label)).join(', ')}</p>`
        : '') +
      `<p>Full answers: ${studioLink(documentId)}</p>`
    const note = await createContactNote(contact.id, noteHtml)
    await writeClient.patch(documentId).set({ hubspotContactId: contact.id, hubspotNoteId: note.id }).commit()
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[SellerQuestionnaire] HubSpot sync failed for', documentId, message)
    syncErrors.push(`HubSpot: ${message}`)
  }

  // ---------------------------------------------------------------------------
  // 3. Notify the team (Resend). PDFs travel only as attachments here —
  //    they are never stored in Sanity, where asset URLs are public.
  // ---------------------------------------------------------------------------
  const attachments: EmailAttachment[] = await Promise.all(
    uploads.map(async (u) => ({
      filename: u.file.name,
      content: Buffer.from(await u.file.arrayBuffer()),
      contentType: 'application/pdf',
    })),
  )
  const hubspotLink = hubspotContactId ? await buildHubspotContactLink(hubspotContactId) : null
  const { error: emailError } = await sendEmail({
    to: notificationRecipients(agent),
    replyTo: email,
    subject: `Seller’s Questionnaire: ${addressLine} (${sellerNames})`,
    html: `
      <h2>New Seller’s Questionnaire</h2>
      <p><strong>${escapeHtml(addressLine)}</strong> — ${escapeHtml(sellerNames)}</p>
      <p><a href="${studioLink(documentId)}">Open in Sanity Studio</a>${
        hubspotLink ? ` · <a href="${hubspotLink}">HubSpot contact</a>` : ''
      }</p>
      ${agent ? `<p>Sent via ${escapeHtml(QUESTIONNAIRE_AGENTS[agent].name)}’s link.</p>` : ''}
      ${syncErrors.length > 0 ? `<p style="color:#b00020"><strong>Sync problems:</strong> ${syncErrors.map(escapeHtml).join('<br>')}</p>` : ''}
      ${uploads.length > 0 ? `<p><strong>Attached PDFs:</strong> ${uploads.map((u) => escapeHtml(u.label)).join(', ')}</p>` : ''}
      <hr>
      ${summaryToHtml(summary)}
      <hr>
      <p style="color:#777;font-size:12px">Account numbers are masked. The alarm code is not collected online — get it by phone.
      Submitted from ${SITE_URL}.</p>
    `,
    attachments,
  })
  if (emailError) {
    console.error('[SellerQuestionnaire] Notification email failed for', documentId, emailError.message)
    syncErrors.push(`Email: ${emailError.message}`)
  }

  if (syncErrors.length > 0) {
    await writeClient.patch(documentId).set({ syncErrors }).commit()
  }

  return { ok: true, reference: documentId.slice(-8).toUpperCase() }
}
