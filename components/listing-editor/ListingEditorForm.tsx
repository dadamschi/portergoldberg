'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { saveListing } from '@/app/client/listings/actions'
import { PROPERTY_HIDEABLE_SECTIONS, type PropertyHideableSection } from '@/lib/property-sections'
import {
  LEGEND_COLORS,
  STATUS_TYPES,
  STATUS_TYPE_LABELS,
  newKey,
  normalizeValues,
  slugify,
  soldFieldsVisible,
  validateValues,
  type AgentOption,
  type BrochureValues,
  type FeatureGroupRow,
  type LegendGroupRow,
  type ListingEditorDoc,
  type ListingFormValues,
  type PropertySiteValues,
  type ResidenceTypeRow,
} from '@/lib/listing-editor'
import {
  Field,
  ImageField,
  ImageListField,
  LabelValueField,
  LinesField,
  ParagraphsField,
  PdfField,
  RowControls,
  SectionPanel,
  TextAreaField,
  TextField,
  Toggle,
  moveItem,
  removeAt,
  replaceAt,
  type VisibilityToggle,
} from './fields'
import { UnitsEditor } from './UnitsEditor'
import { ListingInterviewPanel } from './ListingInterviewPanel'
import { SourceMaterialPanel } from './SourceMaterialPanel'

type Message = { type: 'success' | 'error'; text: string; details?: string[] }

const SECTION_TITLE: Record<PropertyHideableSection, string> = Object.fromEntries(
  PROPERTY_HIDEABLE_SECTIONS.map((s) => [s.key, s.title])
) as Record<PropertyHideableSection, string>

