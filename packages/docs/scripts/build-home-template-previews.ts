import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  CAPABILITY_STATS,
  CORE_CAPABILITIES_LIST,
  getHomeTemplatePreviewFilename,
  KTR_TEMPLATE_ROUTES,
  PLATFORM_TICKER,
  SHOWCASE_ITEMS
} from '../lib/home-data'
import {
  collectKtrTemplateGlyphs,
  compileHomeTemplateStyles,
  generateHomeTemplateFonts,
  getHomeTemplateFontData,
  renderHomeTemplatePreview
} from '../lib/home-template-preview'
import { generateHomeTemplateFixtures } from './home-template-mocks'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(SCRIPT_DIR, '../../..')
const PREVIEW_ROOT = path.join(REPO_ROOT, 'packages/docs/public/home-template-previews')
const STYLE_PATH = path.join(REPO_ROOT, 'packages/core/ktr/template/style.css')
const layout = await readFile(path.join(REPO_ROOT, 'packages/core/ktr/template/components/DefaultLayout.tsx'), 'utf8')
const templateSources = await collectKtrTemplateGlyphs()
const homeTemplateFixtures = await generateHomeTemplateFixtures()

const glyphs = Array.from(
  new Set(
    [
      layout,
      templateSources,
      ...Object.values(homeTemplateFixtures).map((fixture) => JSON.stringify(fixture)),
      JSON.stringify({ KTR_TEMPLATE_ROUTES, PLATFORM_TICKER, SHOWCASE_ITEMS, CAPABILITY_STATS, CORE_CAPABILITIES_LIST })
    ].join('')
  )
).join('')

await mkdir(PREVIEW_ROOT, { recursive: true })
await generateHomeTemplateFonts(glyphs)

const stylesheet = await compileHomeTemplateStyles('/home-template-fonts')
await writeFile(path.join(PREVIEW_ROOT, 'style.css'), stylesheet)

let nextIndex = 0
const workers = Array.from({ length: 3 }, async () => {
  while (nextIndex < KTR_TEMPLATE_ROUTES.length * 2) {
    const index = nextIndex++
    const template = KTR_TEMPLATE_ROUTES[Math.floor(index / 2)]!
    const theme = index % 2 === 0 ? 'light' : 'dark'
    const markup = await renderHomeTemplatePreview(template.route, theme)
    await writeFile(path.join(PREVIEW_ROOT, getHomeTemplatePreviewFilename(template.route, theme)), markup)
    if (theme === 'dark') {
      const compactCss = await compileHomeTemplateStyles('/home-template-fonts', template.route)
      const fontNames = [
        ...new Set([...compactCss.matchAll(/url\(['"]?\/home-template-fonts\/([^'"\s)]+__harmony-[^'"\s)]+)/g)].map((match) => match[1]!))
      ]
      await Promise.all(
        fontNames.map(async (filename) => {
          const font = await getHomeTemplateFontData(filename)
          if (!font) throw new Error(`Missing KTR font subset: ${filename}`)
          await writeFile(path.join(PREVIEW_ROOT, '../home-template-fonts', filename), font)
        })
      )
      const filename = getHomeTemplatePreviewFilename(template.route, theme).replace(/\.html$/, '.css')
      await writeFile(path.join(PREVIEW_ROOT, filename), compactCss)
    }
  }
})

await Promise.all(workers)
console.log(`Built ${KTR_TEMPLATE_ROUTES.length * 2} KTR page previews with checked-in template/style.css source at ${STYLE_PATH}`)
