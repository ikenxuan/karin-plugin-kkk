'use client'

import { cn } from '@/lib/cn'
import { KKK_LOGO_PATHS } from '@/lib/kkk-logo'

import { GlowImage } from './GlowImage'

interface HeroUILogoProps {
  className?: string
  size?: number
  height?: number
  width?: number
}

export const KKKLogo = ({ className }: HeroUILogoProps) => {
  return (
    <>
      <div className="flex items-center gap-2">
        <GlowImage glowStrength={1} blurRadius={15} darkOnly>
          <svg
            id="114514"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 178.23 178.23"
            className={cn('w-auto h-7', className)}
            aria-hidden="true"
            fill="none"
          >
            {KKK_LOGO_PATHS.map((d) => (
              <path key={d} fill="currentColor" d={d} />
            ))}
          </svg>
        </GlowImage>

        <div className="flex flex-col items-start">
          <span className="text-[10px] font-semibold uppercase opacity-70">karin-plugin</span>
          <span className="text-base font-bold leading-tight">kkk</span>
        </div>
      </div>
    </>
  )
}
