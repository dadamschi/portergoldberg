// =============================================================================
// SITE CONTENT TYPES
// =============================================================================

export type NavItem = {
  label: string
  href?: string
  children?: NavItem[]
}

export type Stat = {
  value: number
  display: string
  label: string
  description: string
}

export type ListingStatusType = 'active' | 'coming' | 'sold' | 'underContract'

export type ListingType = 'sfh' | 'condo' | 'developmentUnit'

export type Listing = {
  _id: string
  address: string
  neighborhood: string
  city?: string
  price?: string
  beds?: string
  baths?: string
  sqft?: string
  status: string
  statusType: ListingStatusType
  image?: SanityImage
  brochureUrl?: string
  isHalcyonProject?: boolean
  units?: number
  featured?: boolean
  featuredOrder?: number
  // Development-unit and property-page fields (studio/schemas/listing.js). All optional: older
  // listings have none of them.
  listingType?: ListingType
  /** Project as `parentDevelopment->{...}`. Shared building data lives here, not on the unit. */
  parentDevelopment?: Development
  unitNumber?: string
  /** Development units: set by the brochure import. Unset: derived from the rooms (`residenceType()`). */
  residenceType?: ResidenceTypeValue
  mlsNumber?: string
  hoaMonthly?: number
  annualTaxes?: number
  parking?: string
  outdoorSpace?: string
  exposure?: string
  floor?: string
  floorplanFile?: SanityFile
  floorplanImage?: SanityImage
  rooms?: Room[]
  /** Project as `"slug": slug.current`. */
  slug?: string
  /**
   * Slug of the published development this card links to (`propertyPage->slug.current`).
   * Null until that development is published.
   */
  propertyPageSlug?: string | null
  description?: string
  photos?: SanityGalleryImage[]
  seo?: SeoFields
}

// Stored exactly as these strings (studio/schemas/room.js).
export type RoomLevel = 'Lower Level' | 'Main Level' | '2nd Floor' | '3rd Floor' | 'Roof Deck'

/** studio/schemas/listing.js RESIDENCE_TYPES. */
export type ResidenceTypeValue = 'Duplex' | 'Simplex' | 'Penthouse'

export type RoomConfidence = 'high' | 'medium' | 'low'

export type Room = {
  _key: string
  _type: 'room'
  name: string
  /** Unset when the source does not say which level the room is on (brochure import). */
  level?: RoomLevel
  /** As printed on the floor plan, e.g. 14'2" x 11'8" */
  dimensionsRaw: string
  widthFeet?: number
  lengthFeet?: number
  approxSqft?: number
  features?: string
  confidence: RoomConfidence
}

export type DevelopmentProjectType = 'newConstruction' | 'gutRehab' | 'teardown'

export type FinishPackage = {
  _key: string
  title: string
  items?: string[]
}

/** A 4 to 10 unit building. Its units are listings whose parentDevelopment points at it. */
export type Development = {
  _id: string
  name: string
  /** Project as `"slug": slug.current`. */
  slug?: string
  address?: string
  neighborhood?: string
  city?: string
  developer?: string
  /** Set by the brochure import (the Halcyon project checkbox in the import tool). */
  isHalcyonProject?: boolean
  projectType?: DevelopmentProjectType
  totalUnits?: number
  unitsAvailable?: number
  /** YYYY-MM-DD */
  estimatedDeliveryDate?: string
  /** AI marketing headline for the page intro (lib/ai, 6 to 12 words). Optional: no heading when absent. */
  headline?: string
  architectureNarrative?: string
  sharedAmenities?: string[]
  finishPackages?: FinishPackage[]
  image?: SanityImage
  photos?: SanityGalleryImage[]
  brochureFile?: SanityFile
  brochureUrl?: string
  seo?: SeoFields
  // Brochure import fields (tools/import-brochure.ts): copied word for word from the brochure PDF.
  /** As printed, e.g. "Spring 2027". Shown instead of `estimatedDeliveryDate`. */
  deliveryLabel?: string
  heroFacts?: LabeledValue[]
  atAGlance?: LabeledValue[]
  pricingNote?: string
  residenceTypes?: ResidenceTypeInfo[]
  interiorHighlights?: { _key: string; title: string; text: string }[]
  galleryNote?: string
  neighborhoodHeading?: string
  neighborhoodIntro?: string
  neighborhoodMap?: SanityImage
  mapCredit?: string
  mapLegend?: MapLegendGroup[]
  developerAbout?: string
  developerStats?: LabeledValue[]
  /** Agent ids the brochure lists (`listingAgents[]._ref`). Empty: every agent. */
  listingAgentIds?: string[]
  disclaimer?: string
}

