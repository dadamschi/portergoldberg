'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { saveListing } from '@/app/client/listings/actions'
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_BYTES,
  STATUS_TYPES,
  STATUS_TYPE_LABELS,
  parseVideoUrl,
  slugify,
  type EditorImage,
  type ListingEditorDoc,
  type ListingFormValues,
} from '@/lib/listing-editor'

// Vercel serverless request bodies are capped at ~4.5MB, so larger photos are
// downscaled in the browser before upload. The server still enforces 20MB.
const DIRECT_UPLOAD_LIMIT_BYTES = 4 * 1024 * 1024
const DOWNSCALE_MAX_EDGE = 2800

type UploadedImage = { assetId: string; url: string }

async function prepareFile(file: File): Promise<File> {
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

  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, DOWNSCALE_MAX_EDGE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not prepare the image for upload')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
  if (!blob) throw new Error(`${file.name}: could not compress the image`)
  if (blob.size > 4.4 * 1024 * 1024) {
    throw new Error(`${file.name} is still too large after compression. Use a smaller file.`)
  }
  return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
}

async function uploadImage(file: File): Promise<UploadedImage> {
  const prepared = await prepareFile(file)
  const body = new FormData()
  body.set('file', prepared)
  const res = await fetch('/api/listings/images', { method: 'POST', body })
  const data: { assetId?: string; url?: string; error?: string } = await res.json()
  if (!res.ok) throw new Error(data.error ?? `Upload failed (${res.status})`)
  if (!data.assetId || !data.url) throw new Error('Upload response was missing the asset')
  return { assetId: data.assetId, url: data.url }
}

function newKey(): string {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 12)
}

function thumb(url: string, width = 240): string {
  return `${url}?w=${width}&auto=format`
}

// -----------------------------------------------------------------------------
// Small building blocks
// -----------------------------------------------------------------------------

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div className="pg-le-field">
      <label htmlFor={id} className="pg-le-label">
        {label}
      </label>
      {children}
      {hint && <p className="pg-le-hint">{hint}</p>}
    </div>
  )
}

function Toggle({
  id,
  label,
  checked,
  onChange,
  hint,
}: {
  id: string
  label: string
  checked: boolean
  onChange: (value: boolean) => void
  hint?: string
}) {
  return (
    <div className="pg-le-field">
      <label htmlFor={id} className="pg-le-toggle">
        <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>{label}</span>
      </label>
      {hint && <p className="pg-le-hint">{hint}</p>}
    </div>
  )
}

type UploadProps = {
  onError: (message: string) => void
}

function ImagePicker({
  id,
  multiple,
  label,
  onUploaded,
  onError,
}: UploadProps & {
  id: string
  multiple: boolean
  label: string
  onUploaded: (images: UploadedImage[]) => void
}) {
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return
    setBusy(true)
    const done: UploadedImage[] = []
    try {
      for (const file of Array.from(files)) {
        done.push(await uploadImage(file))
      }
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Upload failed')
    } finally {
      if (done.length > 0) onUploaded(done)
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div className="pg-le-picker">
      <label htmlFor={id} className={`pg-le-btn${busy ? ' pg-le-btn--disabled' : ''}`}>
        {busy ? 'Uploading...' : label}
      </label>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={ALLOWED_IMAGE_MIME_TYPES.join(',')}
        multiple={multiple}
        disabled={busy}
        className="pg-le-file"
        onChange={(e) => void handleFiles(e.target.files)}
      />
    </div>
  )
}

