/**
 * Field descriptions for data the brochure import writes (the Property Import tool at
 * /client/property-import, or tools/import-brochure.ts). Fields stay editable so a developer can
 * make an emergency fix, but the next import overwrites the edit.
 */
const IMPORTED = "Imported from the brochure PDF. The next import overwrites Studio edits.";
const IMPORTED_ON_UNITS =
  "On development units this is imported from the brochure PDF, and the next import overwrites Studio edits.";

const withHint = (note, hint) => (hint ? `${note} ${hint}` : note);

/** Development field the brochure import writes. */
export const imported = (hint) => withHint(IMPORTED, hint);

/** Listing field the brochure import writes on development units only. */
export const importedOnUnits = (hint) => withHint(IMPORTED_ON_UNITS, hint);
