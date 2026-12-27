import type { SuccessAmagiClient } from '@ikenxuan/amagi'
import { describe, expect, it, vi } from 'vitest'

import { fetchDouyinMusic } from '../src/platform/douyin/content/music'

type MusicApi = Pick<SuccessAmagiClient['douyin']['web'], 'music' | 'musicWorks'>
const success = <T>(data: T) => ({ success: true as const, data, message: '成功', meta: { attempts: 1 } })
const detail = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  id_str: id,
  mid: id,
  title: '原声',
  author: '作者',
  owner_nickname: '作者',
  cover_hd: { url_list: ['https://example.test/cover'] },
  user_count: 2209,
  material_use_count: 1175,
  duration: 64,
  ...extra
})
const api = (musicInfo: unknown, works: unknown[] = []) => {
  const music = vi.fn(async () => success({ music_info: musicInfo }))
  const musicWorks = vi.fn(async () => success({ aweme_list: works, has_more: 1 }))
  return { music, musicWorks, client: { music, musicWorks } as unknown as MusicApi }
}

describe('原声详情成功缺play_url时只读同音乐ID一页作品列表', () => {
  it.each(['1000000000000000007', '1000000000000000008'])('音乐 %s 保留详情统计，列表只提供音频地址', async (id) => {
    const original = detail(id)
    const h = api(original, [
      {
        music: detail(id, {
          user_count: 0,
          play_url: { uri: 'opaque-resource-id', url_list: ['https://example.test/audio.mp3', 'https://example.test/audio-alt.mp3'] }
        })
      }
    ])
    const result = await fetchDouyinMusic(h.client, id)
    expect(h.music).toHaveBeenCalledExactlyOnceWith({ music_id: id })
    expect(h.musicWorks).toHaveBeenCalledExactlyOnceWith({ music_id: id, number: 5 })
    expect(result.musicInfo).toBe(original)
    expect(result.musicInfo?.user_count).toBe(2209)
    expect(result.musicInfo?.material_use_count).toBe(1175)
    expect(result).toMatchObject({ source: 'music-works', audioUrl: 'https://example.test/audio.mp3', reason: null, musicId: id })
  })
  it('详情有url_list直接使用，不因为uri为opaque去造URL', async () => {
    const id = '123'
    const h = api(detail(id, { play_url: { uri: 'not-a-http-url', url_list: ['https://example.test/real.mp3'] } }))
    expect(await fetchDouyinMusic(h.client, id)).toMatchObject({ source: 'music-detail', audioUrl: 'https://example.test/real.mp3' })
    expect(h.musicWorks).not.toHaveBeenCalled()
  })
  it('兼容真实HTTPS uri，拒绝credentials或javascript地址', async () => {
    const h = api(
      detail('123', {
        play_url: { uri: 'https://example.test/audio.mp3', url_list: ['javascript:alert(1)', 'https://u:p@example.test/private'] }
      })
    )
    expect((await fetchDouyinMusic(h.client, '123')).audioUrl).toBe('https://example.test/audio.mp3')
    expect(h.musicWorks).not.toHaveBeenCalled()
  })
  it('错误ID、null或不精确数字ID不能兜底其他音乐', async () => {
    for (const music of [null, detail('other'), { id: Number.MAX_SAFE_INTEGER + 2 }, detail('123', { mid: 'other' })]) {
      const h = api(music, [{ music: detail('123', { play_url: { uri: 'https://example.test/audio' } }) }])
      const result = await fetchDouyinMusic(h.client, '123')
      expect(result.audioUrl).toBeUndefined()
      expect(h.musicWorks).not.toHaveBeenCalled()
    }
  })
  it('列表只选择同ID可用音频，不合并不同作品音乐或把其他ID作为兜底', async () => {
    const h = api(detail('123'), [
      { music: detail('456', { play_url: { uri: 'https://example.test/wrong' } }) },
      { music: detail('123', { play_url: { uri: 'opaque' } }) }
    ])
    const result = await fetchDouyinMusic(h.client, '123')
    expect(result).toMatchObject({ reason: 'no-play-url', source: null })
    expect(result.audioUrl).toBeUndefined()
    expect(h.musicWorks).toHaveBeenCalledTimes(1)
  })
  it('原API失败原样传播，不因403/429/验证码/PRIVATE切接口', async () => {
    for (const failure of [
      { kind: 'risk', httpStatus: 403 },
      { kind: 'rate_limit', httpStatus: 429 },
      { amagiCode: 'CAPTCHA_REQUIRED' },
      { amagiCode: 'PRIVATE' }
    ]) {
      const h = api(detail('123'))
      h.music.mockRejectedValueOnce(failure)
      await expect(fetchDouyinMusic(h.client, '123')).rejects.toBe(failure)
      expect(h.musicWorks).not.toHaveBeenCalled()
    }
  })
  it('列表失败原样传播，不隐瞒已开始的列表请求', async () => {
    const h = api(detail('123'))
    const failure = new Error('列表失败')
    h.musicWorks.mockRejectedValueOnce(failure)
    await expect(fetchDouyinMusic(h.client, '123')).rejects.toBe(failure)
  })
  it('非法输入不发API请求', async () => {
    const h = api(detail('123'))
    await expect(fetchDouyinMusic(h.client, 'abc')).rejects.toThrow('音乐ID')
    expect(h.music).not.toHaveBeenCalled()
  })
})
