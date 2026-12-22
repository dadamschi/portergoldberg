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
// PROPERTY FRAGMENTS (developments, units, standalone listings)
// Contract: components/inventory/AGENTS.md
// =============================================================================

const fileFragment = /* groq */ `
  asset->{ _id, url, originalFilename, mimeType, size }
`

const galleryFragment = /* groq */ `
  _key,
  caption,
  ${imageFragment}
`

/**
 * A development's units, by unit number. Use inside a development projection: `^._id` is the
 * development. In the drafts perspective `_id` is the published id, so draft units join too.
 */
const developmentUnitsFragment = /* groq */ `
  *[_type == "listing" && parentDevelopment._ref == ^._id] | order(unitNumber asc) {
    _id,
    unitNumber,
    "slug": slug.current,
    statusType,
    status,
    price,
    beds,
    baths,
    sqft,
    floor,
    "levels": array::unique(rooms[defined(level)].level),
    residenceType
  }
`

const publicRoomsFragment = /* groq */ `
  // Room confidence (Studio review only) and approxSqft (AI consistency check only) are never fetched for public pages.
  rooms[] { _key, _type, name, level, dimensionsRaw, widthFeet, lengthFeet, features }
`

/**
 * Full unit rows for the development page: everything the residences list and floor plan viewer show.
 * Same join as `developmentUnitsFragment`.
 */
const developmentPageUnitsFragment = /* groq */ `
  *[_type == "listing" && parentDevelopment._ref == ^._id] | order(unitNumber asc) {
    _id,
    unitNumber,
    "slug": slug.current,
    statusType,
    status,
    price,
    beds,
    baths,
    sqft,
    floor,
    "levels": array::unique(rooms[defined(level)].level),
    residenceType,
    parking,
    outdoorSpace,
    exposure,
    "floorplanImage": floorplanImage { ${imageFragment} },
    "floorplanFile": floorplanFile { ${fileFragment} },
    ${publicRoomsFragment}
  }
`

const developmentCardProjection = /* groq */ `
  _id,
  name,
  "slug": slug.current,
  address,
  neighborhood,
  city,
  developer,
  "image": image { ${imageFragment} },
  brochureUrl,
  "units": ${developmentUnitsFragment}
`

/** Shared building data. Units read it through `parentDevelopment->`, never from copies. */
const developmentFields = /* groq */ `
  _id,
  name,
  "slug": slug.current,
  address,
  neighborhood,
  city,
  developer,
  isHalcyonProject,
  projectType,
  totalUnits,
  estimatedDeliveryDate,
  headline,
  architectureNarrative,
  sharedAmenities,
  finishPackages[] { _key, title, items },
  "image": image { ${imageFragment} },
  "photos": photos[] { ${galleryFragment} },
  "brochureFile": brochureFile { ${fileFragment} },
  brochureUrl,
  seo { title, description },
  deliveryLabel,
  heroFacts[] { _key, value, label },
  atAGlance[] { _key, value, label },
  pricingNote,
  residenceTypes[] { _key, type, summary, note },
  interiorHighlights[] { _key, title, text },
  galleryNote,
  neighborhoodHeading,
  neighborhoodIntro,
  "neighborhoodMap": neighborhoodMap { ${imageFragment} },
  mapCredit,
  mapLegend[] { _key, title, places[] { _key, number, name } },
  developerAbout,
  developerStats[] { _key, value, label },
  "listingAgentIds": listingAgents[]._ref,
  disclaimer
`

/** Unit or standalone listing fields. Never includes building copy. */
const listingPageProjection = /* groq */ `
  _id,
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
  "image": image { ${imageFragment} },
  brochureUrl,
  units,
  listingType,
  unitNumber,
  residenceType,
  mlsNumber,
  hoaMonthly,
  annualTaxes,
  parking,
  outdoorSpace,
  exposure,
  floor,
  "floorplanFile": floorplanFile { ${fileFragment} },
  "floorplanImage": floorplanImage { ${imageFragment} },
  ${publicRoomsFragment},
  "slug": slug.current,
  description,
  "photos": photos[] { ${galleryFragment} },
  seo { title, description }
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
    brochureUrl
  }
`)

