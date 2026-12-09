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
  statusType: 'active' | 'coming' | 'sold' | 'underContract'
  image?: SanityImage
  brochureUrl?: string
  isHalcyonProject?: boolean
  units?: number
  featured?: boolean
  featuredOrder?: number
  /** Set only when the listing has a public detail page (detailPageEnabled && slug) */
  detailSlug?: string
}

export type ListingGalleryImage = SanityImage & { _key: string }

export type ListingDetailPage = {
  overview?: { show?: boolean; description?: string }
  features?: { show?: boolean; items?: string[] }
  gallery?: { show?: boolean }
  floorPlans?: { show?: boolean; images?: ListingGalleryImage[] }
  video?: { show?: boolean; url?: string }
  brochure?: { show?: boolean }
  contact?: { show?: boolean }
}

/** Listing as rendered on /inventory/[slug] */
export type ListingDetail = Omit<Listing, 'detailSlug'> & {
  slug: string
  _updatedAt: string
  gallery?: ListingGalleryImage[]
  detailPage?: ListingDetailPage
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

export type HalcyonPageData = {
  title: string
  heroLogo?: SanityImage
  heroHeadline?: string
  aboutHeadline?: string
  aboutImage?: SanityImage
  aboutContent?: PortableTextBlock[]
  quote?: {
    text?: string
    attribution?: string
  }
  aerialImage?: SanityImage
  videoUrl?: string
  partnerWebsite?: string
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
