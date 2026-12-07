import { defineType, defineField } from "sanity";

export const buyPage = defineType({
  name: "buyPage",
  title: "Buying Page",
  type: "document",
  fields: [
    defineField({
      name: "title",
      title: "Page Title",
      type: "string",
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "headline",
      title: "Headline",
      type: "string",
    }),
  ],
  preview: {
    select: {
      title: "title",
    },
  },
});
