import { defineQuery } from 'next-sanity'

// =============================================================================
// IMAGE FRAGMENT
// =============================================================================

export const imageFragment = /* groq */ `
  asset->{
    _id,
    url,
    metadata { lqip, dimensions }
  },
  alt,
  hotspot,
  crop
`

// =============================================================================
// LISTINGS
// =============================================================================

export const LISTINGS_QUERY = defineQuery(/* groq */ `
  *[_type == "listing" && featured == true] | order(order asc) {
    _id,
    address,
    neighborhood,
    city,
    price,
    beds,
    baths,
    sqft,
    status,
    statusType,
    units,
    "image": image { ${imageFragment} },
    brochureUrl,
    "propertySlug": select(propertySite.enabled == true => slug.current)
  }
`)

export const ALL_LISTINGS_QUERY = defineQuery(/* groq */ `
 {
    "available": *[_type == "listing" && statusType in ["active", "coming", "underContract"]] | order(featuredOrder asc) {
          _id,
          address,
          neighborhood,
          price,
          beds,
          baths,
          sqft,
          status,
          statusType,
          units,
          "image": image { ${imageFragment} },
          brochureUrl,
          "propertySlug": select(propertySite.enabled == true => slug.current),
          featured,
          featuredOrder
        },
    "sold": *[_type == "listing" && statusType == "sold" && defined(soldOrder)] |
      order(soldOrder asc) {
          _id,
          address,
          neighborhood,
          price,
          beds,
          baths,
          sqft,
          status,
          statusType,
          units,
          "image": image { ${imageFragment} },
          brochureUrl,
          "propertySlug": select(propertySite.enabled == true => slug.current),
          featured,
          featuredOrder
        }
  }
  `) 

// =============================================================================
// TESTIMONIALS
// =============================================================================

export const ALL_TESTIMONIALS_QUERY = defineQuery(/* groq */ `
  *[_type == "testimonial"] | order(defined(order) asc, order asc, _createdAt desc) {
    _id,
    clientName,
    clientTitle,
    date,
    quote,
    pinOnHomePage,
    order,
    showFullName
  }
`)

export const TESTIMONIAL_BY_HUBSPOT_ID_QUERY = defineQuery(/* groq */ `
  *[_type == "testimonial" && $hubspotContactId in hubspotContactIds] | order(_id asc)[0] {
    _id,
    clientName,
    clientTitle,
    date,
    quote
  }
`)

export const TESTIMONIAL_BY_ANY_CONTACT_QUERY = defineQuery(/* groq */ `
  *[
    _type == "testimonial"
    && count((hubspotContactIds[])[@ in $contactIds]) > 0
  ] | order(_id asc)[0] {
    _id,
    clientName,
    clientTitle,
    date,
    quote
  }
`)

 export const UNPUBLISHED_DRAFTS_QUERY = defineQuery(/* groq */ `
    *[
      _type == "testimonial" 
      && _id match "drafts.*"
      && count(*[_id == string::split(^._id, "drafts.")[1]]) == 0
    ] | order(_createdAt desc) {
      _id,
      clientName,
      clientTitle,
      date,
      quote
    }
  `)

// =============================================================================
// AGENTS
// =============================================================================

export const AGENTS_QUERY = defineQuery(/* groq */ `
  *[_type == "agent"] | order(order asc) {
    _id,
    name,
    initials,
    phone,
    email,
    "photo": photo { ${imageFragment} },
    fallbackColor,
    biography {
      summary,
      biography
    }
  }
`)

// =============================================================================
// SITE SETTINGS (Singleton)
// =============================================================================

export const SITE_SETTINGS_QUERY = defineQuery(/* groq */ `
  *[_type == "siteSettings"][0] {
    companyName,
    affiliation,
    hero {
      headline,
      subheadline
    },
    stats[] {
      display,
      value,
      label,
      description
    },
    about {
      sectionLabel,
      headline,
      introParagraphs,
      tagline
    },
    social[] {
      platform,
      url
    }
  }
`)

// =============================================================================
// SELLING PROCESS (Singleton)
// =============================================================================

export const SELLING_PROCESS_QUERY = defineQuery(/* groq */ `
  *[_type == "sellingProcess"][0] {
    headline,
    intro,
    tagline,
    steps[] {
      _key,
      title,
      description,
      "icon": icon { ${imageFragment} }
    },
    marketingTypes
  }
`)

// =============================================================================
// EVENTS
// =============================================================================