export function ListingEditorForm({
  docId,
  initial,
  agents,
}: {
  docId: string
  initial: ListingEditorDoc
  agents: AgentOption[]
}) {
  const [rev, setRev] = useState(initial._rev)
  const [saved, setSaved] = useState<ListingFormValues>(initial.values)
  const [values, setValues] = useState<ListingFormValues>(initial.values)
  const [message, setMessage] = useState<Message | null>(null)
  const [pending, startTransition] = useTransition()

  const dirty = useMemo(
    () => JSON.stringify(normalizeValues(values)) !== JSON.stringify(normalizeValues(saved)),
    [values, saved]
  )

  useEffect(() => {
    if (!dirty) return
    const handler = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  function patch(update: Partial<ListingFormValues>) {
    setValues((v) => ({ ...v, ...update }))
    setMessage(null)
  }

  function patchSite(update: Partial<PropertySiteValues>) {
    setValues((v) => ({ ...v, propertySite: { ...v.propertySite, ...update } }))
    setMessage(null)
  }

  function patchBrochure(update: Partial<BrochureValues>) {
    setValues((v) => ({ ...v, brochure: { ...v.brochure, ...update } }))
    setMessage(null)
  }

  const site = values.propertySite
  const showError = (text: string) => setMessage({ type: 'error', text })

  function visibility(key: PropertyHideableSection): VisibilityToggle {
    return {
      key,
      title: SECTION_TITLE[key],
      shown: !site.hiddenSections.includes(key),
      onChange: (shown) =>
        patchSite({
          hiddenSections: shown ? site.hiddenSections.filter((k) => k !== key) : [...site.hiddenSections, key],
        }),
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const errors = validateValues(normalizeValues(values))
    if (errors.length > 0) {
      setMessage({ type: 'error', text: 'Fix these before saving:', details: errors })
      return
    }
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
              : `Saved and revalidated (${result.changed.length} field${result.changed.length === 1 ? '' : 's'}: ${result.changed.join(', ')}).`,
        })
      } catch (error) {
        setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Save failed' })
      }
    })
  }

  const visible = soldFieldsVisible(values)
  const viewable = saved.propertySite.enabled && saved.slug !== ''
  const agentName = (id: string) => agents.find((a) => a._id === id)?.name ?? `Unknown agent (${id})`

  // Every AI helper (source material, interview, floor plans) only fills in the form; Save keeps it.
  function applySuggestion(next: ListingFormValues) {
    setValues(next)
    setMessage(null)
  }

  return (
    <div className="pg-le-workspace">
      <div className="pg-le-main">
        <SourceMaterialPanel listingId={docId} values={values} onApply={applySuggestion} />
        <form onSubmit={handleSubmit} className="pg-le-form" noValidate>
          {/* ---------------------------------------------------------------- Basics */}
          <fieldset className="pg-le-fieldset">
            <legend>Listing</legend>
            <TextField id="address" label="Address" value={values.address} onChange={(address) => patch({ address })} invalid={values.address.trim() === ''} />
            <div className="pg-le-grid">
              <TextField id="neighborhood" label="Neighborhood" value={values.neighborhood} onChange={(neighborhood) => patch({ neighborhood })} />
              <TextField id="city" label="City" value={values.city} onChange={(city) => patch({ city })} />
              <TextField id="price" label="Price" hint="Digits, or a formatted range" value={values.price} onChange={(price) => patch({ price })} />
              <TextField id="beds" label="Bedrooms" hint="e.g., 3, 3+, 2-4" value={values.beds} onChange={(beds) => patch({ beds })} />
              <TextField id="baths" label="Bathrooms" hint="e.g., 3, 2/1, 4.5" value={values.baths} onChange={(baths) => patch({ baths })} />
              <TextField id="sqft" label="Square feet" hint="e.g., 2,500, 3,200 ft²" value={values.sqft} onChange={(sqft) => patch({ sqft })} />
              <TextField id="units" label="Units" type="number" hint="Number of units in the development" value={values.units} onChange={(units) => patch({ units })} />
              <Field id="statusType" label="Status type">
                <select
                  id="statusType"
                  className="pg-contact-input"
                  value={values.statusType}
                  onChange={(e) => {
                    const statusType = STATUS_TYPES.find((s) => s === e.target.value)
                    if (statusType) patch({ statusType })
                  }}
                >
                  {STATUS_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {STATUS_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <TextField
              id="status"
              label="Status label"
              hint={'Display status, e.g. "50% Sold", "Delivering Spring \'26"'}
              value={values.status}
              onChange={(status) => patch({ status })}
            />
            <TextField id="brochureUrl" label="Brochure URL" type="url" hint="Link to an external brochure" value={values.brochureUrl} onChange={(brochureUrl) => patch({ brochureUrl })} />
            <div className="pg-le-grid">
              <Toggle id="featured" label="Featured (show on homepage)" checked={values.featured} onChange={(featured) => patch({ featured })} />
              <Toggle id="isHalcyonProject" label="Halcyon project" checked={values.isHalcyonProject} onChange={(isHalcyonProject) => patch({ isHalcyonProject })} />
            </div>
            <p className="pg-le-hint">
              Positions on the homepage, Halcyon page and sold list (featured, Halcyon and sold order) are set in Sanity Studio.
              A sold listing only shows on the inventory page once it has a sold order.
            </p>
          </fieldset>

          {/* ------------------------------------------------------------------ Sold */}
          {visible.representation && (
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
                    <button type="button" className="pg-le-btn pg-le-btn--sm" onClick={() => patch({ representation: '' })}>
                      Clear
                    </button>
                  )}
                </div>
                <p className="pg-le-hint">Which side PorterGoldberg represented. Shown as a banner in Closing Highlights.</p>
              </div>
              {visible.customRepresentationLabel && (
                <TextField
                  id="customRepresentationLabel"
                  label="Custom representation label"
                  hint={'Overrides the "Represented Buyer/Seller" banner, e.g. "Land Acquisition"'}
                  value={values.customRepresentationLabel}
                  onChange={(customRepresentationLabel) => patch({ customRepresentationLabel })}
                />
              )}
              {visible.closingHighlight && (
                <Toggle
                  id="closingHighlight"
                  label="Show in Closing Highlights"
                  checked={values.closingHighlight}
                  onChange={(closingHighlight) => patch({ closingHighlight })}
                  hint="Features this sold property in the homepage carousel. Requires Represented."
                />
              )}
            </fieldset>
          )}

          {visible.closingHighlightDetails && (
            <fieldset className="pg-le-fieldset">
              <legend>Closing highlight details</legend>
              <div className="pg-le-grid">
                <TextField
                  id="highlightOrder"
                  label="Order"
                  type="number"
                  hint="Lower numbers appear first. Use unique sequential numbers."
                  value={values.closingHighlightDetails.order}
                  onChange={(order) => patch({ closingHighlightDetails: { ...values.closingHighlightDetails, order } })}
                />
                <TextField
                  id="highlightText"
                  label="Highlight text"
                  hint={`Shown on the card (keep under 50 characters, now ${values.closingHighlightDetails.highlightText.length})`}
                  value={values.closingHighlightDetails.highlightText}
                  onChange={(highlightText) => patch({ closingHighlightDetails: { ...values.closingHighlightDetails, highlightText } })}
                />
              </div>
              <TextAreaField
                id="successStory"
                label="Success story"
                rows={6}
                hint="About 80-120 words. Do not include client names or initials."
                value={values.closingHighlightDetails.successStory}
                onChange={(successStory) => patch({ closingHighlightDetails: { ...values.closingHighlightDetails, successStory } })}
              />
            </fieldset>
          )}

          {/* ------------------------------------------------------------ Main photo */}
          <fieldset className="pg-le-fieldset">
            <legend>Main photo</legend>
            <ImageField
              id="main-photo"
              label="Property image"
              hint="Used on listing cards, and as the property website hero when no hero image is set."
              value={values.image}
              onChange={(image) => patch({ image })}
              onError={showError}
            />
          </fieldset>

          {/* ------------------------------------------------------ Property website */}
          <fieldset className="pg-le-fieldset">
            <legend>Property website</legend>
            <Field id="slug" label="Slug" hint={`Page address: /properties/${values.slug || '<slug>'}`}>
              <div className="pg-le-row pg-le-row--nowrap">
                <input id="slug" type="text" className="pg-contact-input" value={values.slug} onChange={(e) => patch({ slug: e.target.value })} />
                <button type="button" className="pg-le-btn" onClick={() => patch({ slug: slugify(values.address) })} disabled={values.address.trim() === ''}>
                  Generate from address
                </button>
              </div>
            </Field>
            <Toggle
              id="propertySiteEnabled"
              label="Enable property website"
              checked={site.enabled}
              onChange={(enabled) => patchSite({ enabled })}
              hint="Publishes /properties/<slug> and links to it from listing cards."
            />
            {viewable && (
              <p>
                <Link href={`/properties/${saved.slug}`} target="_blank" rel="noopener noreferrer" className="pg-le-row-link">
                  View property page &rarr;
                </Link>
              </p>
            )}

            <SectionPanel id="ps-hero" title="Hero & Facts" defaultOpen note="The hero always shows.">
              <ImageField
                id="hero-image"
                label="Hero image"
                hint="Full-width image at the top. Falls back to the main photo."
                value={site.heroImage}
                onChange={(heroImage) => patchSite({ heroImage })}
                onError={showError}
                textInputs={[{ field: 'label', title: 'Image label', hint: 'Small tag shown on the image, e.g. "Rendering"' }]}
              />
              <div className="pg-le-grid">
                <TextField id="postalCode" label="ZIP code" value={site.postalCode} onChange={(postalCode) => patchSite({ postalCode })} />
                <TextField id="deliveryDate" label="Delivery date" hint='e.g. "Spring 2027"' value={site.deliveryDate} onChange={(deliveryDate) => patchSite({ deliveryDate })} />
              </div>
              <TextField
                id="tagline"
                label="Tagline"
                hint='One line under the address, e.g. "Eight boutique three-bedroom residences"'
                value={site.tagline}
                onChange={(tagline) => patchSite({ tagline })}
              />
              <LabelValueField
                id="facts"
                label="Hero facts"
                hint="Short facts under the hero, e.g. 8 / boutique residences. Leave empty to build them from the listing."
                rows={site.facts}
                onChange={(facts) => patchSite({ facts })}
                valueFirst
              />
              <TextAreaField
                id="seoDescription"
                label="SEO description"
                hint={`Meta description for search and social sharing (about 150 characters, keep under 200; now ${site.seoDescription.length})`}
                value={site.seoDescription}
                onChange={(seoDescription) => patchSite({ seoDescription })}
              />
            </SectionPanel>

            <SectionPanel id="ps-intro" title="Introduction & At a Glance" toggles={[visibility('overview')]}>
              <TextField id="introHeading" label="Intro heading" value={site.introHeading} onChange={(introHeading) => patchSite({ introHeading })} />
              <ParagraphsField
                id="introParagraphs"
                label="Intro paragraphs"
                hint="The first paragraph is styled as a lead."
                values={site.introParagraphs}
                onChange={(introParagraphs) => patchSite({ introParagraphs })}
              />
              <LabelValueField id="glance" label="At a Glance" rows={site.glance} onChange={(glance) => patchSite({ glance })} />
            </SectionPanel>

            <SectionPanel id="ps-residences" title="Residences & Floor Plans" toggles={[visibility('residences'), visibility('plans')]}>
              <TextField id="residencesHeading" label="Residences heading" value={site.residencesHeading} onChange={(residencesHeading) => patchSite({ residencesHeading })} />
              <TextAreaField id="residencesIntro" label="Residences intro" rows={2} value={site.residencesIntro} onChange={(residencesIntro) => patchSite({ residencesIntro })} />
              <ResidenceTypesField rows={site.residenceTypes} onChange={(residenceTypes) => patchSite({ residenceTypes })} />
              <UnitsEditor listingId={docId} units={site.units} onChange={(units) => patchSite({ units })} onError={showError} />
              <TextField id="floorPlanNote" label="Floor plan note" hint="Small print under the floor plan" value={site.floorPlanNote} onChange={(floorPlanNote) => patchSite({ floorPlanNote })} />
            </SectionPanel>

            <SectionPanel id="ps-features" title="Features & Finishes" toggles={[visibility('features')]}>
              <FeatureGroupsField rows={site.featureGroups} onChange={(featureGroups) => patchSite({ featureGroups })} />
            </SectionPanel>

            <SectionPanel id="ps-gallery" title="Interior Gallery" toggles={[visibility('design')]}>
              <TextField id="galleryHeading" label="Gallery heading" value={site.galleryHeading} onChange={(galleryHeading) => patchSite({ galleryHeading })} />
              <TextAreaField id="galleryIntro" label="Gallery intro" rows={2} value={site.galleryIntro} onChange={(galleryIntro) => patchSite({ galleryIntro })} />
              <ImageListField
                id="gallery"
                label="Gallery images"
                hint="Portrait images take one third of a row, landscape images two thirds."
                images={site.gallery}
                onChange={(gallery) => patchSite({ gallery })}
                onError={showError}
                textInputs={[{ field: 'caption', title: 'Caption' }]}
                addLabel="Upload gallery images"
              />
              <TextField id="galleryNote" label="Gallery note" value={site.galleryNote} onChange={(galleryNote) => patchSite({ galleryNote })} />
            </SectionPanel>

            <SectionPanel id="ps-location" title="Neighborhood & Map" toggles={[visibility('location')]}>
              <TextField id="locationHeading" label="Location heading" value={site.locationHeading} onChange={(locationHeading) => patchSite({ locationHeading })} />
              <TextAreaField id="locationIntro" label="Location intro" rows={2} value={site.locationIntro} onChange={(locationIntro) => patchSite({ locationIntro })} />
              <ImageField
                id="map-image"
                label="Neighborhood map"
                value={site.mapImage}
                onChange={(mapImage) => patchSite({ mapImage })}
                onError={showError}
                textInputs={[{ field: 'credit', title: 'Credit', hint: 'e.g. Map data © OpenStreetMap contributors' }]}
              />
              <LegendGroupsField rows={site.legendGroups} onChange={(legendGroups) => patchSite({ legendGroups })} />
            </SectionPanel>

            <SectionPanel
              id="ps-developer"
              title="Developer"
              toggles={[visibility('developer')]}
              note="The developer section shows when it has a name and a bio or quote."
            >
              <TextField id="developerName" label="Developer name" value={site.developerName} onChange={(developerName) => patchSite({ developerName })} />
              <ParagraphsField id="developerBio" label="Developer bio" values={site.developerBio} onChange={(developerBio) => patchSite({ developerBio })} />
              <TextAreaField id="developerQuote" label="Quote" value={site.developerQuote} onChange={(developerQuote) => patchSite({ developerQuote })} />
              <TextField
                id="developerQuoteAttribution"
                label="Quote attribution"
                value={site.developerQuoteAttribution}
                onChange={(developerQuoteAttribution) => patchSite({ developerQuoteAttribution })}
              />
              <Toggle
                id="showDeveloperGallery"
                label="Show other Halcyon projects"
                checked={site.showDeveloperGallery}
                onChange={(showDeveloperGallery) => patchSite({ showDeveloperGallery })}
                hint="Adds a scrolling gallery of other Halcyon listings (Halcyon listings only)."
              />
            </SectionPanel>

            <SectionPanel id="ps-contact" title="Contact & Legal" note="The contact section always shows.">
              <div className="pg-le-field">
                <span className="pg-le-label">Listing agents</span>
                <p className="pg-le-hint">Leave all unticked to show every agent.</p>
                {agents.map((agent) => {
                  const selected = site.agents.some((a) => a.agentId === agent._id)
                  return (
                    <Toggle
                      key={agent._id}
                      id={`agent-${agent._id}`}
                      label={agent.name}
                      checked={selected}
                      onChange={(on) =>
                        patchSite({
                          agents: on
                            ? [...site.agents, { _key: newKey(), agentId: agent._id }]
                            : site.agents.filter((a) => a.agentId !== agent._id),
                        })
                      }
                    />
                  )
                })}
                {site.agents.length > 1 && (
                  <p className="pg-le-hint">Order on the page: {site.agents.map((a) => agentName(a.agentId)).join(', ')}</p>
                )}
              </div>
              <TextAreaField
                id="legalDisclaimer"
                label="Legal disclaimer"
                rows={4}
                hint="Leave empty to use the standard disclaimer."
                value={site.legalDisclaimer}
                onChange={(legalDisclaimer) => patchSite({ legalDisclaimer })}
              />
            </SectionPanel>

            <SectionPanel id="ps-brochure" title="Brochure Flip Book" toggles={[visibility('brochure')]}>
              <p className="pg-le-hint">
                Shown at /properties/{values.slug || '<slug>'}/brochure when the property website is enabled. Without pages, the
                Brochure URL above is linked instead. Hiding the brochure link hides both.
              </p>
              <ImageListField
                id="brochure-pages"
                label="Pages"
                hint="Page images in order. Each page needs alt text."
                images={values.brochure.pages}
                onChange={(pages) => patchBrochure({ pages })}
                onError={showError}
                altRequired
                addLabel="Upload pages"
              />
              <PdfField
                id="brochure-pdf"
                label="PDF download"
                hint="Required when the brochure has pages. Up to 4MB here; upload larger PDFs in Sanity Studio."
                value={values.brochure.pdf}
                onChange={(pdf) => patchBrochure({ pdf })}
                onError={showError}
              />
              <TextAreaField
                id="brochure-description"
                label="Description"
                hint="Optional intro shown above the flip book."
                value={values.brochure.description}
                onChange={(description) => patchBrochure({ description })}
              />
            </SectionPanel>
          </fieldset>

          {/* -------------------------------------------------------------- Save bar */}
          <div className="pg-le-savebar">
            <div className="pg-le-savebar-msg" role="status" aria-live="polite">
              {message && (
                <div className={message.type === 'error' ? 'pg-le-error-text' : 'pg-le-success-text'}>
                  {message.text}
                  {message.details && (
                    <ul className="pg-le-error-list">
                      {message.details.map((d) => (
                        <li key={d}>{d}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {!message && dirty && <span className="pg-le-muted">Unsaved changes</span>}
            </div>
            <button type="submit" className="pg-contact-submit" disabled={pending || !dirty}>
              {pending ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        </form>
      </div>
      <ListingInterviewPanel listingId={docId} values={values} onApply={applySuggestion} />
    </div>
  )
}

// -----------------------------------------------------------------------------
// Repeating groups
// -----------------------------------------------------------------------------

function ResidenceTypesField({ rows, onChange }: { rows: ResidenceTypeRow[]; onChange: (rows: ResidenceTypeRow[]) => void }) {
  return (
    <div className="pg-le-field">
      <span className="pg-le-label">Residence types</span>
      <ol className="pg-le-rows">
        {rows.map((row, i) => (
          <li key={row._key} className="pg-le-rowcard">
            <div className="pg-le-grid">
              <TextField id={`rt-${row._key}-name`} label="Name" value={row.name} onChange={(name) => onChange(replaceAt(rows, i, { ...row, name }))} invalid={row.name.trim() === ''} />
              <TextField
                id={`rt-${row._key}-summary`}
                label="Units / beds / baths line"
                value={row.summary}
                onChange={(summary) => onChange(replaceAt(rows, i, { ...row, summary }))}
              />
            </div>
            <LinesField id={`rt-${row._key}-highlights`} label="Highlights" rows={4} values={row.highlights} onChange={(highlights) => onChange(replaceAt(rows, i, { ...row, highlights }))} />
            <RowControls
              index={i}
              count={rows.length}
              noun={`residence type ${i + 1}`}
              onMove={(d) => onChange(moveItem(rows, i, d))}
              onRemove={() => onChange(removeAt(rows, i))}
            />
          </li>
        ))}
      </ol>
      <div>
        <button type="button" className="pg-le-btn" onClick={() => onChange([...rows, { _key: newKey(), name: '', summary: '', highlights: [] }])}>
          Add residence type
        </button>
      </div>
    </div>
  )
}

function FeatureGroupsField({ rows, onChange }: { rows: FeatureGroupRow[]; onChange: (rows: FeatureGroupRow[]) => void }) {
  return (
    <div className="pg-le-field">
      <span className="pg-le-label">Feature groups</span>
      <ol className="pg-le-rows">
        {rows.map((row, i) => (
          <li key={row._key} className="pg-le-rowcard">
            <TextField id={`fg-${row._key}-title`} label="Title" value={row.title} onChange={(title) => onChange(replaceAt(rows, i, { ...row, title }))} invalid={row.title.trim() === ''} />
            <LinesField id={`fg-${row._key}-items`} label="Items" rows={6} values={row.items} onChange={(items) => onChange(replaceAt(rows, i, { ...row, items }))} />
            <RowControls
              index={i}
              count={rows.length}
              noun={`feature group ${i + 1}`}
              onMove={(d) => onChange(moveItem(rows, i, d))}
              onRemove={() => onChange(removeAt(rows, i))}
            />
          </li>
        ))}
      </ol>
      <div>
        <button type="button" className="pg-le-btn" onClick={() => onChange([...rows, { _key: newKey(), title: '', items: [] }])}>
          Add feature group
        </button>
      </div>
    </div>
  )
}

function LegendGroupsField({ rows, onChange }: { rows: LegendGroupRow[]; onChange: (rows: LegendGroupRow[]) => void }) {
  return (
    <div className="pg-le-field">
      <span className="pg-le-label">Map legend</span>
      <p className="pg-le-hint">Places are numbered in order across all groups, matching the map markers.</p>
      <ol className="pg-le-rows">
        {rows.map((row, i) => (
          <li key={row._key} className="pg-le-rowcard">
            <div className="pg-le-grid">
              <TextField id={`lg-${row._key}-title`} label="Title" value={row.title} onChange={(title) => onChange(replaceAt(rows, i, { ...row, title }))} invalid={row.title.trim() === ''} />
              <Field id={`lg-${row._key}-color`} label="Marker color">
                <select
                  id={`lg-${row._key}-color`}
                  className="pg-contact-input"
                  value={row.color}
                  onChange={(e) => onChange(replaceAt(rows, i, { ...row, color: LEGEND_COLORS.find((c) => c === e.target.value) ?? '' }))}
                >
                  <option value="">Default (gold)</option>
                  {LEGEND_COLORS.map((c) => (
                    <option key={c} value={c}>
                      {c[0].toUpperCase() + c.slice(1)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <LinesField id={`lg-${row._key}-places`} label="Places" rows={5} values={row.places} onChange={(places) => onChange(replaceAt(rows, i, { ...row, places }))} />
            <RowControls
              index={i}
              count={rows.length}
              noun={`legend group ${i + 1}`}
              onMove={(d) => onChange(moveItem(rows, i, d))}
              onRemove={() => onChange(removeAt(rows, i))}
            />
          </li>
        ))}
      </ol>
      <div>
        <button type="button" className="pg-le-btn" onClick={() => onChange([...rows, { _key: newKey(), title: '', color: 'gold', places: [] }])}>
          Add legend group
        </button>
      </div>
    </div>
  )
}
