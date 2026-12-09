import { defineField, defineArrayMember } from "sanity";

/**
 * Per-listing property website (/properties/<slug>).
 * Every section is optional: the page only renders sections that have content.
 * Sections listed in hiddenSections are hidden without deleting their content.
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

// Keep in sync with PROPERTY_HIDEABLE_SECTIONS in lib/property-sections.ts (the website validates these keys).
const HIDEABLE_SECTIONS = [
  { title: "Introduction & At a Glance", value: "overview" },
  { title: "Residences", value: "residences" },
  { title: "Floor Plans", value: "plans" },
  { title: "Features & Finishes", value: "features" },
  { title: "Interior Gallery", value: "design" },
  { title: "Neighborhood & Map", value: "location" },
  { title: "Developer", value: "developer" },
  { title: "Brochure link", value: "brochure" },
];

// Keep in sync with PROPERTY_UNIT_STATUSES in lib/property-sections.ts.
const UNIT_STATUSES = [
  { title: "Available", value: "available" },
  { title: "Coming soon", value: "coming" },
  { title: "Under contract", value: "underContract" },
  { title: "Sold", value: "sold" },
];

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
    defineField({
      name: "hiddenSections",
      title: "Hidden Sections",
      type: "array",
      description:
        "Tick a section to hide it from the property website (and its tab). Its content is kept, so unticking brings it back.",
      of: [defineArrayMember({ type: "string" })],
      options: { list: HIDEABLE_SECTIONS, layout: "grid" },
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
            defineField({
              name: "hidden",
              title: "Hide This Unit",
              type: "boolean",
              description: "Hides the unit from the property website without deleting it.",
              initialValue: false,
            }),
            defineField({
              name: "status",
              title: "Status",
              type: "string",
              options: { list: UNIT_STATUSES, layout: "radio", direction: "horizontal" },
            }),
            defineField({ name: "price", title: "Price", type: "string", description: "Same style as the listing price, e.g. 1495000" }),
            defineField({ name: "beds", title: "Bedrooms", type: "string", description: "e.g., 3, 3+" }),
            defineField({ name: "baths", title: "Bathrooms", type: "string", description: "e.g., 3, 3.5" }),
            defineField({ name: "interiorSqft", title: "Interior Sq Ft", type: "string", description: "e.g., 2,450" }),
            defineField({ name: "outdoorSqft", title: "Outdoor Sq Ft", type: "string", description: "e.g., 600" }),
            defineField({ name: "level", title: "Level", type: "string", description: "e.g. Floors 1–2" }),
            imageWithAlt("floorPlan", "Floor Plan"),
            defineField({
              name: "floorPlans",
              title: "More Floor Plans",
              type: "array",
              description: "Extra plans for this unit (e.g. each level), shown after the main floor plan.",
              of: [
                defineArrayMember({
                  type: "image",
                  options: { hotspot: true },
                  fields: [
                    defineField({ name: "alt", title: "Alt Text", type: "string" }),
                    defineField({ name: "label", title: "Label", type: "string", description: "e.g. Lower level" }),
                  ],
                  preview: { select: { title: "label", subtitle: "alt", media: "asset" } },
                }),
              ],
            }),
            defineField({
              name: "photos",
              title: "Unit Photos",
              type: "array",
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
            select: { name: "name", type: "residenceType", status: "status", hidden: "hidden", media: "floorPlan" },
            prepare: ({ name, type, status, hidden, media }) => ({
              title: `Unit ${name}${hidden ? " (hidden)" : ""}`,
              subtitle: [type, UNIT_STATUSES.find((s) => s.value === status)?.title].filter(Boolean).join(" · "),
              media,
            }),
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
