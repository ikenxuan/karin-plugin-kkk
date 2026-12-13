import { existsSync, readFileSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { fileURLToPath, pathToFileURL } from 'node:url'

import tailwindPostcss from '@tailwindcss/postcss'
import { build, type Loader, type Plugin } from 'esbuild'
import { imageSizeFromFile } from 'image-size/fromFile'
import postcss from 'postcss'

import { generateHomeTemplateMock, getHomeTemplateContext } from '../scripts/home-template-mocks'
import { KTR_TEMPLATE_ROUTES } from './home-data'

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(CURRENT_DIR, '../../..')
const CORE_ROOT = path.join(REPO_ROOT, 'packages/core')
const KTR_TEMPLATE_ROOT = path.join(CORE_ROOT, 'ktr/template')
const TEMPLATE_STYLE_PATH = path.join(KTR_TEMPLATE_ROOT, 'style.css')
const RICH_TEXT_ROOT = path.join(REPO_ROOT, 'packages/richtext/src')
const HOME_FONT_ROOT = path.join(REPO_ROOT, 'packages/docs/public/home-template-fonts')
const coreRequire = createRequire(path.join(CORE_ROOT, 'package.json'))
const docsRequire = createRequire(path.join(REPO_ROOT, 'packages/docs/package.json'))
const harmonyFontDirectory = path.join(path.dirname(coreRequire.resolve('@lobehub/webfont-harmony-sans-sc/css/index-full.css')), '../fonts')
const geistFontDirectory = path.join(path.dirname(coreRequire.resolve('@lobehub/webfont-geist-mono/css/index.css')), '../fonts')
const subsetFontPaths = new Map<string, string>(
  [
    'harmony-thin.woff2',
    'harmony-light.woff2',
    'harmony-regular.woff2',
    'harmony-medium.woff2',
    'harmony-bold.woff2',
    'harmony-black.woff2',
    'geist-mono.woff2',
    'geist-mono-italic.woff2',
    'geist-mono-bold.woff2',
    'geist-mono-bold-italic.woff2',
    'bilifont.1.woff2',
    'bilifont.2.woff2',
    'fansmedal-num.1.woff2'
  ].map((filename) => [filename, path.join(HOME_FONT_ROOT, filename)])
)
const sourceFontPaths = new Map<string, string>([
  ['harmony-thin.woff2', path.join(harmonyFontDirectory, 'HarmonyOS_Sans_SC_Thin.woff2')],
  ['harmony-light.woff2', path.join(harmonyFontDirectory, 'HarmonyOS_Sans_SC_Light.woff2')],
  ['harmony-regular.woff2', path.join(harmonyFontDirectory, 'HarmonyOS_Sans_SC_Regular.woff2')],
  ['harmony-medium.woff2', path.join(harmonyFontDirectory, 'HarmonyOS_Sans_SC_Medium.woff2')],
  ['harmony-bold.woff2', path.join(harmonyFontDirectory, 'HarmonyOS_Sans_SC_Bold.woff2')],
  ['harmony-black.woff2', path.join(harmonyFontDirectory, 'HarmonyOS_Sans_SC_Black.woff2')],
  ['geist-mono.woff2', path.join(geistFontDirectory, 'GeistMono-Regular.otf')],
  ['geist-mono-italic.woff2', path.join(geistFontDirectory, 'GeistMono-Italic.otf')],
  ['geist-mono-bold.woff2', path.join(geistFontDirectory, 'GeistMono-Bold.otf')],
  ['geist-mono-bold-italic.woff2', path.join(geistFontDirectory, 'GeistMono-BoldItalic.otf')],
  ['bilifont.1.woff2', path.join(KTR_TEMPLATE_ROOT, '../font/bilifont/bilifont.1.woff2')],
  ['bilifont.2.woff2', path.join(KTR_TEMPLATE_ROOT, '../font/bilifont/bilifont.2.woff2')],
  ['fansmedal-num.1.woff2', path.join(KTR_TEMPLATE_ROOT, '../font/fansmedal-num/fansmedal-num.1.woff2')]
])

type HomePreviewTheme = 'light' | 'dark'
type TemplateDefinition = { component: unknown }
type RuntimeModule = { exports: { default?: TemplateDefinition } }

const routeNames = new Set(KTR_TEMPLATE_ROUTES.map(({ route }) => route))
const templateBundleCache = new Map<string, Promise<unknown>>()
const templateCssCache = new Map<string, Promise<string>>()
const templateFontCache = new Map<string, Promise<Buffer>>()
const templateGlyphCache = new Map<string, Promise<string>>()
let mediaDimensions: Promise<Record<string, [number, number]>> | undefined

/** Read only asset metadata at build time; no original image bytes enter the preview. */
const getMediaDimensions = () => {
  if (mediaDimensions) return mediaDimensions
  const assetRoot = path.join(CORE_ROOT, 'resources')
  const collect = async (directory: string): Promise<[string, [number, number]][]> => {
    const entries = await readdir(directory, { withFileTypes: true })
    const dimensions = await Promise.all(
      entries.map(async (entry): Promise<[string, [number, number]][]> => {
        const assetPath = path.join(directory, entry.name)
        if (entry.isDirectory()) return collect(assetPath)
        if (!/\.(?:png|svg|webp|jpe?g|gif)$/i.test(entry.name)) return []
        const { width, height } = await imageSizeFromFile(assetPath)
        return [[`/${path.relative(assetRoot, assetPath).replaceAll(path.sep, '/')}`, [width, height]]]
      })
    )
    return dimensions.flat()
  }
  mediaDimensions = collect(path.join(assetRoot, 'image')).then(Object.fromEntries)
  return mediaDimensions
}

const makeMediaPlaceholderPlugin = (): Plugin => ({
  name: 'kkk-home-ktr-media-placeholders',
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /^@ikenxuan\/qrcode$/ }, () => ({
      path: 'kkk-home-qrcode-placeholder',
      namespace: 'kkk-home-qrcode'
    }))

    pluginBuild.onLoad({ filter: /.*/, namespace: 'kkk-home-qrcode' }, () => ({
      loader: 'js',
      contents: 'export const generateSync = () => ""'
    }))

    pluginBuild.onResolve({ filter: /^virtual:kkk-home-media-placeholder$/ }, () => ({
      path: 'kkk-home-media-placeholder',
      namespace: 'kkk-home-media'
    }))

    pluginBuild.onLoad({ filter: /.*/, namespace: 'kkk-home-media' }, async () => ({
      loader: 'js',
      contents: `
        import * as React from 'react'
        import { seedFromString } from '@outpacelabs/avatars'
        import { createHomeDitherCellsMarkup, createHomeMeshGradientMarkup, createHomeQrCodeMarkup, isHomeAvatarMedia, isHomeQrMedia } from './home-generated-media'
        const localDimensions = ${JSON.stringify(await getMediaDimensions())}
        export default function KtrHomeMediaPlaceholder(props) {
          const { alt = '', className = '', style = {}, src = '', width, height } = props
          const dimensions = typeof src === 'string' && /^https?:\\/\\/skeleton\\.invalid\\/(\\d+)\\/(\\d+)\\//.exec(src)
          const [naturalWidth, naturalHeight] = dimensions ? [Number(dimensions[1]), Number(dimensions[2])] : localDimensions[src] || [256, 256]
          const isQrCode = isHomeQrMedia(String(src), String(alt), String(className))
          const isAvatar = isHomeAvatarMedia(String(src), String(alt), String(className))
          const seed = String(src || alt || className)
          const markup = isQrCode ? createHomeQrCodeMarkup(seed) : isAvatar
            ? createHomeDitherCellsMarkup(seed, Math.min(naturalWidth, naturalHeight))
            : createHomeMeshGradientMarkup(seed)
          // Map the library's square artwork into the full intrinsic media canvas without stretching it.
          const artwork = isQrCode ? markup : '<svg width="' + naturalWidth + '" height="' + naturalHeight + '" viewBox="0 0 256 256" preserveAspectRatio="xMidYMid slice">' + markup + '</svg>'
          // An inline SVG preserves intrinsic sizing in auto-sized/flex slots just like the original img.
          return React.createElement('svg', {
            className: ('ktr-home-media-placeholder [:where(&)]:max-w-full [:where(&)]:h-auto ' + className).trim(),
            width: width ?? naturalWidth,
            height: height ?? naturalHeight,
            viewBox: '0 0 ' + naturalWidth + ' ' + naturalHeight,
            preserveAspectRatio: 'xMidYMid slice',
            focusable: 'false',
            style: {
              ...style,
              backgroundColor: 'transparent'
            },
            'data-ktr-media-placeholder': '',
            'data-ktr-media-generator': isQrCode ? 'qr-matrix' : isAvatar ? 'ordered-dither' : 'mesh-gradient',
            'data-ktr-media-seed': seedFromString(seed),
            ...(isQrCode ? { 'data-ktr-qr-placeholder': '' } : {}),
            ...(isAvatar ? { 'data-ktr-avatar-dither': '' } : {}),
            dangerouslySetInnerHTML: { __html: artwork },
            ...(alt && !props['aria-hidden'] ? { role: 'img', 'aria-label': alt } : { 'aria-hidden': 'true' })
          })
        }
      `,
      resolveDir: CURRENT_DIR
    }))

    pluginBuild.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, async ({ path: filePath }) => {
      if (!filePath.startsWith(KTR_TEMPLATE_ROOT + path.sep) && !filePath.startsWith(RICH_TEXT_ROOT + path.sep)) return undefined

      const source = await readFile(filePath, 'utf8')
      let transformed = source.replace(/<img(?=[\s/>])/g, '<KtrHomeMediaPlaceholder')
      const normalizedFilePath = filePath.replaceAll('\\', '/')
      if (normalizedFilePath.endsWith('/bilibili/components/shared.tsx')) {
        transformed = transformed.replace(
          "backgroundImage: `url('${proxyImageUrl(data.card_url)}')`",
          "backgroundImage: 'radial-gradient(ellipse at 21% 24%, rgba(251, 114, 153, .36), transparent 40%), radial-gradient(ellipse at 78% 76%, rgba(255, 200, 216, .24), transparent 44%), linear-gradient(137deg, #302b35, #14151b 62%, #29212a)'"
        )
      }
      if (transformed.includes('import.meta.url')) {
        transformed = transformed.replaceAll('import.meta.url', JSON.stringify(pathToFileURL(filePath).href))
      }
      if (filePath.endsWith(`${path.sep}QRCodeWithAvatar.tsx`)) {
        // QR is part of the KTR composition, but the homepage only needs its original square slot.
        // Skip avatar network reads and 1000px QR bitmap generation; the img shim paints the CSS gradient.
        transformed = transformed
          .replace('await loadQRCodeAvatar(props.avatarUrl)', 'undefined')
          .replace('generateQRCode(value, useDarkTheme, avatar)', "'https://skeleton.invalid/1024/1024/qr-code-' + encodeURIComponent(value)")
      }
      if (normalizedFilePath.endsWith('/bilibili/qrcodeImg/components/qrcodeImg.tsx')) {
        transformed = transformed.replace('此二维码 120 秒内有效，请及时扫码登录。', '二维码样式示意 · 实际登录码由 Core 实时生成。')
      }
      if (source === transformed) {
        return { contents: source, loader: (path.extname(filePath).slice(1) || 'ts') as Loader, resolveDir: path.dirname(filePath) }
      }

      return {
        contents: `import KtrHomeMediaPlaceholder from 'virtual:kkk-home-media-placeholder'\n${transformed}`,
        loader: (path.extname(filePath).slice(1) || 'tsx') as Loader,
        resolveDir: path.dirname(filePath)
      }
    })
  }
})

