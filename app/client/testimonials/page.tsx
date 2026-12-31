import { Testimonial } from '@/types'
import { client } from '@/lib/client'
import { UNPUBLISHED_DRAFTS_QUERY } from '@/lib/queries'
import { toPublicTestimonial } from '@/lib/testimonials/display-name'
import { ClientToolsNav } from '@/components/ClientToolsNav'
import { ContentTemplate, TestimonialsList } from '@/components'

async function getDraftTestimonials(): Promise<Testimonial[]> {
    const data = await client.fetch<Testimonial[]>(UNPUBLISHED_DRAFTS_QUERY, {}, { perspective: 'raw', useCdn: false })
    return data
}

export default async function ClientDraftTestimonials() {
  const testimonials = await getDraftTestimonials()

  console.log(testimonials)

  const title = 'Draft Client Testimonials'
  const heroData = {
    title,
    heroHeadline: 'Testimonials sent out to clients and not yet responded'
  }

  return (
    <>
    <ClientToolsNav />
    <ContentTemplate
          title={title}
          heroData={heroData}
        >
          <div className="pg-testimonials-inner">
                    {testimonials.length > 0 ? (
                      <TestimonialsList testimonials={testimonials.map(toPublicTestimonial)} />
                    ) : (
                      <p className="pg-testimonials-empty">
                        No Draft Testimonials available at this time.
                      </p>
                    )}
                  </div>
          </ContentTemplate>
    </>
  )
}
