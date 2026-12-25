import { DocsLayout } from 'fumadocs-ui/layouts/spacious'
import { DocsBody, DocsPage } from 'fumadocs-ui/layouts/spacious/page'

import { ChangelogDropdown } from '@/components/changelog-dropdown'
import { ChangelogViewer } from '@/components/changelog-viewer'
import { GitHubLink } from '@/components/github-link'
import { KKKLogo } from '@/components/kkk-logo'
import { MirrorSiteDropdown } from '@/components/mirror-site-dropdown'
import { getChangelog } from '@/lib/changelog'
import { baseOptions } from '@/lib/layout.shared'
import { source } from '@/lib/source'

export default async function ChangelogPage({ searchParams }: { searchParams: Promise<{ version?: string }> }) {
  const { version } = await searchParams
  const changelogs = await getChangelog()
  const latestVersion = changelogs.v2.latest || 'v2.x.x'

  const currentVersion = version || 'v2'

  let displayItems = changelogs.all
  if (currentVersion === 'v2') {
    displayItems = changelogs.all.filter((item) => item.version.startsWith('2.'))
  } else if (currentVersion === 'v1') {
    displayItems = changelogs.all.filter((item) => item.version.startsWith('1.'))
  } else if (currentVersion === 'v0') {
    displayItems = changelogs.all.filter((item) => item.version.startsWith('0.'))
  }

  const toc = displayItems.map((item) => ({
    title: `v${item.version}`,
    url: `#version-${item.version}`,
    depth: 2
  }))

  return (
    <DocsLayout
      tree={source.getPageTree()}
      {...baseOptions()}
      nav={{
        ...baseOptions().nav,
        title: <KKKLogo />
      }}
      links={[
        {
          type: 'custom',
          children: (
            <div className="flex w-full items-center justify-between gap-1">
              <ChangelogDropdown latestVersion={latestVersion} currentVersion={currentVersion} />
              <MirrorSiteDropdown />
              <GitHubLink />
            </div>
          )
        }
      ]}
    >
      <DocsPage toc={toc} tableOfContent={{ footer: null }}>
        <DocsBody>
          <ChangelogViewer items={displayItems} />
        </DocsBody>
      </DocsPage>
    </DocsLayout>
  )
}
