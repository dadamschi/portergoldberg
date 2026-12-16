/**
 * Field descriptions for data the HubSpot sync owns. HubSpot is the only editing surface:
 * Studio is for developer review and emergency fixes, and the next sync overwrites Studio edits.
 * Fields stay editable on purpose so an emergency fix is still possible.
 */
const SYNCED = "Synced from HubSpot. Edit it there.";
const AI_WRITTEN = "AI-generated from HubSpot inputs. Change it with revision notes in HubSpot.";
const SYNCED_IF_LINKED = "On listings with a HubSpot Record ID this is synced from HubSpot. Edit it there.";
const HUBSPOT_COPY = (field) =>
  `Mirrors the HubSpot Website Copy field "${field}". Edit it there: the next sync copies HubSpot over this. ` +
  "The AI only fills that field when it is empty.";

const withHint = (note, hint) => (hint ? `${note} ${hint}` : note);

/** Field copied from a HubSpot property, attachment or association. */
export const synced = (hint) => withHint(SYNCED, hint);

/** Field the AI draft writes (copy, rooms, SEO, processed media). */
export const aiWritten = (hint) => withHint(AI_WRITTEN, hint);

/** Website Copy mirrored from HubSpot (lib/ai/copy-fields.ts): agents write it, or the AI fills it when empty. */
export const hubspotCopy = (field, hint) => withHint(HUBSPOT_COPY(field), hint);

/** Pre-pipeline listing field that the sync also owns once a listing is linked to HubSpot. */
export const syncedIfLinked = (hint) => withHint(SYNCED_IF_LINKED, hint);
