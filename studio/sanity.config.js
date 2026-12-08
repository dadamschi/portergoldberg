import { defineConfig } from "sanity";
import { structureTool } from "sanity/structure";
import { visionTool } from "@sanity/vision";
import { schemaTypes } from "./schemas";
import { structure } from "./deskStructure";

export default defineConfig({
  name: "portergoldberg",
  title: "Porter Goldberg",

  projectId: "mw8duas2",
  dataset: "production",

  plugins: [
    structureTool({ structure }),
    visionTool(),
  ],

  schema: {
    types: schemaTypes,
    // Seller questionnaires are created only by the website (with a private dotted _id).
    templates: (prev) => prev.filter((template) => template.schemaType !== "sellerQuestionnaire"),
  },

  document: {
    // Studio-created copies would get a public root-path _id — never allow them.
    actions: (prev, { schemaType }) =>
      schemaType === "sellerQuestionnaire"
        ? prev.filter((action) => action.action !== "duplicate")
        : prev,
  },
});
