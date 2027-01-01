import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { WorkPublication } from '../ktr/template/douyin/components/WorkPublication'

const render = (props: React.ComponentProps<typeof WorkPublication>) => renderToStaticMarkup(<WorkPublication {...props} />)
const content = (html: string) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const timestamp = new Date(2026, 0, 2, 3, 4, 59).getTime() / 1000

describe('发布时间与作品发布地合为一条信息', () => {
  it('优先显示准确时间，时钟和定位图标分别在时间和地点前', () => {
    const html = render({ time: '2026-12-22 12:15', timestamp, location: '广西壮族自治区 · 南宁市' })
    expect(content(html)).toBe('2026-12-22 12:15 广西壮族自治区 南宁市')
    expect(html).toMatch(/data-work-publication="".*data-publication-time="".*data-publication-time-icon="".*2026-12-22 12:15/s)
    expect(html).toMatch(/12:15.*data-publication-location="".*data-publication-location-icon="".*广西壮族自治区/s)
    expect(html).not.toContain('发布于')
    expect(html).not.toContain('发布地：')
  })
  it('只有秒级时间戳时显示本地时间，补零到分钟', () => {
    const html = render({ timestamp })
    expect(content(html)).toBe('2026-01-02 03:04')
    expect(html).toContain('data-publication-time-icon=""')
  })
  it.each([undefined, '', '  ', '发布时间未知'])('时间%j缺失只显示真实地点', (time) => {
    const html = render({ time, location: '海南省 · 三亚市' })
    expect(content(html)).toBe('海南省 三亚市')
    expect(html).not.toContain('data-publication-time-icon')
    expect(html).toContain('data-publication-location-icon=""')
  })
  it.each([undefined, '', '  '])('地点%j缺失只显示时间', (location) => {
    const html = render({ time: '2026-12-22 12:15', location })
    expect(content(html)).toBe('2026-12-22 12:15')
    expect(html).toContain('data-publication-time-icon=""')
    expect(html).not.toContain('data-publication-location-icon')
  })
  it.each([{}, { time: '发布时间未知' }, { timestamp: 0 }])('时间地点均缺失时只显示未知时间 %j', (props) => {
    const html = render(props)
    expect(content(html)).toBe('发布时间未知')
    expect(html).not.toContain('data-publication-location-icon')
  })
})
