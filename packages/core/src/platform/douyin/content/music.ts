import type { DouyinMusicInfoResponse, SuccessAmagiClient } from '@ikenxuan/amagi'

type MusicApi = Pick<SuccessAmagiClient['douyin']['web'], 'music' | 'musicWorks'>
type MusicInfo = NonNullable<DouyinMusicInfoResponse['music_info']>
export interface DouyinMusicResolution {
  musicId: string
  /** 音乐详情原件，用于标题/封面/作者/使用数量；不被列表项的0值覆盖。 */
  musicInfo: MusicInfo | null
  audioUrl?: string
  source: 'music-detail' | 'music-works' | null
  reason: 'no-music' | 'id-mismatch' | 'no-play-url' | null
}
const object = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
const idOf = (value: unknown): string | undefined => {
  const music = object(value)
  if (!music) return undefined
  const ids = ['id_str', 'mid', 'id'].flatMap((key) => {
    const id = music[key]
    return typeof id === 'string' && id.length > 0 ? [id] : typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? [String(id)] : []
  })
  return ids.length && ids.every((id) => id === ids[0]) ? ids[0] : undefined
}
const audioUrlOf = (value: unknown): string | undefined => {
  const play = object(object(value)?.play_url)
  const candidates = [...(Array.isArray(play?.url_list) ? play.url_list : []), play?.uri]
  for (const value of candidates) {
    if (typeof value !== 'string') continue
    try {
      const url = new URL(value)
      if (url.protocol === 'https:' && !url.username && !url.password) return value
    } catch {
      /* uri 可能是资源ID，不造下载地址。 */
    }
  }
  return undefined
}

/** 只在成功、同ID的音乐详情缺地址时读一页音乐作品；失败/风控不兜底、不下载媒体。 */
export const fetchDouyinMusic = async (api: MusicApi, musicId: string): Promise<DouyinMusicResolution> => {
  if (!/^\d+$/.test(musicId)) throw new TypeError('音乐ID必须为数字字符串')
  const detail = await api.music({ music_id: musicId })
  const musicInfo = detail.data.music_info ?? null
  if (!musicInfo) return { musicId, musicInfo: null, source: null, reason: 'no-music' }
  if (idOf(musicInfo) !== musicId) return { musicId, musicInfo: null, source: null, reason: 'id-mismatch' }
  const url = audioUrlOf(musicInfo)
  if (url) return { musicId, musicInfo, source: 'music-detail', audioUrl: url, reason: null }
  const works = await api.musicWorks({ music_id: musicId, number: 5 })
  for (const work of works.data.aweme_list ?? []) {
    if (idOf(work.music) !== musicId) continue
    const audioUrl = audioUrlOf(work.music)
    if (audioUrl) return { musicId, musicInfo, source: 'music-works', audioUrl, reason: null }
  }
  return { musicId, musicInfo, source: null, reason: 'no-play-url' }
}