export const UPCOMING_EVENTS_QUERY = defineQuery(/* groq */ `
  *[_type == "event" && date >= now()] | order(date asc) {
    _id,
    title,
    date,
    endDate,
    description,
    "image": image { ${imageFragment} },
    registrationUrl,
    speakerName,
    speakerTitle,
    "speakerPhoto": speakerPhoto { ${imageFragment} },
    location,
    tags,
    schedule[] {
      _key,
      startTime,
      endTime,
      speakerName,
      speakerOrganization,
      topics
    }
  }
`)

export const PAST_EVENTS_QUERY = defineQuery(/* groq */ `
  *[_type == "event" && date < now()] | order(date desc) {
    _id,
    title,
    date,
    endDate,
    description,
    "image": image { ${imageFragment} },
    replayUrl,
    speakerName,
    speakerTitle,
    "speakerPhoto": speakerPhoto { ${imageFragment} },
    location,
    tags,
    schedule[] {
      _key,
      startTime,
      endTime,
      speakerName,
      speakerOrganization,
      topics
    },
    replayUrls[] {
      _key,
      replaySessionUrl,
      
    }
  }
`)

// =============================================================================
// BUY PAGE
// =============================================================================

export const BUY_PAGE_QUERY = defineQuery(/* groq */ `
  *[_type == "buyPage"][0] {
    title,
    headline
  }
`)

// =============================================================================
// FLIPBOOKS
// =============================================================================

export const FLIPBOOK_BY_SLUG_QUERY = defineQuery(/* groq */ `
  *[_type == "flipbook" && slug.current == $slug][0] {
    _id,
    title,
    description,
    "slug": slug.current,
    "pages": pages[] {
      ${imageFragment}
    },
    "pdfUrl": pdfFile.asset->url
  }
`)

// =============================================================================
// HALCYON LISTINGS
// =============================================================================

export const HALCYON_LISTINGS_QUERY = defineQuery(/* groq */ `{
  "available": *[_type == "listing" && isHalcyonProject == true && statusType in ["active", "coming"]] | order(halcyonOrder asc) {
    _id,
    address,
    neighborhood,
    city,
    price,
    beds,
    baths,
    sqft,
    status,
    statusType,
    "image": image { ${imageFragment} },
    brochureUrl,
    "propertySlug": select(propertySite.enabled == true => slug.current),
    units
  },
  "sold": *[_type == "listing" && isHalcyonProject == true && statusType == "sold"] | order(halcyonOrder asc) {
    _id,
    address,
    neighborhood,
    city,
    price,
    beds,
    baths,
    sqft,
    status,
    statusType,
    "image": image { ${imageFragment} },
    brochureUrl,
    "propertySlug": select(propertySite.enabled == true => slug.current),
    units
  }
}`)

export const HALCYON_PAGE_QUERY = defineQuery(/* groq */ `
  *[_type == "halcyonPage"][0] {
    title,
    "heroLogo": heroLogo { ${imageFragment} },
    heroHeadline,
    aboutHeadline,
    "aboutImage": aboutImage { ${imageFragment} },
    aboutContent,
    quote {
      text,
      attribution
    },
    "aerialImage": aerialImage { ${imageFragment} },
    videoUrl,
    partnerWebsite
  }
`)

// =============================================================================
// COMBINED HOME PAGE QUERY
// =============================================================================

export const HOME_PAGE_QUERY = defineQuery(/* groq */ `{
  "settings": *[_type == "siteSettings"][0] {
    companyName,
    affiliation,
    hero { headline, subheadline },
    heroBio,
    stats[] { display, value, label, description },
    about { sectionLabel, headline, introParagraphs, tagline },
    social[] { platform, url }
  },
  "listings": *[_type == "listing" && featured == true && featuredOrder != null] | order(order asc) {
    _id,
    address,
    neighborhood,
    city,
    price,
    beds,
    baths,
    sqft,
    status,
    statusType,
    units,
    "image": image { ${imageFragment} },
    brochureUrl,
    "propertySlug": select(propertySite.enabled == true => slug.current),
    featured,
    featuredOrder
  },
  "closingHighlights": *[_type == "listing" && statusType == "sold" && closingHighlight == true && representation in ["buyer", "seller"]] | order(coalesce(closingHighlightDetails.order, closingHighlightOrder) asc, _updatedAt desc) {
    _id,
    address,
    neighborhood,
    city,
    price,
    beds,
    baths,
    units,
    representation,
    customRepresentationLabel,
    successStory,
    closingHighlightDetails,
    closingHighlightOrder,
    highlightText,
    "image": image { ${imageFragment} }
  },
  "testimonials": *[_type == "testimonial" && pinOnHomePage == true] | order(order asc, _createdAt desc) {
    _id,
    clientName,
    clientTitle,
    date,
    quote,
    showFullName
  },
  "agents": *[_type == "agent"] | order(order asc) {
    _id,
    name,
    initials,
    phone,
    email,
    "photo": photo { ${imageFragment} },
    fallbackColor,
    bio {
      summary,
      biography
    }
  }
}`)

