import { PROPERTY_FONT_VARIABLES } from '@/lib/property-fonts'

/** Property websites use their own brochure typography, scoped to /properties/*. */
export default function PropertiesLayout({ children }: { children: React.ReactNode }) {
  return <div className={`pg-prop-fonts ${PROPERTY_FONT_VARIABLES}`}>{children}</div>
}
