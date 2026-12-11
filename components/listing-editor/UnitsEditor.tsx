'use client'

import { useState } from 'react'
import { PROPERTY_UNIT_STATUSES, isPropertyUnitStatus } from '@/lib/property-sections'
import { emptyUnit, newKey, type EditorImage, type UnitRow } from '@/lib/listing-editor'
import {
  ImageField,
  ImageListField,
  RowControls,
  TextField,
  Toggle,
  moveItem,
  removeAt,
  replaceAt,
} from './fields'
import { FloorPlanReader } from './floor-plans/FloorPlanReader'
import { floorPlanSetKey } from '@/lib/floor-plans/reading'

/** A copy with fresh keys everywhere (images keep their assets). */
function duplicateUnit(unit: UnitRow): UnitRow {
  const rekey = (img: EditorImage): EditorImage => ({ ...img, _key: newKey() })
  return {
    ...unit,
    _key: newKey(),
    name: `${unit.name} copy`,
    floorPlan: unit.floorPlan ? rekey(unit.floorPlan) : null,
    floorPlans: unit.floorPlans.map(rekey),
    photos: unit.photos.map(rekey),
    dimensions: unit.dimensions.map((d) => ({ ...d, _key: newKey() })),
  }
}

function UnitEditor({
  listingId,
  unit,
  index,
  count,
  onChange,
  onMove,
  onRemove,
  onDuplicate,
  onError,
}: {
  listingId: string
  unit: UnitRow
  index: number
  count: number
  onChange: (unit: UnitRow) => void
  onMove: (delta: -1 | 1) => void
  onRemove: () => void
  onDuplicate: () => void
  onError: (message: string) => void
}) {
  const id = `unit-${unit._key}`
  const set = (patch: Partial<UnitRow>) => onChange({ ...unit, ...patch })
  // Floor plan uploads in flight; "Read floor plan" waits for them so it never reads the image being replaced.
  const [planUploads, setPlanUploads] = useState(0)
  const trackPlanUpload = (busy: boolean) => setPlanUploads((n) => Math.max(0, n + (busy ? 1 : -1)))
  // A new set of plan images starts the reader over (drops any reading of the old images).
  const planKey = floorPlanSetKey(unit)
  const title = unit.name ? `Unit ${unit.name}` : `Unit ${index + 1} (no name)`

  return (
    <li id={id} className={`pg-le-unit${unit.hidden ? ' pg-le-unit--hidden' : ''}`} data-testid="unit-row">
      <details>
        <summary>
          <span>{title}</span>
          {unit.residenceType && <span className="pg-le-muted">{unit.residenceType}</span>}
          {unit.status && <span className="pg-le-badge">{PROPERTY_UNIT_STATUSES.find((s) => s.value === unit.status)?.title}</span>}
          {unit.hidden && <span className="pg-le-badge pg-le-badge--warn">Hidden</span>}
        </summary>
        <div className="pg-le-panel-body">
          <Toggle
            id={`${id}-hidden`}
            label="Hide this unit on the property website"
            checked={unit.hidden}
            onChange={(hidden) => set({ hidden })}
            hint="The unit and its plans stay saved here."
          />
          <div className="pg-le-grid">
            <TextField id={`${id}-name`} label="Unit name" hint="e.g. 1N" value={unit.name} onChange={(name) => set({ name })} invalid={unit.name.trim() === ''} />
            <TextField
              id={`${id}-type`}
              label="Residence type"
              hint="e.g. Duplex Residence"
              value={unit.residenceType}
              onChange={(residenceType) => set({ residenceType })}
            />
          </div>
          <TextField
            id={`${id}-summary`}
            label="Summary"
            hint="Free text, e.g. 3 bed · 3.5 bath · two levels"
            value={unit.summary}
            onChange={(summary) => set({ summary })}
          />
          <div className="pg-le-field" role="radiogroup" aria-labelledby={`${id}-status-label`}>
            <span id={`${id}-status-label`} className="pg-le-label">
              Status
            </span>
            <div className="pg-le-row">
              {PROPERTY_UNIT_STATUSES.map((s) => (
                <label key={s.value} className="pg-le-toggle">
                  <input
                    type="radio"
                    name={`${id}-status`}
                    value={s.value}
                    checked={unit.status === s.value}
                    onChange={(e) => {
                      if (isPropertyUnitStatus(e.target.value)) set({ status: e.target.value })
                    }}
                  />
                  <span>{s.title}</span>
                </label>
              ))}
              {unit.status !== '' && (
                <button type="button" className="pg-le-btn pg-le-btn--sm" onClick={() => set({ status: '' })}>
                  Clear
                </button>
              )}
            </div>
          </div>
          <div className="pg-le-grid">
            <TextField id={`${id}-price`} label="Price" hint="Same style as the listing price" value={unit.price} onChange={(price) => set({ price })} />
            <TextField id={`${id}-level`} label="Level" hint="e.g. Floors 1–2" value={unit.level} onChange={(level) => set({ level })} />
            <TextField id={`${id}-beds`} label="Bedrooms" value={unit.beds} onChange={(beds) => set({ beds })} />
            <TextField id={`${id}-baths`} label="Bathrooms" value={unit.baths} onChange={(baths) => set({ baths })} />
            <TextField id={`${id}-int`} label="Interior sq ft" value={unit.interiorSqft} onChange={(interiorSqft) => set({ interiorSqft })} />
            <TextField id={`${id}-out`} label="Outdoor sq ft" value={unit.outdoorSqft} onChange={(outdoorSqft) => set({ outdoorSqft })} />
          </div>

          <ImageField
            id={`${id}-plan`}
            label="Floor plan"
            value={unit.floorPlan}
            onChange={(floorPlan) => set({ floorPlan })}
            onError={onError}
            onUploadingChange={trackPlanUpload}
          />
          <ImageListField
            id={`${id}-plans`}
            label="More floor plans"
            hint="Extra plans (e.g. each level), shown after the main floor plan."
            images={unit.floorPlans}
            onChange={(floorPlans) => set({ floorPlans })}
            onError={onError}
            onUploadingChange={trackPlanUpload}
            textInputs={[{ field: 'label', title: 'Label', hint: 'e.g. Lower level' }]}
            addLabel="Upload floor plans"
          />
          <ImageListField
            id={`${id}-photos`}
            label="Unit photos"
            images={unit.photos}
            onChange={(photos) => set({ photos })}
            onError={onError}
            textInputs={[{ field: 'caption', title: 'Caption' }]}
            addLabel="Upload photos"
          />

          <div className="pg-le-field">
            <span className="pg-le-label">Room dimensions</span>
            <FloorPlanReader key={planKey} listingId={listingId} unit={unit} uploading={planUploads > 0} onApply={onChange} />
            <ol className="pg-le-rows">
              {unit.dimensions.map((d, i) => (
                <li key={d._key} className="pg-le-rowcard">
                  <div className="pg-le-grid">
                    <TextField
                      id={`${id}-dim-${d._key}-room`}
                      label="Room"
                      value={d.room}
                      onChange={(room) => set({ dimensions: replaceAt(unit.dimensions, i, { ...d, room }) })}
                      invalid={d.room.trim() === ''}
                    />
                    <TextField
                      id={`${id}-dim-${d._key}-size`}
                      label="Size"
                      value={d.size}
                      onChange={(size) => set({ dimensions: replaceAt(unit.dimensions, i, { ...d, size }) })}
                      invalid={d.size.trim() === ''}
                    />
                  </div>
                  <RowControls
                    index={i}
                    count={unit.dimensions.length}
                    noun={`room ${i + 1}`}
                    onMove={(delta) => set({ dimensions: moveItem(unit.dimensions, i, delta) })}
                    onRemove={() => set({ dimensions: removeAt(unit.dimensions, i) })}
                  />
                </li>
              ))}
            </ol>
            <div>
              <button
                type="button"
                className="pg-le-btn pg-le-btn--sm"
                onClick={() => set({ dimensions: [...unit.dimensions, { _key: newKey(), room: '', size: '' }] })}
              >
                Add room
              </button>
            </div>
          </div>
        </div>
      </details>
      <RowControls index={index} count={count} noun={title} onMove={onMove} onRemove={onRemove}>
        <button type="button" className="pg-le-btn pg-le-btn--sm" onClick={onDuplicate} aria-label={`Duplicate ${title}`}>
          Duplicate
        </button>
      </RowControls>
    </li>
  )
}

export function UnitsEditor({
  listingId,
  units,
  onChange,
  onError,
}: {
  listingId: string
  units: UnitRow[]
  onChange: (units: UnitRow[]) => void
  onError: (message: string) => void
}) {
  return (
    <div className="pg-le-field">
      <span className="pg-le-label">
        Units <span className="pg-le-muted">({units.length})</span>
      </span>
      <p className="pg-le-hint">Each visible unit gets a tab in the floor plan viewer. Click a unit to edit it.</p>
      <ol className="pg-le-units">
        {units.map((unit, i) => (
          <UnitEditor
            key={unit._key}
            listingId={listingId}
            unit={unit}
            index={i}
            count={units.length}
            onChange={(next) => onChange(replaceAt(units, i, next))}
            onMove={(delta) => onChange(moveItem(units, i, delta))}
            onRemove={() => onChange(removeAt(units, i))}
            onDuplicate={() => onChange([...units.slice(0, i + 1), duplicateUnit(unit), ...units.slice(i + 1)])}
            onError={onError}
          />
        ))}
      </ol>
      <div>
        <button type="button" className="pg-le-btn" onClick={() => onChange([...units, emptyUnit()])}>
          Add unit
        </button>
      </div>
    </div>
  )
}
