import localFont from 'next/font/local'

/**
 * The property websites' brochure typography (/properties/*). Also loaded on the listing editor so
 * the floor plan reader's preview looks like the public unit block.
 *
 * Self-hosted (latin variable fonts from Google Fonts, SIL Open Font License) instead of
 * next/font/google: a bad Google Fonts response during a Vercel build failed the whole deploy.
 */
const cormorantGaramond = localFont({
  src: [
    { path: './fonts/cormorant-garamond-latin.woff2', weight: '300 700', style: 'normal' },
    { path: './fonts/cormorant-garamond-italic-latin.woff2', weight: '300 700', style: 'italic' },
  ],
  variable: '--pg-prop-serif',
  display: 'swap',
  fallback: ['Georgia', 'Times New Roman', 'serif'],
})

const jost = localFont({
  src: [{ path: './fonts/jost-latin.woff2', weight: '100 900', style: 'normal' }],
  variable: '--pg-prop-sans',
  display: 'swap',
  fallback: ['Helvetica Neue', 'Arial', 'sans-serif'],
})

/** Class names that define --pg-prop-serif and --pg-prop-sans for their subtree. */
export const PROPERTY_FONT_VARIABLES = `${cormorantGaramond.variable} ${jost.variable}`
