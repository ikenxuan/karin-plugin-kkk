'use client'

import { RootProvider } from 'fumadocs-ui/provider/next'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

import SearchDialog from '@/components/search'
import { getSiteTheme } from '@/lib/site-theme'

export function SiteProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname()

  return (
    <RootProvider theme={getSiteTheme(pathname)} search={{ SearchDialog }}>
      {children}
    </RootProvider>
  )
}
