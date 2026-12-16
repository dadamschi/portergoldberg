import { defineType, defineField, defineArrayMember } from "sanity";
import { hubspotIdField } from "../lib/hubspot-id";
import { photoMember } from "../lib/photos";
import { synced, aiWritten, syncedIfLinked } from "../lib/sync-notes";

/** Residence types of development units. Values are stored exactly as listed. */
export const RESIDENCE_TYPES = ["Duplex", "Simplex", "Penthouse"];

const LISTING_TYPES = [
  { title: "Single-Family Home", value: "sfh" },
  { title: "Condo", value: "condo" },
  { title: "Development Unit", value: "developmentUnit" },
];

export const listing = defineType({
  name: "listing",
  title: "Listing",
  type: "document",
  // Fieldsets hold the HubSpot pipeline fields only. Every field in them is optional, so
  // listings created before the pipeline stay valid. HubSpot is the source of truth for synced
  // fields: Studio edits to them are overwritten by the next sync (see studio/schemas/AGENTS.md).
  fieldsets: [
    {
      name: "classification",
      title: "Listing Type & Development",
      options: { collapsible: true, collapsed: true },
    },
    {
      name: "unitDetails",
      title: "Unit Details",
      options: { collapsible: true, collapsed: true },
    },
    {
      name: "floorplan",
      title: "Floor Plan & Rooms",
      options: { collapsible: true, collapsed: true },
    },
    {
      name: "page",
      title: "Property Page (URL, Copy, Photos, SEO)",
      options: { collapsible: true, collapsed: true },
    },
    {
      name: "hubspot",
      title: "HubSpot Sync",
      options: { collapsible: true, collapsed: true },
    },
  ],
  fields: [
    defineField({
      name: "address",
      title: "Address",
      type: "string",
      description: syncedIfLinked(),
      // validation: (rule) =>
      //   rule.required().custom(async (address, context) => {
      //     if (!address) return true;
      //     const { document, getClient } = context;
      //     const client = getClient({ apiVersion: "2024-01-01" });
      //     const id = document._id.replace(/^drafts\./, "");
      //     const params = { address, id };
      //     const query = `count(*[_type == "listing" && address == $address && !(_id in [$id, "drafts." + $id])]) > 0`;
      //     const exists = await client.fetch(query, params);
      //     return exists ? "A listing with this address already exists" : true;
      //   }),
    }),
    defineField({
      name: "neighborhood",
      title: "Neighborhood",
      type: "string",
      description: syncedIfLinked(),
    }),
    defineField({
      name: "city",
      title: "City",
      type: "string",
      description: syncedIfLinked(),
      initialValue: "Chicago",
    }),
    defineField({
      name: "price",
      title: "Price",
      type: "string",
      description: syncedIfLinked(),
    }),
    defineField({
      name: "beds",
      title: "Bedrooms",
      type: "string",
      description: syncedIfLinked("e.g., 3, 3+, 2-4"),
    }),
    defineField({
      name: "baths",
      title: "Bathrooms",
      type: "string",
      description: syncedIfLinked("e.g., 3, 2/1, 4.5"),
    }),
    defineField({
      name: "sqft",
      title: "Square Feet",
      type: "string",
      description: syncedIfLinked("e.g., 2,500, 3,200 ft²"),
    }),
    defineField({
      name: "status",
      title: "Status Label",
      type: "string",
      description: "Display status (e.g., \"50% Sold\", \"Delivering Spring '26\")",
    }),
    defineField({
      name: "statusType",
      title: "Status Type",
      type: "string",
      description: syncedIfLinked(),
      options: {
        list: [
          { title: "Active", value: "active" },
          { title: "Coming Soon", value: "coming" },
          { title: "Sold", value: "sold" },
          { title: "Under Contract", value: "underContract" },
        ],
        layout: "dropdown",
      },
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "image",
      title: "Property Image",
      type: "image",
      description: syncedIfLinked(),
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
      name: "brochureUrl",
      title: "Brochure URL",
      type: "url",
      description: "Link to property brochure",
    }),
    defineField({
      name: "featured",
      title: "Featured",
      type: "boolean",
      description: "Show on homepage",
      initialValue: false,
    }),
    defineField({
      name: "featuredOrder",
      title: "Order in Featured Listings section",
      type: "number",
      description: "Ordered by this value, lower numbers appear first",
      hidden: true,
    }),
    defineField({
      name: "isHalcyonProject",
      title: "Halcyon Project?",
      type: "boolean",
      description: "Is this a Halcyon Development property?",
      initialValue: false,
    }),
    defineField({
      name: "halcyonOrder",
      title: "Halcyon Page Order",
      type: "number",
      description: "Display order on the Halcyon Development page (lower numbers appear first)",
      hidden: true,
    }),
    defineField({
      name: "soldOrder",
      title: "Sold List Order",
      type: "number",
      description: "Display order on the inventory sold list (lower numbers appear first). Listings without an order appear at the top.",
      hidden: true,
    }),
    defineField({
      name: "representation",
      title: "Represented",
      type: "string",
      description: "Which side PorterGoldberg represented. Shown as a banner in Closing Highlights.",
      options: {
        list: [
          { title: "Buyer", value: "buyer" },
          { title: "Seller", value: "seller" },
        ],
        layout: "radio",
        direction: "horizontal",
      },
      hidden: ({ document }) => document?.statusType !== "sold",
    }),
    defineField({
      name: "customRepresentationLabel",
      title: "Custom Representation Label",
      type: "string",
      description: "Optional custom label to override the default 'Represented Buyer' or 'Represented Seller' banner (e.g., 'Land Acquisition')",
      hidden: ({ document }) => document?.statusType !== "sold" || !document?.representation,
    }),
    defineField({
      name: "closingHighlight",
      title: "Show in Closing Highlights",
      type: "boolean",
      description: "Feature this sold property in the homepage Closing Highlights & Success Stories carousel",
      initialValue: false,
      hidden: ({ document }) => document?.statusType !== "sold",
      validation: (rule) =>
        rule.custom((value, context) => {
          if (value && !context.document?.representation) {
            return "Set \"Represented\" before featuring this property in Closing Highlights";
          }
          return true;
        }),
    }),
    defineField({
      name: "closingHighlightDetails",
      title: "Closing Highlight Details",
      type: "object",
      hidden: ({ document }) => !document?.closingHighlight,
      fields: [
        defineField({
          name: "order",
          title: "Order",
          type: "number",
          description: "Lower numbers appear first in the carousel. All highlights should have unique sequential numbers (1, 2, 3, etc.)",
          validation: (rule) => rule.required().error("Order is required for Closing Highlights"),
        }),
        defineField({
          name: "highlightText",
          title: "Highlight Text",
          type: "string",
          description: "Short text shown on the card (max 50 characters). Example: \"Navigating Seasons\"",
          validation: (rule) => rule.max(50).warning("Keep it under 50 characters for best display"),
        }),
        defineField({
          name: "successStory",
          title: "Success Story",
          type: "text",
          rows: 6,
          description: "Shown in the Success Story pop-out (~80–120 words). Do not include client names or initials.",
        }),
      ],
    }),
    defineField({
      name: "units",
      title: "Units",
      type: "number",
      description: "Number of units in the development",
    }),

    // === HubSpot pipeline fields (all optional) ===
    defineField({
      name: "listingType",
      title: "Listing Type",
      type: "string",
      fieldset: "classification",
      description: synced("Listings created before the sync have no type."),
      options: { list: LISTING_TYPES, layout: "radio", direction: "horizontal" },
    }),
    defineField({
      name: "parentDevelopment",
      title: "Development",
      type: "reference",
      to: [{ type: "development" }],
      fieldset: "classification",
      description: synced("The Project this unit is associated with. Shared building copy and photos come from there."),
      hidden: ({ document, value }) => !value && document?.listingType !== "developmentUnit",
      validation: (rule) =>
        rule.custom((value, context) => {
          const listingType = context.document?.listingType;
          if (listingType === "developmentUnit" && !value) {
            return "A development unit needs its development";
          }
          if (value && listingType !== "developmentUnit") {
            return "Only a listing of type Development Unit can belong to a development";
          }
          return true;
        }),
    }),
    defineField({
      name: "unitNumber",
      title: "Unit Number",
      type: "string",
      fieldset: "classification",
      description: synced("Without the #, e.g. 1F, 2F, PH."),
      hidden: ({ document, value }) =>
        !value && document?.listingType !== "developmentUnit" && document?.listingType !== "condo",
      validation: (rule) =>
        rule.custom((value, context) =>
          context.document?.listingType === "developmentUnit" && !value
            ? "A development unit needs a unit number"
            : true
        ),
    }),
    defineField({
      name: "residenceType",
      title: "Residence Type",
      type: "string",
      fieldset: "classification",
      description:
        "Development units only. Set by the brochure import (tools/import-brochure.ts). Empty: the page derives it from the rooms.",
      options: { list: RESIDENCE_TYPES, layout: "radio", direction: "horizontal" },
      hidden: ({ document, value }) => !value && document?.listingType !== "developmentUnit",
    }),
    defineField({
      name: "mlsNumber",
      title: "MLS Number",
      type: "string",
      fieldset: "unitDetails",
      description: synced(),
    }),
    defineField({
      name: "hoaMonthly",
      title: "HOA per Month ($)",
      type: "number",
      fieldset: "unitDetails",
      description: synced(),
      validation: (rule) => rule.min(0),
    }),
    defineField({
      name: "annualTaxes",
      title: "Annual Taxes ($)",
      type: "number",
      fieldset: "unitDetails",
      description: synced(),
      validation: (rule) => rule.min(0),
    }),
    defineField({
      name: "parking",
      type: "string",
      fieldset: "unitDetails",
      description: synced("e.g. 2-car garage, 1 deeded space."),
    }),
    defineField({
      name: "outdoorSpace",
      title: "Outdoor Space",
      type: "string",
      fieldset: "unitDetails",
      description: synced("e.g. Private roof deck, 400 sq ft terrace."),
    }),
    defineField({
      name: "exposure",
      type: "string",
      fieldset: "unitDetails",
      description: synced("e.g. South, East/West."),
    }),
    defineField({
      name: "floor",
      type: "string",
      fieldset: "unitDetails",
      description: synced("Floor or floors the unit is on, e.g. 2, PH, 1-2."),
    }),
    defineField({
      name: "floorplanFile",
      title: "Floor Plan File",
      type: "file",
      fieldset: "floorplan",
      description: synced("Original floor plan (PDF or image) from the HubSpot attachments."),
      options: { accept: "application/pdf,image/*" },
    }),
    defineField({
      name: "floorplanImage",
      title: "Floor Plan Image",
      type: "image",
      fieldset: "floorplan",
      description: synced("Web image of the floor plan, made from the HubSpot attachment."),
      fields: [
        defineField({
          name: "alt",
          title: "Alt Text",
          type: "string",
        }),
      ],
    }),
    defineField({
      name: "rooms",
      title: "Rooms & Dimensions",
      type: "array",
      fieldset: "floorplan",
      description: aiWritten("Read from the floor plan. Check low-confidence rows."),
      of: [defineArrayMember({ type: "room" })],
    }),
    defineField({
      name: "slug",
      type: "slug",
      fieldset: "page",
      description: synced("Set by the sync from the address and unit number. Changing it changes the page URL."),
      options: {
        source: (doc) => [doc.address, doc.unitNumber].filter(Boolean).join(" "),
        maxLength: 96,
      },
    }),
    defineField({
      name: "description",
      title: "Property Description",
      type: "text",
      rows: 8,
      fieldset: "page",
      description: aiWritten("Development units only describe the unit. Building copy lives on the development."),
    }),
    defineField({
      name: "photos",
      title: "Photos",
      type: "array",
      fieldset: "page",
      description: synced("From the HubSpot attachments or photo gallery. Alt text is AI-generated. Shared building photos live on the development."),
      of: [photoMember()],
      options: { layout: "grid" },
    }),
    defineField({
      name: "seo",
      title: "SEO",
      type: "seo",
      fieldset: "page",
      description: aiWritten(),
    }),
    hubspotIdField("listing", "Listing", { fieldset: "hubspot" }),
  ],
  preview: {
    select: {
      address: "address",
      neighborhood: "neighborhood",
      city: "city",
      price: "price",
      beds: "beds",
      baths: "baths",
      sqft: "sqft",
      status: "statusType",
      statusLabel: "status",
      featured: "featured",
      featuredOrder: "featuredOrder",
      halcyon: "isHalcyonProject",
      halcyonOrder: "halcyonOrder",
      soldOrder: "soldOrder",
      units: "units",
      closingHighlight: "closingHighlight",
      closingHighlightOrder: "closingHighlightOrder",
      media: "image",
      listingType: "listingType",
      unitNumber: "unitNumber",
      parentName: "parentDevelopment.name",
    },
    prepare({ address, neighborhood, city, price, beds, baths, sqft, status, statusLabel, featured, featuredOrder, halcyon, halcyonOrder, soldOrder, units, closingHighlight, closingHighlightOrder, media, listingType, unitNumber, parentName }) {
      // Build subtitle with relevant details
      const details = [];

      if (price) details.push(`${price}`);
      if (beds || baths) {
        const bedBath = [beds && `${beds}bd`, baths && `${baths}ba`].filter(Boolean).join(", ");
        details.push(bedBath);
      }
      if (sqft) details.push(sqft);
      if (units) details.push(`${units} units`);
      if (neighborhood) details.push(neighborhood);
      else if (city && city !== "Chicago") details.push(city);

      const subtitle = details.join(" • ");

      // Build description line with ordering info
      const meta = [];

      if (featured && featuredOrder) meta.push(`Featured #${featuredOrder}`);
      if (halcyon && halcyonOrder) meta.push(`Halcyon #${halcyonOrder}`);
      if (closingHighlight) meta.push(`Highlight #${closingHighlightOrder ?? "–"}`);

      const description = meta.join(" | ");

      // Development units: "2F · The Burling Residences : coming"
      if (listingType === "developmentUnit") {
        return {
          title: `${unitNumber || "No unit number"} · ${parentName || "No development"} : ${status}`,
          subtitle: subtitle,
          description: description || status,
          media: media,
        };
      }

      return {
        title: `${address} : ${status}` || "Untitled Listing",
        subtitle: subtitle,
        description: description || status,
        media: media,
      };
    },
  },
  orderings: [
    {
      title: "Featured Order (Low to High)",
      name: "featuredOrderAsc",
      by: [{ field: "featuredOrder", direction: "asc" }],
    },
    {
      title: "Halcyon Order (Low to High)",
      name: "halcyonOrderAsc",
      by: [{ field: "halcyonOrder", direction: "asc" }],
    },
    {
      title: "Sold Order (Low to High)",
      name: "soldOrderAsc",
      by: [{ field: "soldOrder", direction: "asc" }],
    },
    {
      title: "Address (A-Z)",
      name: "addressAsc",
      by: [{ field: "address", direction: "asc" }],
    },
    {
      title: "Price (High to Low)",
      name: "priceDesc",
      by: [{ field: "price", direction: "desc" }],
    },
  ],
});
