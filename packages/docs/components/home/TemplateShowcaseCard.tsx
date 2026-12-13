'use client'

import type { CSSProperties } from 'react'

import type { KtrTemplateRoute, ShowcaseMediaItem } from '@/lib/home-data'

import { KtrTemplatePreview } from './KtrTemplatePreview'

interface TemplateShowcaseCardProps {
  item: ShowcaseMediaItem
  template: KtrTemplateRoute
  index: number
}

/** Keep the original KTR frame as the feature: one authentic template, followed by the next on page scroll. */
export function TemplateShowcaseCard({ item, template, index }: TemplateShowcaseCardProps) {
  const panel = item.panels[0]
  if (!panel) return null

  const panelAspect = { '--panel-ratio': panel.aspectRatio } as CSSProperties
  const panelClass =
    'absolute left-1/2 top-1/2 z-20 aspect-[var(--panel-ratio)] w-[min(100%,calc(70svh*var(--panel-ratio)))] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-[inherit] bg-transparent [backface-visibility:hidden]'
  const startsAt = Number(/md:col-start-(\d+)/.exec(item.colClass)?.[1] ?? 1)

  return (
    <figure
      data-home-case-card={item.id}
      className="relative m-0 h-[calc(var(--home-sticky-height,75svh)+var(--home-read-travel,0px))] w-full min-w-0 self-start"
      style={{ '--home-read-travel': '0px' } as CSSProperties}
    >
      <div data-home-gallery-sticky className="sticky top-[10svh]">
        <p
          data-home-reveal="lines"
          data-home-gallery-scroll-copy
          className={`pointer-events-none absolute top-[28svh] z-20 m-0 hidden w-[min(24vw,380px)] text-pretty text-[clamp(28px,3vw,44px)] font-medium leading-[1.25] tracking-[-0.045em] text-white/90 md:block ${
            startsAt <= 3 ? 'left-[calc(100%+1vw)] text-left' : 'right-[calc(100%+1vw)] text-right'
          }`}
        >
          {item.phrase}
        </p>
        <div data-home-case-frame className="relative z-10 block w-full">
          <span data-home-case-stage className="relative block h-[72svh] w-full overflow-visible">
            <span
              data-home-gallery-frame
              data-home-template-panel="primary"
              data-home-template-height-estimate={item.templateHeight}
              data-home-gallery-critical
              data-depth={panel.depth}
              data-ratio={panel.aspectRatio}
              className={panelClass}
              style={panelAspect}
            >
              <span data-home-gallery-media className="absolute inset-0 block overflow-hidden rounded-[inherit]">
                <KtrTemplatePreview
                  template={template}
                  aspectRatio={panel.aspectRatio}
                  className="h-full w-full"
                  scrollWithPage
                  preload
                  label={panel.label}
                />
              </span>
            </span>
          </span>
        </div>
        <figcaption
          data-home-reveal
          className="relative z-20 mt-4 flex min-h-6 items-center gap-3 text-sm font-medium uppercase leading-[1.35] tracking-[0.025em] text-white/60 md:mt-5 md:text-lg lg:text-[clamp(20px,1.45vw,24px)]"
        >
          <span className="font-mono text-xs tabular-nums text-white/35 md:text-sm">{String(index + 1).padStart(2, '0')}</span>
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-white/55" />
          <span>{item.platform}</span>
          <span aria-hidden="true" className="text-white/25">
            /
          </span>
          <span className="text-white/80">{item.label}</span>
        </figcaption>
      </div>
    </figure>
  )
}
