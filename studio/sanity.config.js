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
    templates: (prev) => [
      ...prev,
      // Used by Developments > a development > Units: a new unit already linked to its building.
      {
        id: "listing-development-unit",
        title: "Development Unit",
        schemaType: "listing",
        parameters: [{ name: "developmentId", type: "string" }],
        value: ({ developmentId }) => {
          if (!developmentId) {
            throw new Error("The Development Unit template needs a developmentId");
          }
          return {
            listingType: "developmentUnit",
            parentDevelopment: { _type: "reference", _ref: developmentId },
          };
        },
      },
    ],
  },

  document: {
    // Client pages must be created from Structure > Client Pages > "New client page", which gives
    // them a private dotted _id. The global "Create" menu would give them a public random _id.
    // The Development Unit template needs a development, so it is only offered from its Units list.
    newDocumentOptions: (prev, { creationContext }) =>
      creationContext.type === "global"
        ? prev.filter(
            (item) =>
              item.templateId !== "clientPage" &&
              item.templateId !== "listing-development-unit" &&
              item.templateId !== "propertyImport"
          )
        : prev,
    // Duplicates would also get a public random _id.
    actions: (prev, { schemaType }) =>
      schemaType === "clientPage" || schemaType === "propertyImport"
        ? prev.filter((action) => action.action !== "duplicate")
        : prev,
  },
});
