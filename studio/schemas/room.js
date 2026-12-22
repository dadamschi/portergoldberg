import { defineType, defineField } from "sanity";
import { BlockElementIcon } from "@sanity/icons";

// Values are stored exactly as shown. The floor plan reader (lib/ai) and the
// Rooms & Dimensions table group by these strings, so never rename one.
export const ROOM_LEVELS = ["Lower Level", "Main Level", "2nd Floor", "3rd Floor", "Roof Deck"];

export const room = defineType({
  name: "room",
  title: "Room",
  type: "object",
  icon: BlockElementIcon,
  fields: [
    defineField({
      name: "name",
      type: "string",
      description: "e.g. Primary Bedroom, Kitchen, Family Room",
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "level",
      type: "string",
      options: {
        list: ROOM_LEVELS.map((value) => ({ title: value, value })),
        layout: "dropdown",
      },
      // Optional: a brochure room table may not say which floor a room is on (tools/import-brochure.ts).
      description: "Empty when the source does not say which level the room is on.",
    }),
    defineField({
      name: "dimensionsRaw",
      title: "Dimensions (as printed)",
      type: "string",
      description: "Exactly as on the floor plan, e.g. 14'2\" x 11'8\"",
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "widthFeet",
      title: "Width (ft)",
      type: "number",
      description: "Decimal feet, e.g. 14.17 for 14'2\"",
      validation: (rule) => rule.positive(),
    }),
    defineField({
      name: "lengthFeet",
      title: "Length (ft)",
      type: "number",
      description: "Decimal feet, e.g. 11.67 for 11'8\"",
      validation: (rule) => rule.positive(),
    }),
    defineField({
      name: "approxSqft",
      title: "Approx. Sq Ft",
      type: "number",
      validation: (rule) => rule.positive(),
    }),
    defineField({
      name: "features",
      type: "string",
      description: "Optional short note, e.g. vaulted ceiling, walk-in closet",
    }),
    defineField({
      name: "confidence",
      type: "string",
      description: "How sure the floor plan reader is about this row. Check low ones by hand.",
      options: {
        list: [
          { title: "High", value: "high" },
          { title: "Medium", value: "medium" },
          { title: "Low", value: "low" },
        ],
        layout: "radio",
        direction: "horizontal",
      },
      validation: (rule) => rule.required(),
    }),
  ],
  preview: {
    select: {
      name: "name",
      level: "level",
      dimensionsRaw: "dimensionsRaw",
      confidence: "confidence",
    },
    prepare({ name, level, dimensionsRaw, confidence }) {
      const subtitle = [level, dimensionsRaw, confidence && `${confidence} confidence`]
        .filter(Boolean)
        .join(" · ");
      return { title: name || "Unnamed room", subtitle };
    },
  },
});
