/**
 * `ai_sync_notes` text per HubSpot record: plain text for a HubSpot textarea, replaced on every run,
 * kept under ~4,000 characters. Written for the agents (Lauren, Samantha): what was built, what to check.
 */

import type { RoomCorrection } from './floorplan/corrections'
import type { RoomLevel } from '../../types'
import type { UsageTotals } from './gateway'

export const MAX_NOTES_CHARS = 4000

export type RecordNoteInput = {
  heading: string
  lines: string[]
  warnings: string[]
}

export type RunNoteInput = {
  generatedAt: Date
  dataset: string
  dryRun: boolean
  transactionId: string | null
  usage: UsageTotals
}

export function roomsLine(
  rooms: number,
  levels: RoomLevel[],
  hasRoofDeck: boolean,
  source: 'floorplan' | 'override'
): string {
  const levelText = levels.length > 0 ? `${levels.length} interior level${levels.length === 1 ? '' : 's'} (${levels.join(', ')})` : 'no interior level'
  const where = `on ${levelText}${hasRoofDeck ? ' + roof deck' : ''}`
  if (source === 'override') {
    return `Rooms taken from Rooms Override (${rooms} rooms) ${where}; the floor plan was not read and revision-note size changes do not apply.`
  }
  return `Floor plan: ${rooms} rooms ${where}.`
}

export function correctionsLine(diff: RoomCorrection[]): string | null {
  if (diff.length === 0) return null
  return `Sizes corrected from revision notes: ${diff.map((change) => `${change.room} ${change.from} → ${change.to}`).join('; ')}.`
}

function runLine(run: RunNoteInput): string {
  const when = run.generatedAt.toISOString().replace('T', ' ').slice(0, 16)
  const mode = run.dryRun ? 'DRY RUN (nothing saved)' : 'draft saved'
  const calls = `${run.usage.modelCalls} AI call${run.usage.modelCalls === 1 ? '' : 's'}, ${run.usage.cachedAnswers} reused`
  return `AI draft ${when} UTC · ${mode} · dataset ${run.dataset} · ${calls}`
}

function truncate(text: string): string {
  if (text.length <= MAX_NOTES_CHARS) return text
  const marker = '\n… (truncated; full details in the sync log)'
  return text.slice(0, MAX_NOTES_CHARS - marker.length).replace(/\n[^\n]*$/, '') + marker
}

export function renderNotes(run: RunNoteInput, sections: RecordNoteInput[]): string {
  const parts = [runLine(run)]
  for (const section of sections) {
    const body = [section.heading, ...section.lines.map((line) => `  ${line}`)]
    if (section.warnings.length > 0) body.push(...section.warnings.map((warning) => `  ! ${warning}`))
    parts.push(body.join('\n'))
  }
  return truncate(parts.join('\n\n'))
}