export const ALL_LISTINGS_QUERY = defineQuery(/* groq */ `
 {
    "available": *[_type == "listing" && !defined(parentDevelopment) && statusType in ["active", "coming", "underContract"]] | order(featuredOrder asc) {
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
          featured,
          featuredOrder,
          listingType,
          "slug": slug.current,
          "propertyPageSlug": propertyPage->slug.current
        },
    "sold": *[_type == "listing" && !defined(parentDevelopment) && statusType == "sold" && defined(soldOrder)] |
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
          featured,
          featuredOrder,
          listingType,
          "slug": slug.current,
          "propertyPageSlug": propertyPage->slug.current
        },
    "developments": *[_type == "development" && defined(slug.current) && !(_id in *[_type == "listing" && defined(propertyPage)].propertyPage._ref)] | order(name asc) {
      ${developmentCardProjection}
    }
  }
  `)

// =============================================================================
// PROPERTY PAGES (/inventory/[slug], /inventory/[slug]/[unit])
// =============================================================================

/**
 * A development or a standalone listing by slug (one namespace). Returns an array so the page can
 * throw when two documents share a slug.
 */
export const INVENTORY_PAGE_QUERY = defineQuery(/* groq */ `
  *[
    (_type == "development" || (_type == "listing" && !defined(parentDevelopment) && listingType in ["sfh", "condo"]))
    && slug.current == $slug
  ] {
    _type == "development" => { _type, _updatedAt, ${developmentFields}, "units": ${developmentPageUnitsFragment} },
    _type == "listing" => { _type, ${listingPageProjection} }
  }
`)

/** A unit by its slug and its development's slug. Array, like `INVENTORY_PAGE_QUERY`. */
export const UNIT_PAGE_QUERY = defineQuery(/* groq */ `
  *[
    _type == "listing"
    && defined(parentDevelopment)
    && slug.current == $unit
    && parentDevelopment->slug.current == $slug
  ] {
    ${listingPageProjection},
    "parentDevelopment": parentDevelopment->{ ${developmentFields}, "units": ${developmentUnitsFragment} }
  }
`)

export const INVENTORY_PAGE_PARAMS_QUERY = defineQuery(/* groq */ `
  *[
    (_type == "development" || (_type == "listing" && !defined(parentDevelopment) && listingType in ["sfh", "condo"]))
    && defined(slug.current)
  ].slug.current
`)

export const UNIT_PAGE_PARAMS_QUERY = defineQuery(/* groq */ `
  *[
    _type == "listing"
    && defined(parentDevelopment)
    && defined(slug.current)
    && defined(parentDevelopment->slug.current)
  ] {
    "slug": parentDevelopment->slug.current,
    "unit": slug.current
  }
`)

/** Most items in the Halcyon Craftsmanship carousel (user decision 2026-12-13). */
export const HALCYON_CRAFT_MAX_ITEMS = 15

/**
 * Extras for the brochure-style property pages: the agents (contact band) and, for Halcyon buildings,
 * other Halcyon work (craftsmanship carousel) and the halcyonPage blurb (developer band).
 * `$excludeId` is the page's own development (or standalone listing) id, published id: never shown in its own
 * carousel. `halcyonCraft` is one list of at most HALCYON_CRAFT_MAX_ITEMS: developments first (by name), then
 * standalone listings by `halcyonOrder`. Units never appear (they have a parentDevelopment), so the current
 * development's units are excluded too.
 */
