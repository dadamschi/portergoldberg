import { Cormorant_Garamond, Jost } from 'next/font/google'

/**
 * The property websites' brochure typography (/properties/*). Also loaded on the listing editor so
 * the floor plan reader's preview looks like the public unit block.
 */
const serif = Cormorant_Garamond({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  style: ['normal', 'italic'],
  variable: '--pg-prop-serif',
  display: 'swap',
})

const sans = Jost({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600'],
  variable: '--pg-prop-sans',
  display: 'swap',
})

/** Class names that define --pg-prop-serif and --pg-prop-sans for their subtree. */
export const PROPERTY_FONT_VARIABLES = `${serif.variable} ${sans.variable}`
