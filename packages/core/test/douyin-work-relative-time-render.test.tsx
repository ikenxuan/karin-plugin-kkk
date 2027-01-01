import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { WorkRelativeTime } from '../ktr/template/douyin/components/WorkRelativeTime'

const render = (timestamp?: number) => renderToStaticMarkup(<WorkRelativeTime timestamp={timestamp} />)
afterEach(() => vi.useRealTimers())

describe('作者顶部恢复相对发布时间', () => {
  it('原始发布时间显示1天前，时钟图标与相对文案独立', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-01-01T04:00:00+08:00'))
    const html = render(Math.floor(new Date('2026-12-31T04:00:00+08:00').getTime() / 1000))
    expect(html).toContain('data-work-relative-time=""')
    expect(html).toContain('1 天前')
    expect(html).toContain('data-relative-time-text=""')
    expect(html).toContain('lucide-clock')
    expect(html).not.toContain('发布于：')
    expect(html).not.toContain('作者属地')
  })
  it.each([undefined, 0, -1, NaN, Infinity, 1.1, 253402300800])('无效秒数%j不产生假时间', (timestamp) => {
    expect(render(timestamp)).toBe('')
  })
  it('不把毫秒时间错当秒数', () => {
    expect(render(1798732800000)).toBe('')
  })
})
