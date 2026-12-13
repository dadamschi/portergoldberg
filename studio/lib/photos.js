import { defineArrayMember, defineField } from "sanity";

/** An image item for photo galleries: hotspot, alt text and an optional caption. */
export function photoMember() {
  return defineArrayMember({
    type: "image",
    options: { hotspot: true },
    fields: [
      defineField({
        name: "alt",
        title: "Alt Text",
        type: "string",
        validation: (rule) => rule.required().warning("Add alt text for accessibility and SEO"),
      }),
      defineField({
        name: "caption",
        type: "string",
      }),
    ],
  });
}
