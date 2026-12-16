import { defineType, defineField, defineArrayMember } from "sanity";
import { StackIcon } from "@sanity/icons";
import { hubspotIdField } from "../lib/hubspot-id";
import { photoMember } from "../lib/photos";
import { synced, hubspotCopy } from "../lib/sync-notes";

const PROJECT_TYPES = [
  { title: "New Construction", value: "newConstruction" },
  { title: "Gut Rehab", value: "gutRehab" },
  { title: "Teardown", value: "teardown" },
];

/**
 * A 4 to 10 unit building (HubSpot Project, renamed Developments). It owns the shared building
 * data. Each unit is a `listing` with listingType "developmentUnit" whose `parentDevelopment`
 * points here, so editing this copy once updates every unit.
 * HubSpot is the source of truth: every field here is owned by the sync, and Studio edits are
 * overwritten by the next sync. Studio is for developer review and emergency fixes.
 */
export const development = defineType({
  name: "development",
  title: "Development",
  type: "document",
  icon: StackIcon,
  groups: [
    { name: "building", title: "Building", default: true },
    { name: "copy", title: "Copy" },
    { name: "media", title: "Media" },
    { name: "seo", title: "SEO" },
    { name: "hubspot", title: "HubSpot" },
  ],
  fields: [
    defineField({
      name: "name",
      title: "Building Name",
      type: "string",
      group: "building",
      description: synced("e.g. The Burling Residences, or the street address if the building has no name."),
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "slug",
      type: "slug",
      group: "building",
      description: synced("Set by the sync from the building name. Changing it changes the page URL."),
      options: { source: "name", maxLength: 96 },
    }),
    defineField({
      name: "address",
      type: "string",
      group: "building",
      description: synced("Building street address, e.g. 1658 N. Burling."),
    }),
    defineField({
      name: "neighborhood",
      type: "string",
      group: "building",
      description: synced(),
    }),
    defineField({
      name: "city",
      type: "string",
      group: "building",
      description: synced(),
      initialValue: "Chicago",
    }),
    defineField({
      name: "developer",
      type: "string",
      group: "building",
      description: synced("From the Project's associated company, e.g. Halcyon Development."),
    }),
    defineField({
      name: "isHalcyonProject",
      title: "Halcyon Project",
      type: "boolean",
      group: "building",
      description: "Synced from HubSpot: the Project's company is Halcyon Development",
    }),
    defineField({
      name: "projectType",
      type: "string",
      group: "building",
      description: synced(),
      options: { list: PROJECT_TYPES, layout: "radio", direction: "horizontal" },
    }),
    defineField({
      name: "totalUnits",
      type: "number",
      group: "building",
      description: synced("Developments are 4 to 10 unit buildings."),
      validation: (rule) => rule.integer().min(4).max(10),
    }),
    defineField({
      name: "unitsAvailable",
      type: "number",
      group: "building",
      description: synced(),
      validation: (rule) =>
        rule
          .integer()
          .min(0)
          .custom((value, context) => {
            const totalUnits = context.document?.totalUnits;
            if (value === undefined || typeof totalUnits !== "number") return true;
            return value <= totalUnits ? true : "Units available can't exceed total units";
          }),
    }),
    defineField({
      name: "estimatedDeliveryDate",
      type: "date",
      group: "building",
      description: synced(),
    }),
    defineField({
      name: "headline",
      type: "string",
      group: "copy",
      // Mirrors HubSpot web_headline (1 to 20 words; the AI writes 6 to 12 when the field is empty).
      description: hubspotCopy("Website Headline"),
      validation: (rule) => rule.max(100).warning("Keep the headline to about 6 to 12 words"),
    }),
    defineField({
      name: "architectureNarrative",
      title: "Architecture & Construction Narrative",
      type: "text",
      rows: 8,
      group: "copy",
      description: hubspotCopy("Website Building Description", "Shared by every unit. Paragraphs are separated by a blank line."),
    }),
    defineField({
      name: "sharedAmenities",
      type: "array",
      group: "copy",
      of: [defineArrayMember({ type: "string" })],
      description: synced("One amenity per item, e.g. Private roof deck."),
    }),
    defineField({
      name: "finishPackages",
      type: "array",
      group: "copy",
      description: hubspotCopy("Website Finishes", "Finish highlights grouped by room or area."),
      of: [
        defineArrayMember({
          name: "finishPackage",
          title: "Finish Package",
          type: "object",
          fields: [
            defineField({
              name: "title",
              type: "string",
              description: "e.g. Kitchen, Primary Bath, Throughout",
              validation: (rule) => rule.required(),
            }),
            defineField({
              name: "items",
              type: "array",
              of: [defineArrayMember({ type: "string" })],
            }),
          ],
          preview: {
            select: { title: "title", items: "items" },
            prepare({ title, items }) {
              const count = Array.isArray(items) ? items.length : 0;
              return { title, subtitle: `${count} item${count === 1 ? "" : "s"}` };
            },
          },
        }),
      ],
    }),
    defineField({
      name: "image",
      title: "Main Image",
      type: "image",
      group: "media",
      description: synced("From the HubSpot attachments or photo gallery."),
      options: { hotspot: true },
      fields: [
        defineField({
          name: "alt",
          title: "Alt Text",
          type: "string",
        }),
      ],
    }),
    defineField({
      name: "photos",
      title: "Exterior & Common-Area Photos",
      type: "array",
      group: "media",
      description: synced("From the HubSpot attachments or photo gallery. Alt text is AI-generated."),
      of: [photoMember()],
      options: { layout: "grid" },
    }),
    defineField({
      name: "brochureFile",
      title: "Brochure (PDF)",
      type: "file",
      group: "media",
      description: synced("From the HubSpot attachments."),
      options: { accept: "application/pdf" },
    }),
    defineField({
      name: "brochureUrl",
      title: "Brochure URL",
      type: "url",
      group: "media",
      description: synced("Link to a hosted brochure or flipbook."),
    }),
    defineField({
      name: "seo",
      title: "Base SEO",
      type: "seo",
      group: "seo",
      description: hubspotCopy("Website SEO Title / Website SEO Description", "Building-level framing. Units add their own SEO on top of this."),
    }),
    hubspotIdField("development", "Project", { group: "hubspot" }),
  ],
  preview: {
    select: {
      name: "name",
      address: "address",
      neighborhood: "neighborhood",
      totalUnits: "totalUnits",
      unitsAvailable: "unitsAvailable",
      projectType: "projectType",
      media: "image",
    },
    prepare({ name, address, neighborhood, totalUnits, unitsAvailable, projectType, media }) {
      const projectTypeTitle = PROJECT_TYPES.find((type) => type.value === projectType)?.title;
      const units =
        typeof totalUnits === "number"
          ? `${totalUnits} units${typeof unitsAvailable === "number" ? ` (${unitsAvailable} available)` : ""}`
          : "Units not set";
      return {
        title: name || address || "Untitled development",
        subtitle: [units, neighborhood, projectTypeTitle].filter(Boolean).join(" · "),
        media,
      };
    },
  },
  orderings: [
    {
      title: "Name (A-Z)",
      name: "nameAsc",
      by: [{ field: "name", direction: "asc" }],
    },
  ],
});
