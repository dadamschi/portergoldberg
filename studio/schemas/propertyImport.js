import { defineType, defineField } from "sanity";

/**
 * Settings for the brochure import tool (/client/property-import): one per property, with a private
 * dotted _id (propertyImport.<slug>). Edited only in the tool, so every field is read-only here and the
 * type is left out of the Create menu and the desk.
 */
export const propertyImport = defineType({
  name: "propertyImport",
  title: "Property Import Settings",
  type: "document",
  readOnly: true,
  fields: [
    defineField({ name: "slug", title: "Web address", type: "string" }),
    defineField({
      name: "unitStatus",
      title: "Status for newly imported units",
      type: "string",
      options: {
        list: [
          { title: "Active", value: "active" },
          { title: "Coming Soon", value: "coming" },
          { title: "Under Contract", value: "underContract" },
          { title: "Sold", value: "sold" },
        ],
      },
    }),
    defineField({ name: "isHalcyonProject", title: "Halcyon project", type: "boolean" }),
    defineField({
      name: "corrections",
      title: "Copy corrections",
      type: "array",
      of: [
        {
          type: "object",
          name: "correction",
          fields: [
            defineField({ name: "from", title: "Replace", type: "string" }),
            defineField({ name: "to", title: "With", type: "string" }),
            defineField({ name: "skipWhenFollowedBy", title: "Skip when followed by", type: "array", of: [{ type: "string" }] }),
            defineField({ name: "reason", title: "Reason", type: "string" }),
          ],
          preview: { select: { title: "from", subtitle: "to" } },
        },
      ],
    }),
    defineField({
      name: "floorPlans",
      title: "Replaced floor plans",
      type: "array",
      description: "Unit floor plans replaced in the import tool. Every import uses these instead of the brochure images.",
      of: [
        {
          type: "object",
          name: "floorPlan",
          fields: [
            defineField({ name: "unitNumber", title: "Unit", type: "string" }),
            defineField({ name: "assetId", title: "Image asset", type: "string" }),
            defineField({ name: "previousAssetId", title: "Brochure plan asset", type: "string" }),
            defineField({ name: "fileName", title: "Uploaded file", type: "string" }),
            defineField({ name: "replacedAt", title: "Replaced", type: "datetime" }),
          ],
          preview: { select: { title: "unitNumber", subtitle: "fileName" } },
        },
      ],
    }),
    defineField({
      name: "unpublishedAt",
      title: "Taken off the website",
      type: "datetime",
      description: "Set when the whole property is taken off the website in the import tool. Approve & Publish clears it.",
    }),
    defineField({
      name: "unpublishedUnits",
      title: "Units kept off the website",
      type: "array",
      description: "Unit listing ids the import tool keeps off the website. Approve & Publish skips them until someone clicks Put back.",
      of: [{ type: "string" }],
    }),
    defineField({
      name: "extractionCache",
      title: "Last AI answer",
      type: "object",
      description: "Reused when the same PDFs are imported again.",
      fields: [
        defineField({ name: "key", type: "string" }),
        defineField({ name: "model", type: "string" }),
        defineField({ name: "json", type: "text" }),
        defineField({ name: "createdAt", type: "datetime" }),
      ],
    }),
  ],
  preview: { select: { title: "slug" } },
});