// =============================================================================
// SELLING PAGE
// =============================================================================

export const SELLING_PAGE_QUERY = defineQuery(/* groq */ `
  *[_type == "sellingPage"][0] {
    title,
    heroHeadline,
    heroIntro,
    marketingHeadline,
    marketingIntro,
    marketingTypes,
    "marketingImage": marketingImage { ${imageFragment} },
    marketingGallery[] {
      "image": image { ${imageFragment} },
      alt,
      linkUrl
    },
    propertyPrepHeadline,
    propertyPrepIntro,
    beforeAfterGallery[] {
      name,
      "beforeImage": beforeImage { ${imageFragment} },
      "afterImage": afterImage { ${imageFragment} }
    },
    stagingHeadline,
    stagingIntro,
    stagingPartners[] {
      name,
      description,
      website,
      "logo": logo { ${imageFragment} }
    }
  }
`)

// =============================================================================
// SCHOOL GUIDANCE PAGE
// =============================================================================

export const SCHOOL_GUIDANCE_PAGE_QUERY = defineQuery(/* groq */ `
  *[_type == "schoolGuidancePage"][0] {
    title,
    headline,
    "image": image { ${imageFragment} },
    content
  }
`)

// =============================================================================
// NEWSLETTERS
// =============================================================================

// List query - lighter payload for archive page
export const ALL_NEWSLETTERS_QUERY = defineQuery(/* groq */ `
  *[_type == "newsletter" && publishedAt < now()] | order(publishedAt desc) {
    _id,
    title,
    slug,
    publishedAt,
    summary,
    "thumbnail": thumbnail { ${imageFragment} }
  }
`)

// Recent newsletter (published in last 36 hours) for toast notification
export const RECENT_NEWSLETTER_QUERY = defineQuery(/* groq */ `
  *[_type == "newsletter" && publishedAt > $cutoffDate && publishedAt <= now()] | order(publishedAt desc)[0] {
    _id,
    title,
    slug,
    publishedAt
  }
`)

// Single newsletter by slug
export const NEWSLETTER_BY_SLUG_QUERY = defineQuery(/* groq */ `
  *[_type == "newsletter" && slug.current == $slug][0] {
    _id,
    title,
    slug,
    publishedAt,
    summary,
    imageSections[] {
      _key,
      heading,
      titleLarger,
      "image": image { ${imageFragment} },
      alt,
      body,
      moreInfo,
      linkUrl {
        url,
        customText
      },
      instagram,
      phone,
      email,
      facebookHandle
    },
    hubspotUrl
  }
`)

// Newsletter by ID for email HTML generation (includes all fields)
export const NEWSLETTER_BY_ID_QUERY = defineQuery(/* groq */ `
  *[_type == "newsletter" && _id == $id][0] {
    _id,
    title,
    slug,
    publishedAt,
    summary,
    imageSections[] {
      _key,
      heading,
      "image": image { ${imageFragment} },
      alt,
      body,
      moreInfo,
      linkUrl {
        url,
        customText
      },
      instagram,
      phone,
      facebookHandle
    },
    hubspotUrl
  }
`)

// All newsletters for admin selection (includes drafts)
export const ALL_NEWSLETTERS_ADMIN_QUERY = defineQuery(/* groq */ `
  *[_type == "newsletter"] | order(coalesce(publishedAt, _createdAt) desc) {
    _id,
    title,
    slug,
    publishedAt
  }
`)

// =============================================================================
// HALCYON SEASONAL NEWSLETTERS
// =============================================================================

// List all halcyon newsletters for archive page
export const ALL_HALCYON_NEWSLETTERS_QUERY = defineQuery(/* groq */ `
  *[_type == "halcyonNewsletter" && publishedAt < now()] | order(publishedAt desc) {
    _id,
    season,
    publishedAt,
    slug,
    emailSubject
  }
`)

