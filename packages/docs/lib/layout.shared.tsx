import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared'

import { KKKLogo } from '@/components/kkk-logo'

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: <KKKLogo />,
      transparentMode: 'always'
    }
  }
}