export type LabeledValue = { _key: string; value: string; label: string }

export type ResidenceTypeInfo = {
  _key: string
  type: ResidenceTypeValue
  summary?: string
  note?: string
}

export type MapLegendGroup = {
  _key: string
  title: string
  places: { _key: string; number: number; name: string }[]
}

export type SeoFields = {
  title?: string
  description?: string
}

// =============================================================================
// PROPERTY PAGE TYPES (/inventory/[slug], /inventory/[slug]/[unit])
// Shapes returned by the property queries in lib/queries.ts.
// =============================================================================

/** A room as the public pages fetch it: `confidence` is internal and never queried. */
export type PublicRoom = Omit<Room, 'confidence'>

/** One unit of a development, as listed in availability tables and cards. */
export type UnitSummary = {
  _id: string
  unitNumber: string
  /** Project as `"slug": slug.current`. Null on units without a page. */
  slug: string | null
  statusType: ListingStatusType
  status?: string
  price?: string
  beds?: string
  baths?: string
  sqft?: string
  floor?: string
  /** Levels its rooms cover, as `array::unique(rooms[].level)`. Null when it has no rooms. */
  levels?: RoomLevel[] | null
  residenceType?: ResidenceTypeValue | null
}

/** A unit as the development page lists it: availability plus its floor plan and rooms. */
export type DevelopmentPageUnit = UnitSummary & {
  parking?: string
  outdoorSpace?: string
  exposure?: string
  floorplanImage?: SanityImage
  floorplanFile?: SanityFile
  rooms?: PublicRoom[]
}

/** A development card on /inventory and /halcyon-development. */
export type DevelopmentCardData = {
  _id: string
  name: string
  slug: string
  address?: string
  neighborhood?: string
  city?: string
  developer?: string
  image?: SanityImage
  brochureUrl?: string
  units: UnitSummary[]
}

/** A development page. Its units come from the child listings, not from the development doc. */
export type DevelopmentPageData = Omit<Development, 'slug'> & {
  _type: 'development'
  _updatedAt: string
  slug: string
  units: DevelopmentPageUnit[]
}

/** A standalone SFH or condo page (a listing with no parentDevelopment). */
export type StandaloneListingPageData = Omit<Listing, 'slug' | 'parentDevelopment' | 'rooms'> & {
  _type: 'listing'
  _updatedAt: string
  slug: string
  rooms?: PublicRoom[]
}

/** `/inventory/[slug]` is either a development or a standalone listing. */
export type InventoryPageData = DevelopmentPageData | StandaloneListingPageData

/** A unit page. Shared building data is read through `parentDevelopment->`. */
export type UnitPageData = Omit<Listing, 'slug' | 'parentDevelopment' | 'unitNumber' | 'rooms'> & {
  _updatedAt: string
  slug: string
  unitNumber: string
  rooms?: PublicRoom[]
  parentDevelopment: Omit<Development, 'slug'> & {
    slug: string
    units: UnitSummary[]
  }
}

/** An agent on the property pages' contact band. */
export type PropertyAgent = {
  _id: string
  name: string
  phone: string
  email: string
  photo?: SanityImage
}

/** PROPERTY_EXTRAS_QUERY: agents, plus other Halcyon work and the halcyonPage blurb. */
export type HalcyonCraftItem =
  | {
      kind: 'development'
      _id: string
      name: string
      address?: string
      neighborhood?: string
      city?: string
      slug: string
      image: SanityImage
      units: Pick<UnitSummary, 'statusType' | 'price' | 'beds'>[]
    }
  | {
      kind: 'listing'
      _id: string
      address: string
      neighborhood?: string
      statusType: ListingStatusType
      listingType?: ListingType | null
      slug?: string | null
      propertyPageSlug?: string | null
      image: SanityImage
    }

export type PropertyExtras = {
  agents: PropertyAgent[]
  /** Halcyon Craftsmanship carousel: at most 15 items, developments first, then listings by halcyonOrder. */
  halcyonCraft: HalcyonCraftItem[]
  halcyonPage: {
    /** First two plain paragraphs of the Halcyon page's about copy. */
    intro?: string[] | null
    quote?: { text?: string; attribution?: string } | null
  } | null
}

/** What the preview route needs to compute a page path (read in the drafts perspective). */
export type PreviewTarget = {
  _id: string
  _type: 'development' | 'listing'
  slug: string | null
  listingType: ListingType | null
  hasParent: boolean
  parentSlug: string | null
}

