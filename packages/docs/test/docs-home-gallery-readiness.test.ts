import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { SHOWCASE_ITEMS } from '../lib/home-data'

const docsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const docsRequire = createRequire(path.join(docsRoot, 'package.json'))

describe('complete gallery readiness before unrestricted homepage scrolling', () => {
  it('includes every actual gallery card in the readiness barrier, including a fast jump to the last card', async () => {
    const { build } = docsRequire('esbuild') as typeof import('esbuild')
    const bundle = await build({
      stdin: {
        contents: `
          import { createElement } from 'react'
          import { TemplateShowcaseCard } from './components/home/TemplateShowcaseCard'
          import { SHOWCASE_ITEMS, findTemplateRoute } from './lib/home-data'
          export const cards = SHOWCASE_ITEMS.map((item, index) =>
            createElement(TemplateShowcaseCard, { key: item.id, item, index, template: findTemplateRoute(item.templateRoute) }))
        `,
        resolveDir: docsRoot,
        loader: 'tsx'
      },
      alias: { '@': docsRoot },
      bundle: true,
      write: false,
      platform: 'node',
      format: 'cjs',
      jsx: 'automatic',
      external: ['react', 'react/*', 'react-dom', 'react-dom/*'],
      logLevel: 'silent'
    })
    const runtime = { exports: {} as { cards?: unknown[] } }
    const evaluate = new Function('require', 'module', 'exports', bundle.outputFiles[0]!.text)
    evaluate(docsRequire, runtime, runtime.exports)
    const { createElement } = docsRequire('react')
    const { renderToStaticMarkup } = docsRequire('react-dom/server')
    const html: string = renderToStaticMarkup(createElement('div', {}, runtime.exports.cards))
    const frames = html.match(/<span\b[^>]*data-home-gallery-frame[^>]*>/g) ?? []

    expect(frames).toHaveLength(SHOWCASE_ITEMS.length)
    expect(frames.filter((frame) => frame.includes('data-home-gallery-critical'))).toHaveLength(SHOWCASE_ITEMS.length)
    expect(frames.at(-1)).toContain('data-home-gallery-critical')

    const captions = html.match(/<figcaption\b[^>]*>/g) ?? []
    expect(captions).toHaveLength(SHOWCASE_ITEMS.length)
    expect(captions.every((caption) => caption.includes('data-home-reveal'))).toBe(true)
  }, 30_000)
})
