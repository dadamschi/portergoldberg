import { orderableFilteredListItem } from './plugins/orderable-filtered-list'
import { newClientPageId } from './lib/private-ids'

export const structure = (S, context) =>
  S.list()
    .title("Content")
    .items([
      // === FREQUENTLY UPDATED ===
      S.documentTypeListItem("testimonial").title("Testimonials"),
      S.documentTypeListItem("newsletter").title("Newsletters"),

      // Custom Listings view with ordering
      S.listItem()
        .title("Listings")
        .child(
          S.list()
            .title("Listings")
            .items([
              S.listItem()
                .title("All Listings")
                .icon(() => "📋")
                .child(
                  S.documentList()
                    .title("All Listings")
                    .apiVersion('2024-01-01')
                    .filter('_type == "listing"')
                ),

              S.divider(),

              // Drag-and-drop orderable list for Featured Listings
              orderableFilteredListItem({
                type: 'listing',
                title: 'Featured Listings',
                filter: '_type == "listing" && featured == true',
                orderField: 'featuredOrder',
                displayFields: ['address', 'price', 'beds', 'baths'],
                imageField: 'image',
                icon: () => "⭐",
                S,
                context,
              }),

              // Drag-and-drop orderable list for Halcyon Projects
              orderableFilteredListItem({
                type: 'listing',
                title: 'Halcyon Projects',
                filter: '_type == "listing" && isHalcyonProject == true',
                orderField: 'halcyonOrder',
                displayFields: ['address', 'price', 'beds', 'baths'],
                imageField: 'image',
                icon: () => "🏗️",
                S,
                context,
              }),

              // Drag-and-drop orderable list for Sold Listings
              orderableFilteredListItem({
                type: 'listing',
                title: 'Sold Listings',
                filter: '_type == "listing" && statusType == "sold"',
                orderField: 'soldOrder',
                displayFields: ['address', 'price', 'beds', 'baths'],
                imageField: 'image',
                icon: () => "✅",
                S,
                context,
              }),

              S.listItem()
                .title("Coming Soon")
                .icon(() => "🔜")
                .child(
                  S.documentList()
                    .title("Coming Soon")
                    .apiVersion('2024-01-01')
                    .filter('_type == "listing" && statusType == "coming"')
                    .defaultOrdering([{ field: "featuredOrder", direction: "asc" }])
                ),
            ])
        ),
      // Client pages hold internal data, so they use a private dotted _id (clientPage.<uuid>) that
      // the public dataset API never returns. Studio's default create would make a public random
      // _id, so it is removed here and in sanity.config.js; "New client page" sets the _id instead.
      S.listItem()
        .title("Client Pages")
        .id("clientPages")
        .schemaType("clientPage")
        .child(() =>
          S.documentList()
            .title("Client Pages")
            .apiVersion("2024-01-01")
            .schemaType("clientPage")
            .filter('_type == "clientPage"')
            .defaultOrdering([{ field: "title", direction: "asc" }])
            .initialValueTemplates([])
            .menuItems([
              S.menuItem()
                .title("New client page")
                .icon(() => "+")
                .showAsAction(true)
                .intent({
                  type: "create",
                  params: { type: "clientPage", id: newClientPageId() },
                }),
            ])
        ),
      S.documentTypeListItem("event").title("Events"),

      S.documentTypeListItem("zillowReview").title("Zillow Reviews"),
      S.divider(),

      // === PAGES ===
      S.listItem()
        .title("Site Settings")
        .child(
          S.document()
            .schemaType("siteSettings")
            .documentId("siteSettings")
        ),
      S.listItem()
        .title("Buying Page")
        .child(
          S.document()
            .schemaType("buyPage")
            .documentId("buyPage")
        ),
      S.listItem()
        .title("Selling Page")
        .child(
          S.document()
            .schemaType("sellingPage")
            .documentId("sellingPage")
        ),
      S.listItem()
        .title("School Guidance Page")
        .child(
          S.document()
            .schemaType("schoolGuidancePage")
            .documentId("schoolGuidancePage")
        ),
      S.listItem()
        .title("Halcyon Page")
        .child(
          S.document()
            .schemaType("halcyonPage")
            .documentId("halcyonPage")
        ),
      S.documentTypeListItem("halcyonNewsletter").title("Halcyon Seasonal Newsletters"),

      S.divider(),

      // === OTHER ===
      S.documentTypeListItem("agent").title("Agents"),
      S.documentTypeListItem("press").title("Press"),
    ]);