export type ClosingHighlight = {
  _id: string
  address: string
  neighborhood?: string
  city?: string
  price?: string
  beds?: string
  baths?: string
  units?: number
  representation: 'buyer' | 'seller'
  customRepresentationLabel?: string
  // Old flat structure (for backward compatibility)
  successStory?: string
  closingHighlightOrder?: number
  highlightText?: string
  // New nested structure
  closingHighlightDetails?: {
    order: number
    highlightText?: string
    successStory?: string
  }
  image?: SanityImage
}

export type FlipbookImage = {
  asset: {
    _id: string
    url: string
  }
  alt: string
}

export type BuyPageData = {
  title: string
  headline?: string
  flipbookImages: FlipbookImage[]
}

import type { PortableTextBlock } from '@portabletext/types'

/**
 * A testimonial as the queries return it, with the client's real name. Server-side only on
 * public pages: pass `toPublicTestimonial()` (lib/testimonials/display-name.ts) to client
 * components and JSON-LD instead.
 */
export type Testimonial = {
  _id: string
  _createdAt: string
  clientName: string
  clientTitle?: string
  date?: string
  quote: PortableTextBlock[]
  pinOnHomePage?: boolean
  order?: number
  showFullName?: boolean
}

/** What a public page may send to the browser for one testimonial. */
export type PublicTestimonial = {
  _id: string
  /** The full name when "Show Full Name" is on in Studio, otherwise the initials. */
  displayName: string
  initials: string
  showFullName: boolean
  /** Present only when `showFullName` is on. */
  clientTitle?: string
  quote: PortableTextBlock[]
}

export type ZillowReview = {
  _id: string
  _createdAt?: string
  reviewerName: string
  reviewDate?: string
  rating: number
  reviewText: string
  transactionType?: string
  zillowProfileUrl?: string
}

export type UnifiedReview = {
  _id: string
  _type: 'testimonial' | 'zillowReview'
  _createdAt: string
  name: string
  title?: string
  date?: string
  content: PortableTextBlock[] | string
  source: 'cms' | 'zillow'
  pinOnHomePage?: boolean
  order?: number
  rating?: number
  sourceUrl?: string
}

export type Agent = {
  _id: string
  name: string
  initials: string
  phone: string
  email: string
  photo?: SanityImage
  fallbackColor?: string
  biography?: AgentBio
}

export type AgentBio = {
  summary?: string
  biography?: PortableTextBlock[]
}

export type SocialLink = {
  platform: string
  url: string
}

export type HeroContent = {
  headline: string
  subheadline: string
}

export type AboutContent = {
  sectionLabel: string
  headline: string
  intro: string[]
  tagline: string
}

export type ProcessStep = {
  _key: string
  title: string
  description: string
  icon?: SanityImage
}

export type SiteSettings = {
  companyName: string
  affiliation: string
  hero: HeroContent
  heroBio?: PortableTextBlock[]
  stats: Stat[]
  about: AboutContent
  social: SocialLink[]
}

// =============================================================================
// SANITY TYPES
// =============================================================================

export type SanityImage = {
  asset: {
    _id: string
    url: string
    metadata?: {
      lqip?: string
      dimensions?: {
        width: number
        height: number
      }
    }
  }
  alt?: string
  hotspot?: {
    x: number
    y: number
  }
  crop?: {
    top: number
    bottom: number
    left: number
    right: number
  }
}

/** An item of a photo gallery array (studio/lib/photos.js). */
export type SanityGalleryImage = SanityImage & {
  _key: string
  caption?: string
}

/** Project file fields as `asset->{ _id, url, originalFilename, mimeType, size }`. */
export type SanityFile = {
  asset: {
    _id: string
    url: string
    originalFilename?: string
    mimeType?: string
    size?: number
  }
}

export type EventSession = {
  _key: string
  startTime: string
  endTime: string
  speakerName: string
  speakerOrganization?: string
  topics?: string[]
}

export type ReplayUrl = {
  _key: string
  replaySessionUrl: string
  replaySessionPartDefinition?: string
}

export type EventItem = {
  _id: string
  title: string
  date: string
  endDate?: string
  description: PortableTextBlock[]
  image?: SanityImage
  registrationUrl?: string
  replayUrls?: ReplayUrl[]
  speakerName?: string
  speakerTitle?: string
  speakerPhoto?: SanityImage
  location?: string
  tags?: string[]
  schedule?: EventSession[]
}

