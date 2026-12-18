import localFont from 'next/font/local'

/**
 * Brochure typography for the property pages (/inventory/[slug], /inventory/[slug]/[unit]):
 * Cormorant Garamond for display, Jost for text. Self-hosted latin variable fonts (SIL Open Font
 * License) via next/font/local, so a build never depends on Google Fonts.
 */
const cormorantGaramond = localFont({
  src: [
    { path: './fonts/cormorant-garamond-latin.woff2', weight: '300 700', style: 'normal' },
    { path: './fonts/cormorant-garamond-italic-latin.woff2', weight: '300 700', style: 'italic' },
  ],
  variable: '--pg-bro-serif',
  display: 'swap',
  fallback: ['Georgia', 'Times New Roman', 'serif'],
})

const jost = localFont({
  src: [{ path: './fonts/jost-latin.woff2', weight: '100 900', style: 'normal' }],
  variable: '--pg-bro-sans',
  display: 'swap',
  fallback: ['Helvetica Neue', 'Arial', 'sans-serif'],
})

/** Class names that define --pg-bro-serif and --pg-bro-sans for their subtree (the `.pg-bro` wrapper). */
export const PROPERTY_FONT_VARIABLES = `${cormorantGaramond.variable} ${jost.variable}`
