import { DocsLayout } from 'fumadocs-ui/layouts/spacious'

import { ChangelogDropdown } from '@/components/changelog-dropdown'
import { GitHubLink } from '@/components/github-link'
import { KKKLogo } from '@/components/kkk-logo'
import { MirrorSiteDropdown } from '@/components/mirror-site-dropdown'
import { getChangelog } from '@/lib/changelog'
import { baseOptions } from '@/lib/layout.shared'
import { source } from '@/lib/source'

export default async function Layout({ children }: { children: React.ReactNode }) {
  const changelogData = await getChangelog()
  const latestVersion = changelogData.v2.latest || 'v2.x.x'

  return (
    <DocsLayout
      tree={source.getPageTree()}
      {...baseOptions()}
      sidebar={{
        defaultOpenLevel: 5
      }}
      nav={{
        ...baseOptions().nav,
        title: <KKKLogo />
      }}
      links={[
        {
          type: 'custom',
          children: (
            <div className="flex w-full items-center justify-between gap-1">
              <ChangelogDropdown latestVersion={latestVersion} />
              <MirrorSiteDropdown />
              <GitHubLink />
            </div>
          )
        }
      ]}
    >
      {children}
    </DocsLayout>
  )
}
