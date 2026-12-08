import { orderableFilteredListItem } from './plugins/orderable-filtered-list'

export const structure = (S, context) =>
  S.list()
    .title("Content")
    .items([
      // === FREQUENTLY UPDATED ===
      // Private submissions (dotted _id, hidden from the public API). Created only by the website.
      S.listItem()
        .title("Seller Questionnaires")
        .id("sellerQuestionnaires")
        .icon(() => "📝")
        .child(
          S.list()
            .title("Seller Questionnaires")
            .items([
              S.listItem()
                .title("New")
                .id("sellerQuestionnairesNew")
                .icon(() => "●")
                .child(
                  S.documentList()
                    .title("New Questionnaires")
                    .apiVersion('2024-01-01')
                    .schemaType("sellerQuestionnaire")
                    .filter('_type == "sellerQuestionnaire" && status == "new"')
                    .defaultOrdering([{ field: "submittedAt", direction: "desc" }])
                    .initialValueTemplates([])
                ),
              S.listItem()
                .title("All")
                .id("sellerQuestionnairesAll")
                .icon(() => "📋")
                .child(
                  S.documentList()
                    .title("All Questionnaires")
                    .apiVersion('2024-01-01')
                    .schemaType("sellerQuestionnaire")
                    .filter('_type == "sellerQuestionnaire"')
                    .defaultOrdering([{ field: "submittedAt", direction: "desc" }])
                    .initialValueTemplates([])
                ),
            ])
        ),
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
      S.listItem()
        .title("Client Page")
        .child(
          S.document()
            .schemaType("clientPage")
            .documentId("clientPage")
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
      S.documentTypeListItem("flipbook").title("Flip Books"),

      S.divider(),

      // === OTHER ===
      S.documentTypeListItem("agent").title("Agents"),
      S.documentTypeListItem("press").title("Press"),
    ]);
