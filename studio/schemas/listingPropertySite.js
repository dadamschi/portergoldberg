import { defineField, defineArrayMember } from "sanity";

/**
 * Per-listing property website (/properties/<slug>).
 * Every section is optional: the page only renders sections that have content.
 */

const slugifyAddress = (input) =>
  input
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96);

export const listingSlugField = defineField({
  name: "slug",
  title: "Slug",
  type: "slug",
  group: "propertySite",
  description: "URL for the property website: /properties/<slug>. Generate from the address.",
  options: { source: "address", maxLength: 96, slugify: slugifyAddress },
  validation: (rule) =>
    rule.custom((value, context) => {
      const enabled = context.document?.propertySite?.enabled;
      if (enabled && !value?.current) {
        return "A slug is required when the property website is enabled";
      }
      return true;
    }),
});

const imageWithAlt = (name, title, extraFields = [], description) =>
  defineField({
    name,
    title,
    type: "image",
    description,
    options: { hotspot: true },
    fields: [
      defineField({ name: "alt", title: "Alt Text", type: "string" }),
      ...extraFields,
    ],
  });

const labelValue = (name, title, labelTitle, valueTitle) =>
  defineField({
    name,
    title,
    type: "array",
    of: [
      defineArrayMember({
        type: "object",
        name: "labelValue",
        fields: [
          defineField({ name: "label", title: labelTitle, type: "string", validation: (r) => r.required() }),
          defineField({ name: "value", title: valueTitle, type: "string", validation: (r) => r.required() }),
        ],
        preview: { select: { title: "value", subtitle: "label" } },
      }),
    ],
  });

const paragraphs = (name, title, description) =>
  defineField({
    name,
    title,
    type: "array",
    description,
    of: [defineArrayMember({ type: "text", rows: 4 })],
  });

const stringList = (name, title, description) =>
  defineField({
    name,
    title,
    type: "array",
    description,
    of: [defineArrayMember({ type: "string" })],
  });

