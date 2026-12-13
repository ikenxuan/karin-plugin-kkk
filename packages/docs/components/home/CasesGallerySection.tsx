'use client'

import Link from 'next/link'
import { useLayoutEffect, useRef } from 'react'

import { SHOWCASE_ITEMS, findTemplateRoute } from '@/lib/home-data'
import { getHomeGalleryPanelWidth, getHomeGalleryReadingTravel, scheduleHomeGalleryLayoutChange } from '@/lib/home-gallery-presentation'

import { TemplateShowcaseCard } from './TemplateShowcaseCard'

/** A continuous KTR gallery: template first, with only occasional links out to relevant docs. */
export function CasesGallerySection() {
  const sectionRef = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    const section = sectionRef.current
    if (!section) return
    let frame = 0

    const measure = () => {
      const viewportHeight = window.innerHeight
      const desktop = window.matchMedia('(min-width: 768px)').matches
      const updates = [...section.querySelectorAll<HTMLElement>('[data-home-gallery-frame]')].flatMap((galleryFrame) => {
        const preview = galleryFrame.querySelector<HTMLElement>('[data-ktr-preview-route]')
        const stage = galleryFrame.closest<HTMLElement>('[data-home-case-stage]')
        const track = galleryFrame.closest<HTMLElement>('[data-home-case-card]')
        const sticky = galleryFrame.closest<HTMLElement>('[data-home-gallery-sticky]')
        const ratio = Number(galleryFrame.dataset.ratio)
        const nativeHeight = Number(galleryFrame.dataset.homeTemplateHeightEstimate)
        if (!preview || !stage || !track || !sticky || ratio <= 0 || nativeHeight <= 0) return []
        const width =
          preview.clientWidth ||
          getHomeGalleryPanelWidth({
            stageWidth: stage.clientWidth,
            viewportHeight,
            ratio,
            role: 'primary',
            panelCount: 1,
            desktop
          })
        const height = preview.clientHeight || width / ratio
        const scale = width / 1440
        if (width <= 0 || height <= 0 || scale <= 0) return []
        return [
          {
            track,
            travel: getHomeGalleryReadingTravel(nativeHeight, height / scale, scale),
            stickyHeight: sticky.offsetHeight
          }
        ]
      })

      let changed = false
      for (const { track, travel, stickyHeight } of updates) {
        const nextTravel = `${travel}px`
        const nextStickyHeight = `${stickyHeight}px`
        if (
          track.style.getPropertyValue('--home-read-travel') === nextTravel &&
          track.style.getPropertyValue('--home-sticky-height') === nextStickyHeight
        ) {
          continue
        }
        track.style.setProperty('--home-read-travel', nextTravel)
        track.style.setProperty('--home-sticky-height', nextStickyHeight)
        changed = true
      }

      if (changed) scheduleHomeGalleryLayoutChange()
    }

    const scheduleMeasure = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }

    measure()
    window.addEventListener('resize', scheduleMeasure, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', scheduleMeasure)
    }
  }, [])

  return (
    <section ref={sectionRef} id="showcase" data-home-gallery className="relative z-10 overflow-x-clip px-[4vw] pt-[24svh] pb-[65svh]">
      <div data-home-gallery-grid className="relative grid grid-cols-1 items-start gap-y-14 md:grid-cols-12 md:gap-x-[4vw] md:gap-y-[12vw]">
        {SHOWCASE_ITEMS.map((item, index) => {
          const template = findTemplateRoute(item.templateRoute)
          if (!template) return null
          return (
            <div key={item.id} className={`relative min-w-0 ${item.colClass}`}>
              <TemplateShowcaseCard item={item} template={template} index={index} />
              {item.docLink && (
                <Link
                  href={item.docLink.href}
                  data-home-reveal
                  className="group mt-4 inline-flex min-h-11 items-center gap-3 rounded-full border border-white/15 bg-[#161616]/65 px-4 py-2 text-xs font-medium tracking-[0.04em] text-white/75 backdrop-blur-md transition-[border-color,background-color,color,transform] duration-200 hover:-translate-y-0.5 hover:border-white/30 hover:bg-[#202020]/80 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white motion-reduce:transform-none motion-reduce:transition-none md:mt-5 md:px-5 md:text-sm"
                >
                  <span>{item.docLink.label}</span>
                  <svg
                    className="size-3 fill-none stroke-current transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 motion-reduce:transition-none"
                    viewBox="0 0 12 12"
                    aria-hidden="true"
                    strokeWidth="1.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M2 10 10 2M4 2h6v6" />
                  </svg>
                </Link>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