export const PROPERTY_EXTRAS_QUERY = defineQuery(/* groq */ `{
  "agents": *[_type == "agent"] | order(order asc) {
    _id,
    name,
    phone,
    email,
    "photo": photo { ${imageFragment} }
  },
  "halcyonCraft": [
    ...(*[
      _type == "development" && isHalcyonProject == true && _id != $excludeId
      && defined(slug.current) && defined(image.asset)
      && !(_id in *[_type == "listing" && defined(propertyPage)].propertyPage._ref)
    ] | order(name asc) {
      "kind": "development",
      _id,
      name,
      address,
      neighborhood,
      city,
      "slug": slug.current,
      "image": image { ${imageFragment} },
      "units": *[_type == "listing" && parentDevelopment._ref == ^._id] { statusType, price, beds }
    }),
    ...(*[
      _type == "listing" && isHalcyonProject == true && !defined(parentDevelopment) && _id != $excludeId
      && coalesce(propertyPage._ref, "") != $excludeId && defined(image.asset)
    ] | order(halcyonOrder asc) {
      "kind": "listing",
      _id,
      address,
      neighborhood,
      statusType,
      listingType,
      "slug": slug.current,
      "propertyPageSlug": propertyPage->slug.current,
      "image": image { ${imageFragment} }
    })
  ][0...${HALCYON_CRAFT_MAX_ITEMS}],
  "halcyonPage": *[_type == "halcyonPage"][0] {
    "intro": aboutContent[style == "normal"][0...2] { "text": pt::text(@) }.text,
    quote { text, attribution }
  }
}`)

/** Read in the drafts perspective by /client/preview/[id]. Only property types, never private ids. */
export const PREVIEW_TARGET_QUERY = defineQuery(/* groq */ `
  *[_id == $id && _type in ["development", "listing"]][0] {
    _id,
    _type,
    "slug": slug.current,
    listingType,
    "hasParent": defined(parentDevelopment),
    "parentSlug": parentDevelopment->slug.current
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
    headline,
    "flipbookImages": flipbookImages[] {
      ${imageFragment}
    }
  }
`)

// =============================================================================
// HALCYON LISTINGS
// =============================================================================

/**
 * Units never show as cards: a development is one card. A development's `isHalcyonProject` is set by the
 * brochure import (the Halcyon project checkbox); a listing's is set in Studio.
 */
export const HALCYON_LISTINGS_QUERY = defineQuery(/* groq */ `{
  "available": *[_type == "listing" && !defined(parentDevelopment) && isHalcyonProject == true && statusType in ["active", "coming"]] | order(halcyonOrder asc) {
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
    units,
    listingType,
    "slug": slug.current,
    "propertyPageSlug": propertyPage->slug.current
  },
  "sold": *[_type == "listing" && !defined(parentDevelopment) && isHalcyonProject == true && statusType == "sold"] | order(halcyonOrder asc) {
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
    units,
    listingType,
    "slug": slug.current,
    "propertyPageSlug": propertyPage->slug.current
  },
  "developments": *[_type == "development" && defined(slug.current) && isHalcyonProject == true && !(_id in *[_type == "listing" && defined(propertyPage)].propertyPage._ref)] | order(name asc) {
    ${developmentCardProjection}
  }
}`)

export const HALCYON_PAGE_QUERY = defineQuery(/* groq */ `
  *[_id == "halcyonPage"][0] {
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
  "listings": *[_type == "listing" && !defined(parentDevelopment) && featured == true && featuredOrder != null] | order(order asc) {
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
    featured,
    featuredOrder,
    listingType,
    "slug": slug.current,
    "propertyPageSlug": propertyPage->slug.current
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
// SITEMAP
// =============================================================================

export const SITEMAP_QUERY = defineQuery(/* groq */ `{
  "listings": *[_type in ["listing", "development"]] | order(_updatedAt desc)[0]._updatedAt,
  "events": *[_type == "event"] | order(_updatedAt desc)[0]._updatedAt,
  "latestNewsletter": *[_type == "newsletter"] | order(_updatedAt desc)[0]._updatedAt,
  "newsletters": *[_type == "newsletter"] | order(publishedAt desc) {
    "slug": slug.current,
    publishedAt,
    _updatedAt
  },
  "properties": *[
    (_type == "development" || (_type == "listing" && !defined(parentDevelopment) && listingType in ["sfh", "condo"]))
    && defined(slug.current)
  ] | order(slug.current asc) {
    "slug": slug.current,
    _updatedAt
  },
  "units": *[
    _type == "listing"
    && defined(parentDevelopment)
    && defined(slug.current)
    && defined(parentDevelopment->slug.current)
  ] | order(slug.current asc) {
    "developmentSlug": parentDevelopment->slug.current,
    "slug": slug.current,
    _updatedAt
  }
}`)
