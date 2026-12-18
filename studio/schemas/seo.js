import { defineType, defineField } from "sanity";
import { SearchIcon } from "@sanity/icons";

export const seo = defineType({
  name: "seo",
  title: "SEO",
  type: "object",
  icon: SearchIcon,
  fields: [
    defineField({
      name: "title",
      title: "SEO Title",
      type: "string",
      validation: (rule) => rule.max(60).warning("Keep it under 60 characters"),
    }),
    defineField({
      name: "description",
      title: "SEO Description",
      type: "text",
      rows: 3,
      validation: (rule) => rule.max(160).warning("Keep it under 160 characters"),
    }),
  ],
});