// Single halcyon newsletter by slug
export const HALCYON_NEWSLETTER_BY_SLUG_QUERY = defineQuery(/* groq */ `
  *[_type == "halcyonNewsletter" && slug.current == $slug][0] {
    _id,
    season,
    publishedAt,
    slug,
    emailSubject,
    previewText,
    introduction,
    maintenanceChecklist[] {
      _type,
      emoji,
      title,
      description
    },
    homeTip {
      title,
      content
    },
    didYouKnow {
      title,
      content
    },
    luxurySpotlight {
      title,
      content
    },
    additionalSection {
      title,
      content
    },
    lookingAhead
  }
`)

// =============================================================================
// PRESS
// =============================================================================

export const PRESS_QUERY = defineQuery(/* groq */ `
  *[_type == "press"] | order(order asc, date desc) {
    _id,
    publication,
    "logo": logo { ${imageFragment} },
    "backgroundImage": backgroundImage { ${imageFragment} },
    articleUrl,
    "pdfUrl": pdfFile.asset->url,
    articleTitle,
    date
  }
`)

// =============================================================================
// CLIENT PAGES
// =============================================================================

export const CLIENT_PAGE_BY_SLUG_QUERY = defineQuery(/* groq */ `
  *[_type == "clientPage" && slug.current == $slug][0] {
    _id,
    title,
    slug,
    pageTitle,
    markdownContent,
    noIndex
  }
`)

// =============================================================================
// ZILLOW REVIEWS
// =============================================================================

export const ZILLOW_REVIEWS_QUERY = defineQuery(/* groq */ `
  *[_type == "zillowReview" && approved == true] | order(reviewDate desc) {
    _id,
    reviewerName,
    reviewDate,
    rating,
    reviewText,
    transactionType
  }
`)

// =============================================================================
// EMAIL TEMPLATES
// =============================================================================

export const EMAIL_TEMPLATES_QUERY = defineQuery(/* groq */ `
  *[_type == "emailTemplate"] | order(title asc) {
    _id,
    title,
    subject,
    htmlContent,
    _createdAt,
    _updatedAt
  }
`)

export const EMAIL_TEMPLATE_BY_ID_QUERY = defineQuery(/* groq */ `
  *[_type == "emailTemplate" && _id == $id][0] {
    _id,
    title,
    subject,
    htmlContent,
    _createdAt,
    _updatedAt
  }
`)

// =============================================================================
// PROPERTY WEBSITES (/properties/[slug])
// =============================================================================

export const PROPERTY_SLUGS_QUERY = defineQuery(/* groq */ `
  *[_type == "listing" && propertySite.enabled == true && defined(slug.current)] {
    "slug": slug.current,
    _updatedAt
  }
`)

export const PROPERTY_PAGE_QUERY = defineQuery(/* groq */ `
  *[_type == "listing" && propertySite.enabled == true && slug.current == $slug][0] {
    _id,
    _updatedAt,
    "slug": slug.current,
    address,
    neighborhood,
    city,
    price,
    beds,
    baths,
    sqft,
    status,
    statusType,
    units,
    isHalcyonProject,
    brochureUrl,
    "image": image { ${imageFragment} },
    "site": propertySite {
      "hiddenSections": coalesce(hiddenSections, []),
      "heroImage": heroImage { ${imageFragment}, label },
      postalCode,
      tagline,
      deliveryDate,
      facts[] { _key, label, value },
      seoDescription,
      introHeading,
      introParagraphs,
      glance[] { _key, label, value },
      residencesHeading,
      residencesIntro,
      residenceTypes[] { _key, name, summary, highlights },
      "units": units[!(hidden == true)] {
        _key,
        name,
        residenceType,
        summary,
        status,
        price,
        beds,
        baths,
        interiorSqft,
        outdoorSqft,
        level,
        "floorPlan": floorPlan { ${imageFragment} },
        "floorPlans": floorPlans[] { _key, ${imageFragment}, label },
        "photos": photos[] { _key, ${imageFragment}, caption },
        dimensions[] { _key, room, size }
      },
      floorPlanNote,
      featureGroups[] { _key, title, items },
      galleryHeading,
      galleryIntro,
      gallery[] { _key, ${imageFragment}, caption },
      galleryNote,
      locationHeading,
      locationIntro,
      "mapImage": mapImage { ${imageFragment}, credit },
      legendGroups[] { _key, title, color, places },
      developerName,
      developerBio,
      developerQuote,
      developerQuoteAttribution,
      showDeveloperGallery,
      legalDisclaimer
    },
    "agents": select(
      count(propertySite.agents) > 0 => propertySite.agents[]-> {
        _id, name, phone, email, "photo": photo { ${imageFragment} }
      },
      *[_type == "agent"] | order(order asc) {
        _id, name, phone, email, "photo": photo { ${imageFragment} }
      }
    ),
    "brochure": select(count(brochure.pages) > 0 => { "pageCount": count(brochure.pages) }),
    "developerProjects": select(
      propertySite.showDeveloperGallery == true && isHalcyonProject == true =>
        *[_type == "listing" && isHalcyonProject == true && _id != ^._id && !(_id in path("drafts.**"))
          && defined(image.asset) && image.asset->metadata.dimensions.width >= 900]
          | order((statusType == "sold") asc, halcyonOrder asc)[0...12] {
            _id,
            address,
            neighborhood,
            statusType,
            "image": image { ${imageFragment} }
          }
    )
  }
`)

