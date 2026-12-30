import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { ImageSticker } from '../ktr/template/douyin/image-sticker/components/ImageSticker'
import type { DouyinImageStickerData } from '../ktr/template/douyin/image-sticker/components/types'

type Sticker = DouyinImageStickerData['stickers'][number]
const sticker: Sticker = {
  text: '85mm GMII',
  x: 0.5,
  y: 0.25,
  width: 0.25,
  height: 0.05,
  rotation: 0,
  scale: 1,
  style: {}
}
const render = (overrides: Partial<Sticker> = {}, mode: 'light' | 'dark' = 'light') => {
  const data = { image: 'https://example.test/photo.jpg', width: 1440, height: 2080, stickers: [{ ...sticker, ...overrides }] }
  return renderToStaticMarkup(<ImageSticker data={data} ctx={{ scale: 1, theme: { mode } }} />)
}

describe('抖音图文贴字 SSR', () => {
  it('以轨迹坐标为圆心，胶囊按完整轨迹高度上下居中', () => {
    const html = render()
    expect(html).toContain('left:720px')
    expect(html).toContain('top:520px')
    expect(html).toContain('left:-22px')
    expect(html).toContain('top:-22px')
    expect(html).toContain('top:-52px')
    expect(html).toContain('width:304px')
    expect(html).toContain('height:104px')
    expect(html).toContain(sticker.text)
  })

  it('按轨迹高度统一字号，不按字符个数缩放；显式字号仍优先', () => {
    const fontSize = (html: string) => html.match(/font-size:([\d.]+)px/)?.[1]
    const first = fontSize(render({ text: 'shot on α7 IV', width: 0.3 }))
    expect(Number(first)).toBeCloseTo(46.8)
    expect(fontSize(render({ text: '24-105mm F4 G', width: 0.35 }))).toBe(first)
    expect(fontSize(render({ style: { fontSize: 32 } }))).toBe('32')
    expect(fontSize(render({ style: { fontSize: 0.025 } }))).toBe('52')
  })

  it('旧数据和方向 0 向右展开，方向 1 向左展开', () => {
    expect(render()).toContain('left:44px')
    expect(render({ orientation: 0 })).toContain('left:44px')
    expect(render({ orientation: 1 })).toContain('right:44px')
  })

  it.each(['light', 'dark'] as const)('%s 主题均使用半透明白色描边和纯黑底', (mode) => {
    const html = render({}, mode)
    expect(html).toContain('border-color:rgba(255, 255, 255, 0.2)')
    expect(html).toContain('background-color:rgba(0, 0, 0, 0.6)')
    expect(html).toContain('bg-clip-padding')
  })

  it('接口显式提供的胶囊、描边和圆点颜色优先于模板默认值', () => {
    const html = render({ style: { backgroundColor: '#17314a', borderColor: '#efb654', indicatorColor: '#fe7373' } }, 'dark')
    expect(html).toContain('background-color:#17314a')
    expect(html).toContain('border-color:#efb654')
    expect(html).toContain('background-color:#fe7373')
  })
})
