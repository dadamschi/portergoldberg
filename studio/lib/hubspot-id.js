import { defineField, getPublishedId } from "sanity";
import { synced } from "./sync-notes";

/**
 * `hubspotId` joins a Sanity document to its HubSpot record: a Listing (`0-420`) for `listing`,
 * a Project for `development`. The sync writes it. It is editable (not readOnly) so a developer
 * can relink a record in an emergency, but it must be unique per document type.
 */
export function hubspotIdField(typeName, recordLabel, overrides = {}) {
  return defineField({
    name: "hubspotId",
    title: "HubSpot Record ID",
    type: "string",
    description: synced(`The HubSpot ${recordLabel} record ID. Changing it relinks this document.`),
    validation: (rule) =>
      rule.custom(async (value, context) => {
        if (value === undefined) return true;
        if (!/^\d+$/.test(value)) return "HubSpot record IDs are numeric";

        const documentId = context.document?._id;
        if (!documentId) {
          throw new Error("hubspotId validation ran without a document _id");
        }
        const id = getPublishedId(documentId);
        const client = context.getClient({ apiVersion: "2024-01-01" });
        const duplicates = await client.fetch(
          `count(*[_type == $type && hubspotId == $value && !(_id in [$id, "drafts." + $id]) && !(_id in path("versions.**"))])`,
          { type: typeName, value, id }
        );
        return duplicates === 0 ? true : `Another ${typeName} already uses HubSpot ID ${value}`;
      }),
    ...overrides,
  });
}