export const PROPERTY_BROCHURE_QUERY = defineQuery(/* groq */ `
  *[_type == "listing" && propertySite.enabled == true && slug.current == $slug][0] {
    "slug": slug.current,
    address,
    neighborhood,
    "brochureHidden": "brochure" in coalesce(propertySite.hiddenSections, []),
    "brochure": select(count(brochure.pages) > 0 => brochure {
      description,
      "pages": pages[] { ${imageFragment} },
      "pdfUrl": pdfFile.asset->url
    })
  }
`)

// =============================================================================
// LISTING EDITOR (internal /client/listings). Raw stored fields; run with the write client.
// =============================================================================

export const LISTING_EDITOR_LIST_QUERY = defineQuery(/* groq */ `
  *[_type == "listing"] | order(_updatedAt desc) {
    _id,
    _updatedAt,
    address,
    neighborhood,
    statusType,
    "propertySiteEnabled": propertySite.enabled == true,
    "slug": slug.current,
    "thumbUrl": image.asset->url
  }
`)

// Requires a raw-perspective client (drafts are invisible to the default perspective)
export const LISTING_DRAFT_IDS_QUERY = defineQuery(/* groq */ `
  *[_type == "listing" && _id in path("drafts.**")]._id
`)

export const LISTING_EDITOR_AGENTS_QUERY = defineQuery(/* groq */ `
  *[_type == "agent"] | order(order asc) { _id, name }
`)

const editorImageFields = /* groq */ `_key, alt, label, caption, credit, hotspot, crop, "asset": asset->{ _id, url }`

export const LISTING_EDITOR_BY_ID_QUERY = defineQuery(/* groq */ `
  *[_type == "listing" && _id == $id][0] {
    _id,
    _rev,
    _updatedAt,
    address,
    neighborhood,
    city,
    price,
    beds,
    baths,
    sqft,
    status,
    statusType,
    brochureUrl,
    featured,
    isHalcyonProject,
    units,
    representation,
    customRepresentationLabel,
    closingHighlight,
    closingHighlightDetails { order, highlightText, successStory },
    "image": image { ${editorImageFields} },
    "slug": slug.current,
    "propertySite": propertySite {
      enabled,
      hiddenSections,
      "heroImage": heroImage { ${editorImageFields} },
      postalCode,
      tagline,
      deliveryDate,
      facts[] { _key, label, value },
      seoDescription,
      introHeading,
      introParagraphs,
      glance[] { _key, label, value },
      residencesHeading,
      residencesIntro,
      residenceTypes[] { _key, name, summary, highlights },
      units[] {
        _key,
        name,
        residenceType,
        summary,
        hidden,
        status,
        price,
        beds,
        baths,
        interiorSqft,
        outdoorSqft,
        level,
        "floorPlan": floorPlan { ${editorImageFields} },
        "floorPlans": floorPlans[] { ${editorImageFields} },
        "photos": photos[] { ${editorImageFields} },
        dimensions[] { _key, room, size }
      },
      floorPlanNote,
      featureGroups[] { _key, title, items },
      galleryHeading,
      galleryIntro,
      "gallery": gallery[] { ${editorImageFields} },
      galleryNote,
      locationHeading,
      locationIntro,
      "mapImage": mapImage { ${editorImageFields} },
      legendGroups[] { _key, title, color, places },
      developerName,
      developerBio,
      developerQuote,
      developerQuoteAttribution,
      showDeveloperGallery,
      "agents": agents[] { _key, "agentId": _ref },
      legalDisclaimer
    },
    "brochure": brochure {
      "pages": pages[] { ${editorImageFields} },
      "pdf": pdfFile.asset->{ _id, url, originalFilename },
      description
    }
  }
`)