const getTemplateModule = (route: string): Promise<unknown> => {
  const cached = templateBundleCache.get(route)
  if (cached) return cached

  const bundle = build({
    absWorkingDir: KTR_TEMPLATE_ROOT,
    entryPoints: [path.join(KTR_TEMPLATE_ROOT, route, 'index.tsx')],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    packages: 'bundle',
    external: ['react', 'react/*', 'react-dom', 'react-dom/*'],
    plugins: [makeMediaPlaceholderPlugin()],
    logLevel: 'silent'
  }).then((result) => {
    const javascript = result.outputFiles[0]?.text
    if (!javascript) throw new Error(`KTR 模板 ${route} 没有生成服务端代码`)

    const runtimeModule: RuntimeModule = { exports: {} }
    const loadBundle = new Function('require', 'module', 'exports', javascript) as (
      require: NodeRequire,
      module: RuntimeModule,
      exports: RuntimeModule['exports']
    ) => void
    loadBundle(coreRequire, runtimeModule, runtimeModule.exports)
    return runtimeModule.exports.default?.component
  })

  templateBundleCache.set(route, bundle)
  void bundle.catch(() => templateBundleCache.delete(route))
  return bundle
}

const renderToHtml = (component: unknown, data: unknown, theme: HomePreviewTheme) => {
  const React = coreRequire('react') as { createElement: (type: unknown, props: Record<string, unknown>) => unknown }
  const { renderToPipeableStream } = coreRequire('react-dom/server') as {
    renderToPipeableStream: (
      node: unknown,
      options: {
        onAllReady: () => void
        onShellError: (error: Error) => void
        onError: (error: Error) => void
      }
    ) => { pipe: (destination: NodeJS.WritableStream) => void; abort: () => void }
  }

  return new Promise<string>((resolve, reject) => {
    const stream = new PassThrough()
    let html = ''
    stream.setEncoding('utf8')
    stream.on('data', (chunk: string) => {
      html += chunk
    })
    stream.on('error', reject)
    stream.on('end', () =>
      resolve(html.replace(/<link rel="preload" as="image" href="https:\/\/skeleton\.invalid\/[^\"]*"\s*\/?\s*>/g, ''))
    )

    const renderer = renderToPipeableStream(
      React.createElement(component, {
        data,
        ctx: {
          ...getHomeTemplateContext(),
          theme: { mode: theme }
        }
      }),
      {
        onAllReady: () => renderer.pipe(stream),
        onShellError: reject,
        onError: (error) => {
          // React reports recoverable async component errors separately while still streaming fallbacks.
          if (!html) reject(error)
        }
      }
    )
  })
}

