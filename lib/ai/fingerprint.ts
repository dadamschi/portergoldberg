/**
 * Bundle fingerprints for the HubSpot "Website Out of Date" flag (user decision 2026-12-13).
 *
 * Contract between lib/ai (owner: implements these) and lib/listing-sync (consumer):
 * - At Generate, the sync engine stores `fingerprintBundle(input)` of the exact BuildInput it gave buildDrafts.
 * - Each scan recomputes it for Draft Ready / Published bundles and calls `compareFingerprints`. A non-empty
 *   `changed` list sets `website_out_of_date` and an AI Sync Notes block; Generate clears it.
 *
 * Everything here is pure: metadata only (never calls `AttachmentFile.load`), no AI, no network, no Sanity.
 *
 * What a fingerprint covers: every HubSpot input that Generate turns into the website draft (AI inputs and the
 * page facts Generate copies as-is), and which units are drafted. What it leaves out: the fields the sync
 * already copies by itself (price, MLS Number, Website Listing Status; a status change that adds or removes a
 * unit from the draft still counts, as that unit joining or leaving) and the fields the sync writes (website_status, ai_sync_notes, website_preview_url, live_website_url, sanity_id,
 * last_synced_at, website_out_of_date).
 */

import type { BuildInput } from './inputs'

export const FINGERPRINT_VERSION = 1

export type FingerprintPiece = {
  /**
   * Agent-facing name of what Generate produces from these inputs, e.g. "Building description",
   * "Unit #2 description", "Unit #2 floor plan reading", "Building photo captions", "Unit #2 page facts".
   */
  label: string
  /** True when Generate needs the AI for this piece (copy, floor plan reading, captions); false for page facts. */
  ai: boolean
  /**
   * Agent-facing input name → value as text, with HubSpot field labels, e.g.
   * { "Bedrooms (#2)": "2", "Floor plan (#2)": "plan.jpg, updated 2026-12-13 20:10", "Revision Notes": null }.
   * The same input name always has the same value in every piece that uses it.
   */
  inputs: Record<string, string | null>
  /** sha256 hex of `inputs` serialized with sorted keys. */
  hash: string
}

export type BundleFingerprint = {
  version: typeof FINGERPRINT_VERSION
  /**
   * Stable piece keys, e.g. "development-copy", "development-photos", "unit-copy:<listingId>",
   * "unit-floorplan:<listingId>", "unit-photos:<listingId>", "unit-facts:<listingId>", "listing-copy".
   */
  pieces: Record<string, FingerprintPiece>
}

export type FingerprintChange = {
  /**
   * Field-level changes, each input name once, in a stable order, e.g.
   * { label: "Bedrooms (#2)", before: "2", after: "3" }. A unit that joins or leaves the draft is one entry,
   * e.g. { label: "Unit #3", before: null, after: "added to the website draft" }. Empty = up to date.
   */
  changed: { label: string; before: string | null; after: string | null }[]
  /** Labels of the AI pieces Generate would redo, in a stable order. Empty when only page facts changed. */
  aiRedo: string[]
}

/** Pure. Metadata only: file ids, names and updatedAt, never file bytes. */
export function fingerprintBundle(input: BuildInput): BundleFingerprint {
  void input
  throw new Error('fingerprintBundle: not implemented yet (A4)')
}

/**
 * Pure. `'incomparable'` when the stored fingerprint has another `version` (the consumer then stores a new
 * baseline without flagging).
 */
export function compareFingerprints(stored: BundleFingerprint, current: BundleFingerprint): FingerprintChange | 'incomparable' {
  void stored
  void current
  throw new Error('compareFingerprints: not implemented yet (A4)')
}