function MainPhotoField({
  value,
  onChange,
  onError,
}: UploadProps & { value: EditorImage | null; onChange: (value: EditorImage | null) => void }) {
  return (
    <div className="pg-le-image-card">
      {value ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumb(value.url, 480)} alt={value.alt} className="pg-le-image-preview" />
      ) : (
        <div className="pg-le-image-empty">No main photo</div>
      )}
      <div className="pg-le-image-controls">
        {value && (
          <Field id="main-alt" label="Alt text">
            <input
              id="main-alt"
              type="text"
              className="pg-contact-input"
              value={value.alt}
              onChange={(e) => onChange({ ...value, alt: e.target.value })}
            />
          </Field>
        )}
        <div className="pg-le-row">
          <ImagePicker
            id="main-photo-input"
            multiple={false}
            label={value ? 'Replace photo' : 'Upload photo'}
            onError={onError}
            onUploaded={([img]) =>
              // A new asset invalidates the old hotspot/crop
              onChange({ _key: 'main', assetId: img.assetId, url: img.url, alt: value?.alt ?? '' })
            }
          />
          {value && (
            <button type="button" className="pg-le-btn pg-le-btn--danger" onClick={() => onChange(null)}>
              Remove
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function ImageListField({
  idPrefix,
  images,
  onChange,
  onError,
  addLabel,
}: UploadProps & {
  idPrefix: string
  images: EditorImage[]
  onChange: (images: EditorImage[]) => void
  addLabel: string
}) {
  function move(index: number, delta: -1 | 1) {
    const target = index + delta
    if (target < 0 || target >= images.length) return
    const next = [...images]
    ;[next[index], next[target]] = [next[target], next[index]]
    onChange(next)
  }

  return (
    <div>
      {images.length === 0 && <p className="pg-le-muted">No images yet.</p>}
      <ol className="pg-le-image-list">
        {images.map((img, i) => (
          <li key={img._key} className="pg-le-image-card pg-le-image-card--row">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={thumb(img.url)} alt={img.alt} className="pg-le-image-preview pg-le-image-preview--sm" />
            <div className="pg-le-image-controls">
              <label htmlFor={`${idPrefix}-alt-${img._key}`} className="pg-le-label">
                Alt text (required)
              </label>
              <input
                id={`${idPrefix}-alt-${img._key}`}
                type="text"
                className={`pg-contact-input${img.alt.trim() === '' ? ' pg-le-invalid' : ''}`}
                value={img.alt}
                onChange={(e) => onChange(images.map((x) => (x._key === img._key ? { ...x, alt: e.target.value } : x)))}
              />
              <div className="pg-le-row">
                <button
                  type="button"
                  className="pg-le-btn"
                  onClick={() => move(i, -1)}
                  disabled={i === 0}
                  aria-label={`Move image ${i + 1} up`}
                >
                  Up
                </button>
                <button
                  type="button"
                  className="pg-le-btn"
                  onClick={() => move(i, 1)}
                  disabled={i === images.length - 1}
                  aria-label={`Move image ${i + 1} down`}
                >
                  Down
                </button>
                <button
                  type="button"
                  className="pg-le-btn pg-le-btn--danger"
                  onClick={() => onChange(images.filter((x) => x._key !== img._key))}
                  aria-label={`Remove image ${i + 1}`}
                >
                  Remove
                </button>
              </div>
            </div>
          </li>
        ))}
      </ol>
      <ImagePicker
        id={`${idPrefix}-input`}
        multiple
        label={addLabel}
        onError={onError}
        onUploaded={(uploaded) =>
          onChange([
            ...images,
            ...uploaded.map((u) => ({ _key: newKey(), assetId: u.assetId, url: u.url, alt: '' })),
          ])
        }
      />
    </div>
  )
}

function SectionCard({
  title,
  show,
  onShow,
  id,
  children,
}: {
  title: string
  show: boolean
  onShow: (value: boolean) => void
  id: string
  children?: React.ReactNode
}) {
  return (
    <div className={`pg-le-section-card${show ? ' pg-le-section-card--on' : ''}`}>
      <label htmlFor={id} className="pg-le-toggle pg-le-toggle--heading">
        <input id={id} type="checkbox" checked={show} onChange={(e) => onShow(e.target.checked)} />
        <span>
          Show {title} <span className="pg-le-muted">({show ? 'visible' : 'hidden'} on the page)</span>
        </span>
      </label>
      {children && <div className="pg-le-section-body">{children}</div>}
    </div>
  )
}

// -----------------------------------------------------------------------------
// Form
// -----------------------------------------------------------------------------

type Message = { type: 'success' | 'error'; text: string }

export function ListingEditorForm({ docId, initial }: { docId: string; initial: ListingEditorDoc }) {
  const [rev, setRev] = useState(initial._rev)
  const [saved, setSaved] = useState<ListingFormValues>(initial.values)
  const [values, setValues] = useState<ListingFormValues>(initial.values)
  const [message, setMessage] = useState<Message | null>(null)
  const [pending, startTransition] = useTransition()

  const dirty = useMemo(() => JSON.stringify(values) !== JSON.stringify(saved), [values, saved])

  useEffect(() => {
    if (!dirty) return
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  function patch(update: Partial<ListingFormValues>) {
    setValues((v) => ({ ...v, ...update }))
    setMessage(null)
  }

  function patchDetail<K extends keyof ListingFormValues['detailPage']>(
    key: K,
    update: Partial<ListingFormValues['detailPage'][K]>
  ) {
    setValues((v) => ({
      ...v,
      detailPage: { ...v.detailPage, [key]: { ...v.detailPage[key], ...update } },
    }))
    setMessage(null)
  }

  const showError = (text: string) => setMessage({ type: 'error', text })

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setMessage(null)
    startTransition(async () => {
      try {
        const result = await saveListing(docId, rev, values)
        if (!result.ok) {
          setMessage({ type: 'error', text: result.error })
          return
        }
        setRev(result.doc._rev)
        setSaved(result.doc.values)
        setValues(result.doc.values)
        setMessage({
          type: 'success',
          text:
            result.changed.length === 0
              ? 'Nothing to save, no fields changed.'
              : `Saved and revalidated (${result.changed.join(', ')}).`,
        })
      } catch (error) {
        setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Save failed' })
      }
    })
  }

  const isSold = values.statusType === 'sold'
  const viewable = saved.detailPageEnabled && saved.slug !== ''
  const videoEmbed = values.detailPage.video.url ? parseVideoUrl(values.detailPage.video.url) : null
  const videoInvalid = values.detailPage.video.url !== '' && !videoEmbed

  return (
    <form onSubmit={handleSubmit} className="pg-le-form" noValidate>
      {/* ---------------------------------------------------------------- Basics */}
      <fieldset className="pg-le-fieldset">
        <legend>Listing</legend>
        <Field id="address" label="Address">
          <input id="address" type="text" required className="pg-contact-input" value={values.address} onChange={(e) => patch({ address: e.target.value })} />
        </Field>
        <div className="pg-le-grid">
          <Field id="neighborhood" label="Neighborhood">
            <input id="neighborhood" type="text" className="pg-contact-input" value={values.neighborhood} onChange={(e) => patch({ neighborhood: e.target.value })} />
          </Field>
          <Field id="city" label="City">
            <input id="city" type="text" className="pg-contact-input" value={values.city} onChange={(e) => patch({ city: e.target.value })} />
          </Field>
          <Field id="price" label="Price" hint="Digits, or a formatted range such as $1,200,000 - $1,500,000">
            <input id="price" type="text" className="pg-contact-input" value={values.price} onChange={(e) => patch({ price: e.target.value })} />
          </Field>
          <Field id="beds" label="Bedrooms" hint="e.g., 3, 3+, 2-4">
            <input id="beds" type="text" className="pg-contact-input" value={values.beds} onChange={(e) => patch({ beds: e.target.value })} />
          </Field>
          <Field id="baths" label="Bathrooms" hint="e.g., 3, 2/1, 4.5">
            <input id="baths" type="text" className="pg-contact-input" value={values.baths} onChange={(e) => patch({ baths: e.target.value })} />
          </Field>
          <Field id="sqft" label="Square feet" hint="e.g., 2,500">
            <input id="sqft" type="text" className="pg-contact-input" value={values.sqft} onChange={(e) => patch({ sqft: e.target.value })} />
          </Field>
          <Field id="units" label="Units" hint="Number of units in the development">
            <input id="units" type="number" min={0} inputMode="numeric" className="pg-contact-input" value={values.units} onChange={(e) => patch({ units: e.target.value })} />
          </Field>
          <Field id="statusType" label="Status type">
            <select id="statusType" className="pg-contact-input" value={values.statusType} onChange={(e) => patch({ statusType: e.target.value as ListingFormValues['statusType'] })}>
              {STATUS_TYPES.map((t) => (
                <option key={t} value={t}>
                  {STATUS_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </Field>
          <Field id="status" label="Status label" hint={'Display status, e.g. "50% Sold", "Delivering Spring \'26"'}>
            <input id="status" type="text" className="pg-contact-input" value={values.status} onChange={(e) => patch({ status: e.target.value })} />
          </Field>
        </div>
        <Field id="brochureUrl" label="Brochure URL">
          <input id="brochureUrl" type="url" inputMode="url" className="pg-contact-input" value={values.brochureUrl} onChange={(e) => patch({ brochureUrl: e.target.value })} />
        </Field>
        <div className="pg-le-grid">
          <Toggle id="featured" label="Featured (show on homepage)" checked={values.featured} onChange={(featured) => patch({ featured })} />
          <Toggle id="isHalcyonProject" label="Halcyon project" checked={values.isHalcyonProject} onChange={(isHalcyonProject) => patch({ isHalcyonProject })} />
        </div>
      </fieldset>

      {/* ------------------------------------------------------------------ Sold */}
      {isSold && (
        <fieldset className="pg-le-fieldset">
          <legend>Sold details</legend>
          <div className="pg-le-field" role="radiogroup" aria-labelledby="representation-label">
            <span id="representation-label" className="pg-le-label">
              Represented
            </span>
            <div className="pg-le-row">
              {(['buyer', 'seller'] as const).map((r) => (
                <label key={r} className="pg-le-toggle">
                  <input type="radio" name="representation" value={r} checked={values.representation === r} onChange={() => patch({ representation: r })} />
                  <span>{r === 'buyer' ? 'Buyer' : 'Seller'}</span>
                </label>
              ))}
              {values.representation !== '' && (
                <button type="button" className="pg-le-btn" onClick={() => patch({ representation: '' })}>
                  Clear
                </button>
              )}
            </div>
            <p className="pg-le-hint">Which side PorterGoldberg represented. Shown as a banner in Closing Highlights.</p>
          </div>
          {values.representation !== '' && (
            <Field id="customRepresentationLabel" label="Custom representation label" hint={'Overrides the "Represented Buyer/Seller" banner, e.g. "Land Acquisition"'}>
              <input id="customRepresentationLabel" type="text" className="pg-contact-input" value={values.customRepresentationLabel} onChange={(e) => patch({ customRepresentationLabel: e.target.value })} />
            </Field>
          )}
          <Toggle id="closingHighlight" label="Show in Closing Highlights" checked={values.closingHighlight} onChange={(closingHighlight) => patch({ closingHighlight })} hint="Requires Represented to be set." />
        </fieldset>
      )}

      {values.closingHighlight && (
        <fieldset className="pg-le-fieldset">
          <legend>Closing highlight details</legend>
          <div className="pg-le-grid">
            <Field id="highlightOrder" label="Order" hint="Lower numbers appear first. Use unique sequential numbers.">
              <input id="highlightOrder" type="number" min={0} inputMode="numeric" className="pg-contact-input" value={values.closingHighlightDetails.order} onChange={(e) => patch({ closingHighlightDetails: { ...values.closingHighlightDetails, order: e.target.value } })} />
            </Field>
            <Field id="highlightText" label="Highlight text" hint="Shown on the card (max 50 characters)">
              <input id="highlightText" type="text" maxLength={50} className="pg-contact-input" value={values.closingHighlightDetails.highlightText} onChange={(e) => patch({ closingHighlightDetails: { ...values.closingHighlightDetails, highlightText: e.target.value } })} />
            </Field>
          </div>
          <Field id="successStory" label="Success story" hint="About 80-120 words. Do not include client names or initials.">
            <textarea id="successStory" rows={6} className="pg-contact-textarea" value={values.closingHighlightDetails.successStory} onChange={(e) => patch({ closingHighlightDetails: { ...values.closingHighlightDetails, successStory: e.target.value } })} />
          </Field>
        </fieldset>
      )}

      {/* ------------------------------------------------------------ Main photo */}
      <fieldset className="pg-le-fieldset">
        <legend>Main photo</legend>
        <MainPhotoField value={values.image} onChange={(image) => patch({ image })} onError={showError} />
      </fieldset>

      {/* ----------------------------------------------------------- Detail page */}
      <fieldset className="pg-le-fieldset">
        <legend>Public detail page</legend>
        <Field id="slug" label="Slug" hint={`Page address: /inventory/${values.slug || '<slug>'}`}>
          <div className="pg-le-row pg-le-row--nowrap">
            <input id="slug" type="text" className="pg-contact-input" value={values.slug} onChange={(e) => patch({ slug: e.target.value })} />
            <button type="button" className="pg-le-btn" onClick={() => patch({ slug: slugify(values.address) })} disabled={values.address.trim() === ''}>
              Generate from address
            </button>
          </div>
        </Field>
        <Toggle id="detailPageEnabled" label="Detail page enabled" checked={values.detailPageEnabled} onChange={(detailPageEnabled) => patch({ detailPageEnabled })} hint="The page only exists when this is on and a slug is set." />
        {viewable && (
          <p>
            <Link href={`/inventory/${saved.slug}`} target="_blank" rel="noopener noreferrer" className="pg-le-row-link">
              View page &rarr;
            </Link>
          </p>
        )}
        {values.detailPageEnabled !== saved.detailPageEnabled && (
          <p className="pg-le-hint">Save to publish this change.</p>
        )}

        <SectionCard id="sec-overview" title="Overview" show={values.detailPage.overview.show} onShow={(show) => patchDetail('overview', { show })}>
          <Field id="overview-description" label="Description" hint="Plain text. Separate paragraphs with a blank line.">
            <textarea id="overview-description" rows={8} className="pg-contact-textarea" value={values.detailPage.overview.description} onChange={(e) => patchDetail('overview', { description: e.target.value })} />
          </Field>
        </SectionCard>

        <SectionCard id="sec-features" title="Features" show={values.detailPage.features.show} onShow={(show) => patchDetail('features', { show })}>
          <Field id="features-items" label="Features" hint="One feature per line">
            <textarea
              id="features-items"
              rows={6}
              className="pg-contact-textarea"
              value={values.detailPage.features.items.join('\n')}
              onChange={(e) => patchDetail('features', { items: e.target.value.split('\n') })}
            />
          </Field>
        </SectionCard>

        <SectionCard id="sec-gallery" title="Gallery" show={values.detailPage.gallery.show} onShow={(show) => patchDetail('gallery', { show })}>
          <ImageListField idPrefix="gallery" images={values.gallery} onChange={(gallery) => patch({ gallery })} onError={showError} addLabel="Upload gallery photos" />
        </SectionCard>

        <SectionCard id="sec-floorplans" title="Floor plans" show={values.detailPage.floorPlans.show} onShow={(show) => patchDetail('floorPlans', { show })}>
          <ImageListField idPrefix="floorplans" images={values.detailPage.floorPlans.images} onChange={(images) => patchDetail('floorPlans', { images })} onError={showError} addLabel="Upload floor plans" />
        </SectionCard>

        <SectionCard id="sec-video" title="Video" show={values.detailPage.video.show} onShow={(show) => patchDetail('video', { show })}>
          <Field id="video-url" label="Video URL" hint="YouTube or Vimeo link">
            <input id="video-url" type="url" inputMode="url" className={`pg-contact-input${videoInvalid ? ' pg-le-invalid' : ''}`} value={values.detailPage.video.url} onChange={(e) => patchDetail('video', { url: e.target.value })} />
          </Field>
          {videoInvalid && <p className="pg-le-error-text">Not a recognised YouTube or Vimeo video link.</p>}
        </SectionCard>

        <SectionCard id="sec-brochure" title="Brochure" show={values.detailPage.brochure.show} onShow={(show) => patchDetail('brochure', { show })}>
          <p className="pg-le-hint">Uses the Brochure URL above{values.brochureUrl === '' ? ' (currently empty)' : ''}.</p>
        </SectionCard>

        <SectionCard id="sec-contact" title="Contact" show={values.detailPage.contact.show} onShow={(show) => patchDetail('contact', { show })}>
          <p className="pg-le-hint">Shows a call to action that opens the contact form for this property.</p>
        </SectionCard>
      </fieldset>

      {/* -------------------------------------------------------------- Save bar */}
      <div className="pg-le-savebar">
        <div className="pg-le-savebar-msg" role="status" aria-live="polite">
          {message && (
            <span className={message.type === 'error' ? 'pg-le-error-text' : 'pg-le-success-text'}>{message.text}</span>
          )}
          {!message && dirty && <span className="pg-le-muted">Unsaved changes</span>}
        </div>
        <button type="submit" className="pg-contact-submit" disabled={pending || !dirty}>
          {pending ? 'Saving...' : 'Save changes'}
        </button>
      </div>
    </form>
  )
}