/** SSR 原始 KTR 页面组件；仅媒体字节被虚拟成纯 CSS 弥散渐变节点。 */
export async function renderHomeTemplatePreview(route: string, theme: HomePreviewTheme = 'dark'): Promise<string> {
  if (!routeNames.has(route)) {
    throw new Error(`Unknown KTR template route: ${route}`)
  }

  const component = await getTemplateModule(route)
  if (!component) throw new Error(`KTR 模板 ${route} 没有默认组件`)

  const data = await generateHomeTemplateMock(route)
  return renderToHtml(component, data, theme)
}

/** Tailwind 在内存中编译 KTR 原样式；隔离由预览 iframe 提供，不改写 KTR 选择器。 */
export function compileHomeTemplateStyles(fontBasePath = '/api/home-template/fonts', route?: string): Promise<string> {
  const normalizedFontBasePath = fontBasePath.replace(/\/$/, '')
  const cacheKey = `${normalizedFontBasePath}:${route ?? '*'}`
  const cached = templateCssCache.get(cacheKey)
  if (cached) return cached

  const compiling = (async () => {
    const originalCss = readFileSync(TEMPLATE_STYLE_PATH, 'utf8')
    const tailwindPath = docsRequire.resolve('tailwindcss/index.css').replaceAll(path.sep, '/')
    const fontStylePaths = [
      coreRequire.resolve('@lobehub/webfont-harmony-sans-sc/css/index-full.css'),
      coreRequire.resolve('@lobehub/webfont-geist-mono/css/index.css')
    ]
    const imports = [tailwindPath, ...fontStylePaths.map((filePath: string) => filePath.replaceAll(path.sep, '/'))]
      .map((filePath, index) => `@import '${filePath}'${route && index === 0 ? ' source(none)' : ''};`)
      .join('\n')
    let sourceCss = originalCss.replace("@import 'tailwindcss';", imports)
    let usedClasses: Set<string> | undefined
    if (route) {
      const markup = (await Promise.all([renderHomeTemplatePreview(route, 'light'), renderHomeTemplatePreview(route, 'dark')])).join('')
      const classes = [...new Set([...markup.matchAll(/\bclass="([^"]*)"/g)].flatMap((match) => match[1]!.split(/\s+/)))].join(' ')
      const decodedClasses = classes
        .replaceAll('&quot;', '"')
        .replaceAll('&#x27;', "'")
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&amp;', '&')
      usedClasses = new Set(decodedClasses.split(/\s+/))
      sourceCss = `${sourceCss.replace(/@source\s+[^;]+;/g, '')}\n@source inline(${JSON.stringify(decodedClasses)});`
    }
    // Match Tailwind's img reset on the SVG placeholder, below all original template utility classes.
    const cssWithResolvedTailwind = `${sourceCss}\n@source inline("[:where(&)]:max-w-full [:where(&)]:h-auto");`
    const result = await postcss([tailwindPostcss({ base: KTR_TEMPLATE_ROOT })]).process(cssWithResolvedTailwind, {
      from: TEMPLATE_STYLE_PATH,
      map: false
    })
    if (usedClasses) {
      const classes = usedClasses
      // HeroUI's full component layer is imported by KTR. Keep a component rule only when
      // its classes occur in this original SSR document; preserve theme, reset and all utilities.
      result.root.walkAtRules('layer', (layer) => {
        if (layer.params !== 'components') return
        layer.each((node) => {
          if (node.type !== 'rule') return
          const used = node.selector.split(',').some((selector) => {
            const tokens = [...selector.matchAll(/\.([\w-]+)/g)].map((match) => match[1]!)
            return tokens.length === 0 || tokens.every((token) => classes.has(token))
          })
          if (!used) node.remove()
        })
      })
    }
    const servedFonts = new Map<string, string>([
      ...(['Thin', 'Light', 'Regular', 'Medium', 'Bold', 'Black'] as const).flatMap((weight) => [
        [`HarmonyOS_Sans_SC_${weight}.woff2`, `harmony-${weight.toLowerCase()}.woff2`] as const,
        [`HarmonyOS_Sans_SC_${weight}.woff`, `harmony-${weight.toLowerCase()}.woff2`] as const
      ]),
      ['GeistMono-Regular.otf', 'geist-mono.woff2'],
      ['GeistMono-Italic.otf', 'geist-mono-italic.woff2'],
      ['GeistMono-Bold.otf', 'geist-mono-bold.woff2'],
      ['GeistMono-BoldItalic.otf', 'geist-mono-bold-italic.woff2'],
      ['bilifont.1.woff2', 'bilifont.1.woff2'],
      ['bilifont.2.woff2', 'bilifont.2.woff2'],
      ['fansmedal-num.1.woff2', 'fansmedal-num.1.woff2']
    ])
    const withServedFonts = result.root
      .toString()
      .replace(/url\((['"]?)([^'")]+)\1\)(?:\s*format\((['"])([^'")]+)\3\))?/g, (match, _quote: string, reference: string) => {
        const filename = path.posix.basename(reference.split(/[?#]/, 1)[0]!)
        let servedFilename = servedFonts.get(filename)
        if (route && servedFilename?.startsWith('harmony-')) servedFilename = `${route.replaceAll('/', '--')}__${servedFilename}`
        return servedFilename ? `url('${normalizedFontBasePath}/${encodeURIComponent(servedFilename)}') format('woff2')` : match
      })

    return withServedFonts
  })()

  templateCssCache.set(cacheKey, compiling)
  void compiling.catch(() => {
    templateCssCache.delete(cacheKey)
  })
  return compiling
}

/** 安全只读模板字体；不接受路径，只允许仓库内已安装字体目录的白名单文件。 */
export function getHomeTemplateFontPath(filename: string): string | undefined {
  if (!/^[a-zA-Z0-9._-]+\.(?:woff2|otf)$/.test(filename)) return undefined

  const subsetFontPath = subsetFontPaths.get(filename)
  if (subsetFontPath && existsSync(subsetFontPath)) return subsetFontPath

  const sourceFontPath = sourceFontPaths.get(filename)
  return sourceFontPath && existsSync(sourceFontPath) ? sourceFontPath : undefined
}

/** Keep the original outlines, metrics and hinting; embed only this document's glyphs in its SVG. */
export async function getHomeTemplateFontData(filename: string): Promise<Buffer | undefined> {
  const separator = filename.indexOf('__')
  if (separator < 0) {
    const fontPath = getHomeTemplateFontPath(filename)
    return fontPath ? readFile(fontPath) : undefined
  }
  const route = filename.slice(0, separator).replaceAll('--', '/')
  const face = filename.slice(separator + 2)
  if (!routeNames.has(route) || !/^harmony-(?:thin|light|regular|medium|bold|black)\.woff2$/.test(face)) return undefined
  const fontPath = getHomeTemplateFontPath(face)
  if (!fontPath) return undefined
  let pending = templateFontCache.get(filename)
  if (!pending) {
    pending = (async () => {
      let glyphs = templateGlyphCache.get(route)
      if (!glyphs) {
        glyphs = Promise.all([renderHomeTemplatePreview(route, 'light'), renderHomeTemplatePreview(route, 'dark')]).then((markup) => {
          const text = markup
            .join('')
            .replace(/<[^>]*>/g, '')
            .replace(/&#(x[\da-f]+|\d+);/gi, (_, value: string) =>
              String.fromCodePoint(value[0]!.toLowerCase() === 'x' ? parseInt(value.slice(1), 16) : Number(value))
            )
            .replace(
              /&(amp|lt|gt|quot|apos|nbsp);/g,
              (_, entity: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' })[entity]!
            )
          return [...new Set(` ${text}`)].join('')
        })
        templateGlyphCache.set(route, glyphs)
        void glyphs.catch(() => templateGlyphCache.delete(route))
      }
      const subsetFont = docsRequire('subset-font') as (font: Buffer, text: string, options: { targetFormat: string }) => Promise<Buffer>
      const [font, text] = await Promise.all([readFile(fontPath), glyphs])
      return subsetFont(font, text, { targetFormat: 'woff2' })
    })()
    templateFontCache.set(filename, pending)
    void pending.catch(() => templateFontCache.delete(filename))
  }
  return pending
}

/** Build the original KTR font faces from compact WOFF2 subsets containing only homepage glyphs. */
export async function generateHomeTemplateFonts(glyphs: string): Promise<void> {
  const subsetFont = docsRequire('subset-font') as (font: Buffer, text: string, options: { targetFormat: string }) => Promise<Buffer>
  const faces = [
    ['HarmonyOS_Sans_SC_Thin.woff2', 'harmony-thin.woff2'],
    ['HarmonyOS_Sans_SC_Light.woff2', 'harmony-light.woff2'],
    ['HarmonyOS_Sans_SC_Regular.woff2', 'harmony-regular.woff2'],
    ['HarmonyOS_Sans_SC_Medium.woff2', 'harmony-medium.woff2'],
    ['HarmonyOS_Sans_SC_Bold.woff2', 'harmony-bold.woff2'],
    ['HarmonyOS_Sans_SC_Black.woff2', 'harmony-black.woff2']
  ] as const

  await import('node:fs/promises').then(({ mkdir }) => mkdir(HOME_FONT_ROOT, { recursive: true }))
  await Promise.all([
    ...faces.map(async ([sourceName, subsetName]) => {
      const font = await readFile(path.join(harmonyFontDirectory, sourceName))
      const subset = await subsetFont(font, glyphs, { targetFormat: 'woff2' })
      await import('node:fs/promises').then(({ writeFile }) => writeFile(path.join(HOME_FONT_ROOT, subsetName), subset))
    }),
    (async () => {
      const geistFaces = [
        ['GeistMono-Regular.otf', 'geist-mono.woff2'],
        ['GeistMono-Italic.otf', 'geist-mono-italic.woff2'],
        ['GeistMono-Bold.otf', 'geist-mono-bold.woff2'],
        ['GeistMono-BoldItalic.otf', 'geist-mono-bold-italic.woff2']
      ] as const
      await Promise.all(
        geistFaces.map(async ([sourceName, subsetName]) => {
          const font = await readFile(path.join(geistFontDirectory, sourceName))
          const subset = await subsetFont(font, glyphs, { targetFormat: 'woff2' })
          await import('node:fs/promises').then(({ writeFile }) => writeFile(path.join(HOME_FONT_ROOT, subsetName), subset))
        })
      )
    })(),
    ...[
      ['bilifont', 'bilifont.1.woff2'],
      ['bilifont', 'bilifont.2.woff2'],
      ['fansmedal-num', 'fansmedal-num.1.woff2']
    ].map(async ([directory, filename]) => {
      const source = path.join(KTR_TEMPLATE_ROOT, '../font', directory!, filename!)
      const destinationName = filename!
      await import('node:fs/promises').then(({ copyFile }) => copyFile(source, path.join(HOME_FONT_ROOT, destinationName)))
    })
  ])
}

/** Collect every checked-in KTR TS/TSX source so static template copy is included in the font subset. */
export async function collectKtrTemplateGlyphs(): Promise<string> {
  const collect = async (directory: string): Promise<string> => {
    const entries = await readdir(directory, { withFileTypes: true })
    const contents = await Promise.all(
      entries.map(async (entry) => {
        const filePath = path.join(directory, entry.name)
        if (entry.isDirectory()) {
          if (entry.name === '_preview' || entry.name === 'public') return ''
          return collect(filePath)
        }
        if (!/\.[cm]?[jt]sx?$/.test(entry.name)) return ''
        return readFile(filePath, 'utf8')
      })
    )
    return contents.join('')
  }

  return collect(KTR_TEMPLATE_ROOT)
}
