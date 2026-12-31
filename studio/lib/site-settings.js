/**
 * The id of the one Site Settings document.
 *
 * Studio's Site Settings pane (../deskStructure.js) opens this id and the homepage query in the
 * Next app (HOME_PAGE_QUERY in ../../lib/queries.ts) reads this id, both from this constant, so
 * the pane always edits the document the site shows.
 *
 * It is the random id the document was first created with, in the production and staging
 * datasets alike. In a dataset without it, the pane creates the document under this id.
 * Moving it to a readable id means copying the document, deleting the old one and changing this
 * line, in that order.
 */
export const SITE_SETTINGS_DOCUMENT_ID = "a7441b1f-c226-42b6-ba4f-0e124da706e8"