export const propertySiteField = defineField({
  name: "propertySite",
  title: "Property Website",
  type: "object",
  group: "propertySite",
  description: "Content for the listing's own property page. Leave a section empty to hide it.",
  options: { collapsible: true, collapsed: false },
  fieldsets: [
    { name: "hero", title: "Hero & Facts", options: { collapsible: true, collapsed: false } },
    { name: "intro", title: "Introduction & At a Glance", options: { collapsible: true, collapsed: true } },
    { name: "residences", title: "Residences & Floor Plans", options: { collapsible: true, collapsed: true } },
    { name: "features", title: "Features & Finishes", options: { collapsible: true, collapsed: true } },
    { name: "gallery", title: "Interior Gallery", options: { collapsible: true, collapsed: true } },
    { name: "location", title: "Neighborhood & Map", options: { collapsible: true, collapsed: true } },
    { name: "developer", title: "Developer", options: { collapsible: true, collapsed: true } },
    { name: "contact", title: "Contact, Brochure & Legal", options: { collapsible: true, collapsed: true } },
  ],
  fields: [
    defineField({
      name: "enabled",
      title: "Enable Property Website",
      type: "boolean",
      description: "Publishes /properties/<slug> and links to it from listing cards.",
      initialValue: false,
    }),

    // Hero
    {
      ...imageWithAlt(
        "heroImage",
        "Hero Image",
        [
          defineField({
            name: "label",
            title: "Image Label",
            type: "string",
            description: "Small tag shown on the image, e.g. \"Rendering\"",
          }),
        ],
        "Full-width image at the top. Falls back to the listing's Property Image."
      ),
      fieldset: "hero",
    },
    defineField({ name: "postalCode", title: "ZIP Code", type: "string", fieldset: "hero" }),
    defineField({
      name: "tagline",
      title: "Tagline",
      type: "string",
      fieldset: "hero",
      description: "One line under the address, e.g. \"Eight boutique three-bedroom residences\"",
    }),
    defineField({
      name: "deliveryDate",
      title: "Delivery Date",
      type: "string",
      fieldset: "hero",
      description: "e.g. \"Spring 2027\"",
    }),
    { ...labelValue("facts", "Hero Facts", "Label", "Value"), fieldset: "hero", description: "Short facts under the hero, e.g. 8 / boutique residences" },
    defineField({
      name: "seoDescription",
      title: "SEO Description",
      type: "text",
      rows: 3,
      fieldset: "hero",
      description: "Meta description for search and social sharing (about 150 characters)",
      validation: (r) => r.max(200).warning("Keep under 200 characters"),
    }),

    // Intro
    defineField({ name: "introHeading", title: "Intro Heading", type: "string", fieldset: "intro" }),
    { ...paragraphs("introParagraphs", "Intro Paragraphs", "The first paragraph is styled as a lead."), fieldset: "intro" },
    { ...labelValue("glance", "At a Glance", "Label", "Value"), fieldset: "intro" },

    // Residences
    defineField({ name: "residencesHeading", title: "Residences Heading", type: "string", fieldset: "residences" }),
    defineField({ name: "residencesIntro", title: "Residences Intro", type: "text", rows: 2, fieldset: "residences" }),
    defineField({
      name: "residenceTypes",
      title: "Residence Types",
      type: "array",
      fieldset: "residences",
      of: [
        defineArrayMember({
          type: "object",
          name: "residenceType",
          fields: [
            defineField({ name: "name", title: "Name", type: "string", validation: (r) => r.required() }),
            defineField({ name: "summary", title: "Units / Beds / Baths Line", type: "string" }),
            stringList("highlights", "Highlights"),
          ],
          preview: { select: { title: "name", subtitle: "summary" } },
        }),
      ],
    }),
    defineField({
      name: "units",
      title: "Units",
      type: "array",
      fieldset: "residences",
      description: "Each unit gets a tab in the floor plan viewer.",
      of: [
        defineArrayMember({
          type: "object",
          name: "propertyUnit",
          fields: [
            defineField({ name: "name", title: "Unit Name", type: "string", description: "e.g. 1N", validation: (r) => r.required() }),
            defineField({ name: "residenceType", title: "Residence Type", type: "string", description: "e.g. Duplex Residence" }),
            defineField({ name: "summary", title: "Summary", type: "string", description: "e.g. 3 bed · 3.5 bath · two levels" }),
            imageWithAlt("floorPlan", "Floor Plan"),
            defineField({
              name: "dimensions",
              title: "Room Dimensions",
              type: "array",
              of: [
                defineArrayMember({
                  type: "object",
                  name: "roomDimension",
                  fields: [
                    defineField({ name: "room", title: "Room", type: "string", validation: (r) => r.required() }),
                    defineField({ name: "size", title: "Size", type: "string", validation: (r) => r.required() }),
                  ],
                  preview: { select: { title: "room", subtitle: "size" } },
                }),
              ],
            }),
          ],
          preview: {
            select: { name: "name", type: "residenceType", media: "floorPlan" },
            prepare: ({ name, type, media }) => ({ title: `Unit ${name}`, subtitle: type, media }),
          },
        }),
      ],
    }),
    defineField({
      name: "floorPlanNote",
      title: "Floor Plan Note",
      type: "string",
      fieldset: "residences",
      description: "Small print under the floor plan",
    }),

    // Features
    defineField({
      name: "featureGroups",
      title: "Feature Groups",
      type: "array",
      fieldset: "features",
      of: [
        defineArrayMember({
          type: "object",
          name: "featureGroup",
          fields: [
            defineField({ name: "title", title: "Title", type: "string", validation: (r) => r.required() }),
            stringList("items", "Items"),
          ],
          preview: { select: { title: "title" } },
        }),
      ],
    }),

    // Gallery
    defineField({ name: "galleryHeading", title: "Gallery Heading", type: "string", fieldset: "gallery" }),
    defineField({ name: "galleryIntro", title: "Gallery Intro", type: "text", rows: 2, fieldset: "gallery" }),
    defineField({
      name: "gallery",
      title: "Gallery Images",
      type: "array",
      fieldset: "gallery",
      description: "Portrait images take one third of a row, landscape images two thirds.",
      options: { layout: "grid" },
      of: [
        defineArrayMember({
          type: "image",
          options: { hotspot: true },
          fields: [
            defineField({ name: "alt", title: "Alt Text", type: "string" }),
            defineField({ name: "caption", title: "Caption", type: "string" }),
          ],
        }),
      ],
    }),
    defineField({ name: "galleryNote", title: "Gallery Note", type: "string", fieldset: "gallery" }),

    // Location
    defineField({ name: "locationHeading", title: "Location Heading", type: "string", fieldset: "location" }),
    defineField({ name: "locationIntro", title: "Location Intro", type: "text", rows: 2, fieldset: "location" }),
    {
      ...imageWithAlt("mapImage", "Neighborhood Map", [
        defineField({ name: "credit", title: "Credit", type: "string", description: "e.g. Map data © OpenStreetMap contributors" }),
      ]),
      fieldset: "location",
    },
    defineField({
      name: "legendGroups",
      title: "Map Legend",
      type: "array",
      fieldset: "location",
      description: "Places are numbered in order across all groups, matching the map markers.",
      of: [
        defineArrayMember({
          type: "object",
          name: "legendGroup",
          fields: [
            defineField({ name: "title", title: "Title", type: "string", validation: (r) => r.required() }),
            defineField({
              name: "color",
              title: "Marker Color",
              type: "string",
              options: {
                list: [
                  { title: "Gold", value: "gold" },
                  { title: "Navy", value: "navy" },
                  { title: "Green", value: "green" },
                ],
                layout: "radio",
                direction: "horizontal",
              },
              initialValue: "gold",
            }),
            stringList("places", "Places"),
          ],
          preview: { select: { title: "title", subtitle: "color" } },
        }),
      ],
    }),

    // Developer
    defineField({ name: "developerName", title: "Developer Name", type: "string", fieldset: "developer" }),
    { ...paragraphs("developerBio", "Developer Bio"), fieldset: "developer" },
    defineField({ name: "developerQuote", title: "Quote", type: "text", rows: 3, fieldset: "developer" }),
    defineField({ name: "developerQuoteAttribution", title: "Quote Attribution", type: "string", fieldset: "developer" }),
    defineField({
      name: "showDeveloperGallery",
      title: "Show Other Halcyon Projects",
      type: "boolean",
      fieldset: "developer",
      description: "Adds a scrolling gallery of other Halcyon listings (uses their Property Images).",
      initialValue: false,
    }),

    // Contact
    defineField({
      name: "agents",
      title: "Listing Agents",
      type: "array",
      fieldset: "contact",
      description: "Leave empty to show all agents.",
      of: [defineArrayMember({ type: "reference", to: [{ type: "agent" }] })],
    }),
    defineField({
      name: "legalDisclaimer",
      title: "Legal Disclaimer",
      type: "text",
      rows: 4,
      fieldset: "contact",
      description: "Leave empty to use the standard disclaimer.",
    }),
  ],
});

