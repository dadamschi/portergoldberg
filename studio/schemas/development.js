import { defineType, defineField, defineArrayMember } from "sanity";
import { StackIcon } from "@sanity/icons";
import { hubspotIdField } from "../lib/hubspot-id";
import { photoMember } from "../lib/photos";
import { synced, aiWritten, imported } from "../lib/sync-notes";
import { RESIDENCE_TYPES } from "./listing";

/** A value with its label, e.g. 8 · boutique residences. */
function labeledValue(name, title) {
  return defineArrayMember({
    name,
    title,
    type: "object",
    fields: [
      defineField({ name: "value", type: "string", validation: (rule) => rule.required() }),
      defineField({ name: "label", type: "string", validation: (rule) => rule.required() }),
    ],
    preview: { select: { title: "value", subtitle: "label" } },
  });
}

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
    { name: "brochure", title: "Brochure" },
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
      // Exactly the approved description (lib/ai writes it; 6 to 12 words, title case).
      description: aiWritten(),
      validation: (rule) => rule.max(100).warning("Keep the headline to about 6 to 12 words"),
    }),
    defineField({
      name: "architectureNarrative",
      title: "Architecture & Construction Narrative",
      type: "text",
      rows: 8,
      group: "copy",
      description: aiWritten("Shared by every unit. Paragraphs are separated by a blank line."),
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
      description: aiWritten("Finish highlights grouped by room or area."),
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
      description: aiWritten("Building-level framing. Units add their own SEO on top of this."),
    }),
    // === Brochure import (tools/import-brochure.ts) ===
    // Copied word for word from the developer's brochure PDF. All optional; the page falls back to the
    // fields above when these are empty.
    defineField({
      name: "deliveryLabel",
      title: "Delivery (as printed)",
      type: "string",
      group: "brochure",
      description: imported("e.g. Spring 2027. Shown instead of the estimated delivery date."),
    }),
    defineField({
      name: "heroFacts",
      title: "Hero Facts",
      type: "array",
      group: "brochure",
      description: imported("The facts row under the cover photo, e.g. 8 · boutique residences."),
      of: [labeledValue("heroFact", "Hero Fact")],
      validation: (rule) => rule.max(6),
    }),
    defineField({
      name: "atAGlance",
      title: "At a Glance",
      type: "array",
      group: "brochure",
      description: imported("Label and value rows of the At a Glance box."),
      of: [labeledValue("glanceRow", "At a Glance Row")],
    }),
    defineField({
      name: "pricingNote",
      title: "Pricing Note",
      type: "string",
      group: "brochure",
      description: imported("e.g. Pricing, square footage and availability on request."),
    }),
    defineField({
      name: "residenceTypes",
      title: "Residence Types",
      type: "array",
      group: "brochure",
      description: imported("One box per residence type. Units are matched by their Residence Type field."),
      of: [
        defineArrayMember({
          name: "residenceTypeInfo",
          title: "Residence Type",
          type: "object",
          fields: [
            defineField({
              name: "type",
              type: "string",
              options: { list: RESIDENCE_TYPES, layout: "radio", direction: "horizontal" },
              validation: (rule) => rule.required(),
            }),
            defineField({
              name: "summary",
              type: "string",
              description: "e.g. Units 1N & 1S · 3 bedrooms · 3.5 baths · two levels with private entrances",
            }),
            defineField({
              name: "note",
              type: "text",
              rows: 2,
              description: "e.g. Both duplexes include a 26′ × 9′ front terrace and a 35′ × 18′ garage roof deck.",
            }),
          ],
          preview: { select: { title: "type", subtitle: "summary" } },
        }),
      ],
    }),
    defineField({
      name: "interiorHighlights",
      title: "Interior Highlights",
      type: "array",
      group: "brochure",
      description: imported("Short blurbs shown above the gallery, e.g. Kitchens, Living, Baths."),
      of: [
        defineArrayMember({
          name: "interiorHighlight",
          title: "Interior Highlight",
          type: "object",
          fields: [
            defineField({ name: "title", type: "string", validation: (rule) => rule.required() }),
            defineField({ name: "text", type: "text", rows: 2, validation: (rule) => rule.required() }),
          ],
          preview: { select: { title: "title", subtitle: "text" } },
        }),
      ],
    }),
    defineField({
      name: "galleryNote",
      title: "Gallery Note",
      type: "string",
      group: "brochure",
      description: imported("e.g. Renderings are artist’s impressions."),
    }),
    defineField({
      name: "neighborhoodHeading",
      title: "Neighborhood Heading",
      type: "string",
      group: "brochure",
      description: imported("e.g. Lincoln Park, At Your Door"),
    }),
    defineField({
      name: "neighborhoodIntro",
      title: "Neighborhood Intro",
      type: "text",
      rows: 3,
      group: "brochure",
      description: imported(),
    }),
    defineField({
      name: "neighborhoodMap",
      title: "Neighborhood Map",
      type: "image",
      group: "brochure",
      description: imported("Numbered map; the legend below lists the numbers."),
      fields: [defineField({ name: "alt", title: "Alt Text", type: "string" })],
    }),
    defineField({
      name: "mapCredit",
      title: "Map Credit",
      type: "string",
      group: "brochure",
      description: imported("e.g. Map data © OpenStreetMap contributors"),
    }),
    defineField({
      name: "mapLegend",
      title: "Map Legend",
      type: "array",
      group: "brochure",
      description: imported("Legend groups (Dining, Schools...) with the numbered places on the map."),
      of: [
        defineArrayMember({
          name: "mapLegendGroup",
          title: "Legend Group",
          type: "object",
          fields: [
            defineField({ name: "title", type: "string", validation: (rule) => rule.required() }),
            defineField({
              name: "places",
              type: "array",
              of: [
                defineArrayMember({
                  name: "mapPlace",
                  title: "Place",
                  type: "object",
                  fields: [
                    defineField({ name: "number", type: "number", validation: (rule) => rule.required().integer().positive() }),
                    defineField({ name: "name", type: "string", validation: (rule) => rule.required() }),
                  ],
                  preview: {
                    select: { number: "number", name: "name" },
                    prepare: ({ number, name }) => ({ title: `${number}. ${name}` }),
                  },
                }),
              ],
            }),
          ],
          preview: { select: { title: "title" } },
        }),
      ],
    }),
    defineField({
      name: "developerAbout",
      title: "About the Developer",
      type: "text",
      rows: 6,
      group: "brochure",
      description: imported("Paragraphs are separated by a blank line. Shown instead of the Halcyon page intro."),
    }),
    defineField({
      name: "developerStats",
      title: "Developer Stats",
      type: "array",
      group: "brochure",
      description: imported("e.g. 110+ · developments completed"),
      of: [labeledValue("developerStat", "Developer Stat")],
      validation: (rule) => rule.max(6),
    }),
    defineField({
      name: "listingAgents",
      title: "Listing Agents",
      type: "array",
      group: "brochure",
      description: imported("The agents the brochure lists. Empty shows every agent."),
      of: [defineArrayMember({ type: "reference", to: [{ type: "agent" }] })],
    }),
    defineField({
      name: "disclaimer",
      type: "text",
      rows: 4,
      group: "brochure",
      description: imported("Legal text at the end of the page. Empty shows the standard disclaimer."),
    }),
    defineField({
      name: "brochureImport",
      title: "Last Brochure Import",
      type: "object",
      group: "brochure",
      readOnly: true,
      description: "Written by tools/import-brochure.ts.",
      fields: [
        defineField({ name: "fileName", type: "string" }),
        defineField({ name: "sha256", title: "SHA-256", type: "string" }),
        defineField({ name: "model", type: "string" }),
        defineField({ name: "importedAt", type: "datetime" }),
      ],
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
