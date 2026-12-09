'use client'

import { useRef, useState } from 'react'
import {
  ALLOWED_IMAGE_MIME_TYPES,
  emptyImage,
  newKey,
  type EditorFile,
  type EditorImage,
  type LabelValueRow,
} from '@/lib/listing-editor'
import { thumb, uploadImage, uploadPdf, type UploadedImage } from './upload'

// -----------------------------------------------------------------------------
// List helpers
// -----------------------------------------------------------------------------

export function moveItem<T>(items: T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta
  if (target < 0 || target >= items.length) return items
  const next = [...items]
  const [item] = next.splice(index, 1)
  next.splice(target, 0, item)
  return next
}

export function replaceAt<T>(items: T[], index: number, item: T): T[] {
  return items.map((x, i) => (i === index ? item : x))
}

export function removeAt<T>(items: T[], index: number): T[] {
  return items.filter((_, i) => i !== index)
}

// -----------------------------------------------------------------------------
// Basic fields
// -----------------------------------------------------------------------------

export function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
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

export function TextField({
  id,
  label,
  value,
  onChange,
  hint,
  type = 'text',
  maxLength,
  invalid,
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  hint?: string
  type?: 'text' | 'url' | 'number'
  maxLength?: number
  invalid?: boolean
}) {
  return (
    <Field id={id} label={label} hint={hint}>
      <input
        id={id}
        type={type}
        inputMode={type === 'number' ? 'numeric' : type === 'url' ? 'url' : undefined}
        min={type === 'number' ? 0 : undefined}
        maxLength={maxLength}
        className={`pg-contact-input${invalid ? ' pg-le-invalid' : ''}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  )
}

export function TextAreaField({
  id,
  label,
  value,
  onChange,
  hint,
  rows = 3,
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  hint?: string
  rows?: number
}) {
  return (
    <Field id={id} label={label} hint={hint}>
      <textarea id={id} rows={rows} className="pg-contact-textarea" value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}

export function Toggle({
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

/** A list of short strings edited as one textarea, one item per line. Empty lines are dropped on save. */
export function LinesField({
  id,
  label,
  values,
  onChange,
  hint,
  rows = 5,
}: {
  id: string
  label: string
  values: string[]
  onChange: (values: string[]) => void
  hint?: string
  rows?: number
}) {
  return (
    <Field id={id} label={label} hint={hint ?? 'One per line'}>
      <textarea id={id} rows={rows} className="pg-contact-textarea" value={values.join('\n')} onChange={(e) => onChange(e.target.value.split('\n'))} />
    </Field>
  )
}

export function RowControls({
  index,
  count,
  onMove,
  onRemove,
  noun,
  children,
}: {
  index: number
  count: number
  onMove: (delta: -1 | 1) => void
  onRemove: () => void
  noun: string
  children?: React.ReactNode
}) {
  return (
    <div className="pg-le-row pg-le-row-controls">
      <button type="button" className="pg-le-btn pg-le-btn--sm" onClick={() => onMove(-1)} disabled={index === 0} aria-label={`Move ${noun} up`}>
        Up
      </button>
      <button
        type="button"
        className="pg-le-btn pg-le-btn--sm"
        onClick={() => onMove(1)}
        disabled={index === count - 1}
        aria-label={`Move ${noun} down`}
      >
        Down
      </button>
      {children}
      <button type="button" className="pg-le-btn pg-le-btn--sm pg-le-btn--danger" onClick={onRemove} aria-label={`Remove ${noun}`}>
        Remove
      </button>
    </div>
  )
}

/** Paragraphs (array of text): one textarea each, reorderable. */
export function ParagraphsField({
  id,
  label,
  values,
  onChange,
  hint,
}: {
  id: string
  label: string
  values: string[]
  onChange: (values: string[]) => void
  hint?: string
}) {
  return (
    <div className="pg-le-field">
      <span className="pg-le-label">{label}</span>
      {hint && <p className="pg-le-hint">{hint}</p>}
      <ol className="pg-le-rows">
        {values.map((value, i) => (
          <li key={i} className="pg-le-rowcard">
            <label htmlFor={`${id}-${i}`} className="pg-le-sublabel">
              Paragraph {i + 1}
            </label>
            <textarea
              id={`${id}-${i}`}
              rows={4}
              className="pg-contact-textarea"
              value={value}
              onChange={(e) => onChange(replaceAt(values, i, e.target.value))}
            />
            <RowControls
              index={i}
              count={values.length}
              noun={`paragraph ${i + 1}`}
              onMove={(d) => onChange(moveItem(values, i, d))}
              onRemove={() => onChange(removeAt(values, i))}
            />
          </li>
        ))}
      </ol>
      <div>
        <button type="button" className="pg-le-btn" onClick={() => onChange([...values, ''])}>
          Add paragraph
        </button>
      </div>
    </div>
  )
}

/** Label/value rows (hero facts, At a Glance). */
export function LabelValueField({
  id,
  label,
  rows,
  onChange,
  labelTitle = 'Label',
  valueTitle = 'Value',
  hint,
  valueFirst = false,
}: {
  id: string
  label: string
  rows: LabelValueRow[]
  onChange: (rows: LabelValueRow[]) => void
  labelTitle?: string
  valueTitle?: string
  hint?: string
  valueFirst?: boolean
}) {
  const valueInput = (row: LabelValueRow, i: number) => (
    <div className="pg-le-field pg-le-field--tight">
      <label htmlFor={`${id}-${row._key}-value`} className="pg-le-sublabel">
        {valueTitle}
      </label>
      <input
        id={`${id}-${row._key}-value`}
        type="text"
        className={`pg-contact-input${row.value.trim() === '' ? ' pg-le-invalid' : ''}`}
        value={row.value}
        onChange={(e) => onChange(replaceAt(rows, i, { ...row, value: e.target.value }))}
      />
    </div>
  )
  const labelInput = (row: LabelValueRow, i: number) => (
    <div className="pg-le-field pg-le-field--tight">
      <label htmlFor={`${id}-${row._key}-label`} className="pg-le-sublabel">
        {labelTitle}
      </label>
      <input
        id={`${id}-${row._key}-label`}
        type="text"
        className={`pg-contact-input${row.label.trim() === '' ? ' pg-le-invalid' : ''}`}
        value={row.label}
        onChange={(e) => onChange(replaceAt(rows, i, { ...row, label: e.target.value }))}
      />
    </div>
  )
  return (
    <div className="pg-le-field">
      <span className="pg-le-label">{label}</span>
      {hint && <p className="pg-le-hint">{hint}</p>}
      <ol className="pg-le-rows">
        {rows.map((row, i) => (
          <li key={row._key} className="pg-le-rowcard">
            <div className="pg-le-grid">
              {valueFirst ? valueInput(row, i) : labelInput(row, i)}
              {valueFirst ? labelInput(row, i) : valueInput(row, i)}
            </div>
            <RowControls
              index={i}
              count={rows.length}
              noun={`row ${i + 1}`}
              onMove={(d) => onChange(moveItem(rows, i, d))}
              onRemove={() => onChange(removeAt(rows, i))}
            />
          </li>
        ))}
      </ol>
      <div>
        <button type="button" className="pg-le-btn" onClick={() => onChange([...rows, { _key: newKey(), label: '', value: '' }])}>
          Add row
        </button>
      </div>
    </div>
  )
}

// -----------------------------------------------------------------------------
// Images
// -----------------------------------------------------------------------------

export type ImageTextInput = { field: 'label' | 'caption' | 'credit'; title: string; hint?: string }

type UploadErrorProps = { onError: (message: string) => void }

export function FilePicker({
  id,
  multiple,
  label,
  accept,
  onFiles,
  onError,
  onBusyChange,
}: UploadErrorProps & {
  id: string
  multiple: boolean
  label: string
  accept: string
  onFiles: (files: File[]) => Promise<void>
  /** Told when an upload starts and finishes, so dependent actions can wait for it. */
  onBusyChange?: (busy: boolean) => void
}) {
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  async function handle(files: FileList | null) {
    if (!files || files.length === 0) return
    setBusy(true)
    onBusyChange?.(true)
    try {
      await onFiles(Array.from(files))
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Upload failed')
    } finally {
      setBusy(false)
      onBusyChange?.(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div className="pg-le-picker">
      <label htmlFor={id} className={`pg-le-btn pg-le-btn--sm${busy ? ' pg-le-btn--disabled' : ''}`}>
        {busy ? 'Uploading...' : label}
      </label>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={busy}
        className="pg-le-file"
        onChange={(e) => void handle(e.target.files)}
      />
    </div>
  )
}

const IMAGE_ACCEPT = ALLOWED_IMAGE_MIME_TYPES.join(',')

/** Uploads files one by one; images that finished before a failure are still added. */
async function uploadAll(files: File[], onUploaded: (images: UploadedImage[]) => void): Promise<void> {
  const done: UploadedImage[] = []
  try {
    for (const file of files) done.push(await uploadImage(file))
  } finally {
    if (done.length > 0) onUploaded(done)
  }
}

function ImageTextInputs({
  idPrefix,
  image,
  onChange,
  textInputs,
  altRequired,
}: {
  idPrefix: string
  image: EditorImage
  onChange: (image: EditorImage) => void
  textInputs: ImageTextInput[]
  altRequired: boolean
}) {
  return (
    <>
      <div className="pg-le-field pg-le-field--tight">
        <label htmlFor={`${idPrefix}-alt`} className="pg-le-sublabel">
          Alt text{altRequired ? ' (required)' : ''}
        </label>
        <input
          id={`${idPrefix}-alt`}
          type="text"
          className={`pg-contact-input${altRequired && image.alt.trim() === '' ? ' pg-le-invalid' : ''}`}
          value={image.alt}
          onChange={(e) => onChange({ ...image, alt: e.target.value })}
        />
      </div>
      {textInputs.map((input) => (
        <div key={input.field} className="pg-le-field pg-le-field--tight">
          <label htmlFor={`${idPrefix}-${input.field}`} className="pg-le-sublabel">
            {input.title}
          </label>
          <input
            id={`${idPrefix}-${input.field}`}
            type="text"
            className="pg-contact-input"
            value={image[input.field]}
            onChange={(e) => onChange({ ...image, [input.field]: e.target.value })}
          />
          {input.hint && <p className="pg-le-hint">{input.hint}</p>}
        </div>
      ))}
    </>
  )
}

/** A single image field: upload, replace (keeps the text, drops the old crop) or remove. */
export function ImageField({
  id,
  label,
  value,
  onChange,
  onError,
  textInputs = [],
  hint,
  onUploadingChange,
}: UploadErrorProps & {
  id: string
  label: string
  value: EditorImage | null
  onChange: (value: EditorImage | null) => void
  textInputs?: ImageTextInput[]
  hint?: string
  onUploadingChange?: (uploading: boolean) => void
}) {
  return (
    <div className="pg-le-field">
      <span className="pg-le-label">{label}</span>
      {hint && <p className="pg-le-hint">{hint}</p>}
      <div className="pg-le-image-card pg-le-image-card--row">
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumb(value.url, 480)} alt={value.alt} className="pg-le-image-preview pg-le-image-preview--md" />
        ) : (
          <div className="pg-le-image-empty pg-le-image-preview--md">No image</div>
        )}
        <div className="pg-le-image-controls">
          {value && <ImageTextInputs idPrefix={id} image={value} onChange={onChange} textInputs={textInputs} altRequired={false} />}
          <div className="pg-le-row">
            <FilePicker
              id={`${id}-input`}
              multiple={false}
              accept={IMAGE_ACCEPT}
              label={value ? 'Replace image' : 'Upload image'}
              onError={onError}
              onBusyChange={onUploadingChange}
              onFiles={(files) =>
                uploadAll(files.slice(0, 1), ([img]) => {
                  const base = emptyImage(img.assetId, img.url)
                  // A new asset invalidates the old hotspot/crop; the text stays.
                  onChange(value ? { ...base, _key: value._key, alt: value.alt, label: value.label, caption: value.caption, credit: value.credit } : base)
                })
              }
            />
            {value && (
              <button type="button" className="pg-le-btn pg-le-btn--sm pg-le-btn--danger" onClick={() => onChange(null)}>
                Remove image
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/** An ordered list of images: upload several, replace, reorder and remove. */
export function ImageListField({
  id,
  label,
  images,
  onChange,
  onError,
  textInputs = [],
  altRequired = false,
  addLabel = 'Upload images',
  hint,
  onUploadingChange,
}: UploadErrorProps & {
  id: string
  label: string
  images: EditorImage[]
  onChange: (images: EditorImage[]) => void
  textInputs?: ImageTextInput[]
  altRequired?: boolean
  addLabel?: string
  hint?: string
  onUploadingChange?: (uploading: boolean) => void
}) {
  return (
    <div className="pg-le-field">
      <span className="pg-le-label">
        {label} <span className="pg-le-muted">({images.length})</span>
      </span>
      {hint && <p className="pg-le-hint">{hint}</p>}
      <ol className="pg-le-image-list">
        {images.map((img, i) => (
          <li key={img._key} className="pg-le-image-card pg-le-image-card--row" data-testid={`${id}-item`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={thumb(img.url)} alt={img.alt} className="pg-le-image-preview pg-le-image-preview--sm" />
            <div className="pg-le-image-controls">
              <span className="pg-le-sublabel">Image {i + 1}</span>
              <ImageTextInputs
                idPrefix={`${id}-${img._key}`}
                image={img}
                onChange={(next) => onChange(replaceAt(images, i, next))}
                textInputs={textInputs}
                altRequired={altRequired}
              />
              <RowControls
                index={i}
                count={images.length}
                noun={`image ${i + 1}`}
                onMove={(d) => onChange(moveItem(images, i, d))}
                onRemove={() => onChange(removeAt(images, i))}
              >
                <FilePicker
                  id={`${id}-${img._key}-replace`}
                  multiple={false}
                  accept={IMAGE_ACCEPT}
                  label="Replace"
                  onError={onError}
                  onBusyChange={onUploadingChange}
                  onFiles={(files) =>
                    uploadAll(files.slice(0, 1), ([u]) =>
                      onChange(replaceAt(images, i, { ...img, assetId: u.assetId, url: u.url, hotspot: undefined, crop: undefined }))
                    )
                  }
                />
              </RowControls>
            </div>
          </li>
        ))}
      </ol>
      <FilePicker
        id={`${id}-input`}
        multiple
        accept={IMAGE_ACCEPT}
        label={addLabel}
        onError={onError}
        onBusyChange={onUploadingChange}
        onFiles={(files) => uploadAll(files, (uploaded) => onChange([...images, ...uploaded.map((u) => emptyImage(u.assetId, u.url))]))}
      />
    </div>
  )
}

export function PdfField({
  id,
  label,
  value,
  onChange,
  onError,
  hint,
}: UploadErrorProps & {
  id: string
  label: string
  value: EditorFile | null
  onChange: (value: EditorFile | null) => void
  hint?: string
}) {
  return (
    <div className="pg-le-field">
      <span className="pg-le-label">{label}</span>
      {hint && <p className="pg-le-hint">{hint}</p>}
      {value ? (
        <p>
          <a href={value.url} target="_blank" rel="noopener noreferrer" className="pg-le-row-link">
            {value.filename || 'Current PDF'}
          </a>
        </p>
      ) : (
        <p className="pg-le-muted">No PDF</p>
      )}
      <div className="pg-le-row">
        <FilePicker
          id={`${id}-input`}
          multiple={false}
          accept="application/pdf"
          label={value ? 'Replace PDF' : 'Upload PDF'}
          onError={onError}
          onFiles={async ([file]) => onChange(await uploadPdf(file))}
        />
        {value && (
          <button type="button" className="pg-le-btn pg-le-btn--sm pg-le-btn--danger" onClick={() => onChange(null)}>
            Remove PDF
          </button>
        )}
      </div>
    </div>
  )
}

// -----------------------------------------------------------------------------
// Collapsible section with show/hide toggles for the property website
// -----------------------------------------------------------------------------

export type VisibilityToggle = { key: string; title: string; shown: boolean; onChange: (shown: boolean) => void }

export function SectionPanel({
  id,
  title,
  defaultOpen = false,
  toggles = [],
  note,
  children,
}: {
  id: string
  title: string
  defaultOpen?: boolean
  toggles?: VisibilityToggle[]
  note?: string
  children: React.ReactNode
}) {
  const hiddenCount = toggles.filter((t) => !t.shown).length
  return (
    <details className="pg-le-panel" open={defaultOpen} id={id}>
      <summary>
        <span>{title}</span>
        {hiddenCount > 0 && (
          <span className="pg-le-badge pg-le-badge--warn">{hiddenCount === toggles.length ? 'Hidden' : `${hiddenCount} hidden`}</span>
        )}
      </summary>
      <div className="pg-le-panel-body">
        {toggles.length > 0 && (
          <div className="pg-le-visibility">
            {toggles.map((t) => (
              <Toggle
                key={t.key}
                id={`${id}-show-${t.key}`}
                label={`Show ${t.title} on the property website`}
                checked={t.shown}
                onChange={t.onChange}
              />
            ))}
            <p className="pg-le-hint">Hiding a section keeps its content, so you can show it again later.</p>
          </div>
        )}
        {note && <p className="pg-le-hint">{note}</p>}
        {children}
      </div>
    </details>
  )
}