/**
 * The listing's own brochure flip book (pages + PDF), shown at /properties/<slug>/brochure.
 * General-purpose books (Buyer's Book, Plan of Action) stay as separate `flipbook` documents.
 */
export const listingBrochureField = defineField({
  name: "brochure",
  title: "Brochure Flip Book",
  type: "object",
  group: "brochure",
  description: "Upload the brochure as page images (in order) plus the PDF. Shown at /properties/<slug>/brochure when the property website is enabled.",
  options: { collapsible: true, collapsed: false },
  fields: [
    defineField({
      name: "pages",
      title: "Pages",
      type: "array",
      options: { layout: "grid" },
      of: [
        defineArrayMember({
          type: "image",
          options: { hotspot: true },
          fields: [
            defineField({
              name: "alt",
              title: "Alt Text",
              type: "string",
              validation: (rule) => rule.required(),
            }),
          ],
          preview: {
            select: { alt: "alt", media: "asset" },
            prepare({ alt, media }) {
              return { title: alt || "No alt text", media };
            },
          },
        }),
      ],
    }),
    defineField({
      name: "pdfFile",
      title: "PDF Download",
      type: "file",
      options: { accept: "application/pdf" },
      validation: (rule) =>
        rule.custom((value, context) => {
          const pages = context.parent?.pages;
          if (pages?.length && !value?.asset) return "Add the PDF when the brochure has pages";
          return true;
        }),
    }),
    defineField({
      name: "description",
      title: "Description",
      type: "text",
      rows: 3,
      description: "Optional intro shown above the flip book.",
    }),
  ],
});