export type HomePageData = {
  settings: SiteSettings
  listings: Listing[]
  testimonials: Testimonial[]
  agents: Agent[]
}

// =============================================================================
// SELLING PAGE TYPES
// =============================================================================

export type BeforeAfterItem = {
  name?: string
  beforeImage: SanityImage
  afterImage: SanityImage
}

export type StagingPartner = {
  name: string
  description?: string
  website?: string
  logo?: SanityImage
}

export type MarketingGalleryItem = {
  image: SanityImage
  alt?: string
  linkUrl?: string
}

export type SellingPageData = {
  title: string
  heroHeadline?: string
  heroIntro?: string
  marketingHeadline?: string
  marketingIntro?: PortableTextBlock[]
  marketingTypes?: string[]
  marketingImage?: SanityImage
  marketingGallery?: MarketingGalleryItem[]
  propertyPrepHeadline?: string
  propertyPrepIntro?: PortableTextBlock[]
  beforeAfterGallery?: BeforeAfterItem[]
  stagingHeadline?: string
  stagingIntro?: PortableTextBlock[]
  stagingPartners?: StagingPartner[]
}

// =============================================================================
// SCHOOL GUIDANCE PAGE TYPES
// =============================================================================

export type SchoolGuidancePageData = {
  title: string
  headline?: string
  image?: SanityImage
  content?: PortableTextBlock[]
}

// =============================================================================
// NEWSLETTER TYPES
// =============================================================================

export type NewsletterImageSection = {
  _key: string
  heading?: string
  titleLarger?: boolean
  layout?: 'image-left' | 'image-right'
  image?: SanityImage
  alt?: string
  body?: string
  moreInfo?: string
  linkUrl?: string | {
    url?: string
    customText?: string
  }
  instagram?: string
  phone?: string
  email?: string
  facebookHandle?: string
}

// Preview for list page
export type NewsletterPreview = {
  _id: string
  title: string
  slug: { current: string }
  publishedAt: string
  summary: string
  thumbnail?: SanityImage
}

// Full newsletter for detail page
export type Newsletter = {
  _id: string
  title: string
  slug: { current: string }
  publishedAt: string
  summary: string
  imageSections?: NewsletterImageSection[]
  hubspotUrl?: string
}

// =============================================================================
// HALCYON SEASONAL NEWSLETTER TYPES
// =============================================================================

export type ChecklistItem = {
  _type: 'checklistItem'
  emoji: string
  title: string
  description: string
}

export type ContentSection = {
  title: string
  content: string
}

// Preview for list page
export type HalcyonNewsletterPreview = {
  _id: string
  season: 'spring' | 'summer' | 'fall' | 'winter'
  publishedAt: string
  slug: { current: string }
  emailSubject: string
}

// Full halcyon newsletter for detail page
export type HalcyonNewsletter = {
  _id: string
  season: 'spring' | 'summer' | 'fall' | 'winter'
  publishedAt: string
  slug: { current: string }
  emailSubject: string
  previewText?: string
  introduction: string
  maintenanceChecklist: ChecklistItem[]
  homeTip?: ContentSection
  didYouKnow?: ContentSection
  luxurySpotlight?: ContentSection
  additionalSection?: ContentSection
  lookingAhead?: string
}

// =============================================================================
// PRESS TYPES
// =============================================================================

export type PressItem = {
  _id: string
  publication: string
  logo: SanityImage
  backgroundImage?: SanityImage
  articleUrl?: string
  pdfUrl?: string
  articleTitle?: string
  date?: string
}

// =============================================================================
// HALCYON PAGE TYPES
// =============================================================================

/** Shape returned by HALCYON_PAGE_QUERY. Every field may be empty in Sanity; the page validates. */
export type HalcyonPageData = {
  title: string | null
  heroLogo: SanityImage | null
  heroHeadline: string | null
  aboutHeadline: string | null
  aboutImage: SanityImage | null
  aboutContent: PortableTextBlock[] | null
  quote: {
    text: string | null
    attribution: string | null
  } | null
  aerialImage: SanityImage | null
  videoUrl: string | null
  partnerWebsite: string | null
}

// =============================================================================
// CLIENT PAGE TYPES
// =============================================================================

export type ClientPage = {
  _id: string
  title: string
  slug: { current: string }
  pageTitle?: string
  markdownContent?: string
  noIndex?: boolean
}

export type EmailTemplate = {
  _id: string
  title: string
  subject: string
  htmlContent: string
  _createdAt?: string
  _updatedAt?: string
}
