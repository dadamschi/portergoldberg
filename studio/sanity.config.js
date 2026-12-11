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
  },

  document: {
    // Client pages must be created from Structure > Client Pages > "New client page", which gives
    // them a private dotted _id. The global "Create" menu would give them a public random _id.
    newDocumentOptions: (prev, { creationContext }) =>
      creationContext.type === "global"
        ? prev.filter((item) => item.templateId !== "clientPage")
        : prev,
    // Duplicates would also get a public random _id.
    actions: (prev, { schemaType }) =>
      schemaType === "clientPage" ? prev.filter((action) => action.action !== "duplicate") : prev,
  },
});
