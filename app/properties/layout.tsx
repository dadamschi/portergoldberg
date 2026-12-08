import { Cormorant_Garamond, Jost } from 'next/font/google'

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

/** Property websites use their own brochure typography, scoped to /properties/*. */
export default function PropertiesLayout({ children }: { children: React.ReactNode }) {
  return <div className={`pg-prop-fonts ${serif.variable} ${sans.variable}`}>{children}</div>
}
