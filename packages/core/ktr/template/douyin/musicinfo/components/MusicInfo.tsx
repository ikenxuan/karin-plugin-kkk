import { AudioLines, Music2 } from 'lucide-react'
import React from 'react'

import { cn } from '../../../../utils/cn'
import { isDark } from '../../../../utils/theme'
import { AmbientCover } from '../../../components/AmbientCover'
import { DefaultLayout } from '../../../components/DefaultLayout'
import { QRCodeWithAvatar } from '../../../components/QRCodeWithAvatar'
import type { PosterContext, PosterProps } from '../../../types/ctx'
import type { DouyinMusicInfoData } from './types'

const coverMask = 'linear-gradient(black 0% 50%, #000e 59%, #000a 67%, #0004 80%, transparent 96%)'
const numberFormat = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 })

type MusicPalette = {
  tone: string
  accent: string
}

/** 从音乐封面 HSV 派生低饱和主题色，延续封面自身的色相。 */
const getMusicPalette = (hsv: DouyinMusicInfoData['cover_color_hsv']): MusicPalette => {
  const rawHue = Number(hsv?.h)
  const rawSaturation = Number(hsv?.s)
  const rawValue = Number(hsv?.v)
  const hue = Number.isFinite(rawHue) ? ((rawHue % 360) + 360) % 360 : 210
  const saturation = Math.max(12, Math.min(44, Number.isFinite(rawSaturation) ? rawSaturation : 23))
  const value = Number.isFinite(rawValue) ? rawValue : 10
  const toneLightness = Math.max(21, Math.min(38, value + 23))
  const accentLightness = Math.max(48, Math.min(68, toneLightness + 25))

  return {
    tone: `hsl(${hue} ${saturation}% ${toneLightness}%)`,
    accent: `hsl(${hue} ${saturation}% ${accentLightness}%)`
  }
}

const formatDuration = (duration?: number): string => {
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) return ''
  const seconds = Math.floor(duration)
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

const formatOptionalCount = (count?: number): string | undefined =>
  typeof count === 'number' && Number.isFinite(count) ? numberFormat.format(count) : undefined

/** 清晰封面逐渐融入取自同一封面的环境色，文字区再收束到主题底色。 */
const MusicBackground: React.FC<{ src: string; ctx: PosterContext; palette: MusicPalette }> = ({ src, ctx, palette }) => (
  <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden select-none">
    {src && <AmbientCover src={src} ctx={ctx} />}
    <div
      className="absolute inset-0"
      style={{
        background: `linear-gradient(to bottom, transparent 38%, color-mix(in oklab, var(--background) 76%, transparent) 68%, color-mix(in oklab, var(--background) 92%, ${palette.tone}) 94%)`
      }}
    />
    <div className="absolute inset-x-0 top-0 h-[1312px]" style={{ maskImage: coverMask }}>
      <div
        className="absolute inset-0 flex items-start justify-center pt-[300px]"
        style={{
          background: `radial-gradient(ellipse at 20% 68%, color-mix(in oklab, ${palette.tone} 32%, transparent), transparent 62%), radial-gradient(ellipse at 82% 22%, color-mix(in oklab, ${palette.accent} 20%, transparent), transparent 54%), linear-gradient(145deg, var(--background), color-mix(in oklab, var(--background) 92%, ${palette.tone}))`
        }}
      >
        <Music2 size={280} strokeWidth={1} className="text-foreground/20" />
      </div>
      {/* 失败时下层主题渐变和音乐图标继续可见；真实 img 也能被 KTR 预览替换为占位图。 */}
      {src && <img src={src} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" />}
      <div className="absolute inset-0" style={{ background: 'linear-gradient(#0a0e19f5, #0d0f1699 14%, transparent 30%)' }} />
    </div>
    <svg
      className="absolute inset-0 h-full w-full opacity-[0.38] mix-blend-overlay dark:mix-blend-soft-light"
      style={{ maskImage: 'linear-gradient(#0004, #0003 33%, black 60%, black 80%, transparent)' }}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <filter id="douyinMusicInfoNoise" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="1.24" numOctaves="3" stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
          <feComponentTransfer>
            <feFuncR type="discrete" tableValues="0 1" />
            <feFuncG type="discrete" tableValues="0 1" />
            <feFuncB type="discrete" tableValues="0 1" />
            <feFuncA type="linear" slope="1.8" intercept="-0.4" />
          </feComponentTransfer>
        </filter>
      </defs>
      <rect width="100%" height="100%" filter="url(#douyinMusicInfoNoise)" />
    </svg>
  </div>
)

/** 括号中的版本说明独立成行，长歌名保留全文并按中西文字宽调整字号。 */
const MusicTitle: React.FC<{ title: string }> = ({ title }) => {
  const text = title?.trim() || '未命名音乐'
  const version = text.match(/(?<=.)[（(][^()（）]+[）)]$/)?.[0]
  const name = version ? text.slice(0, -version.length).trimEnd() : text
  const length = Array.from(name).reduce((total, character) => total + (character.codePointAt(0)! < 128 ? 0.56 : 1), 0)

  return (
    <h1
      className={cn(
        'm-0 font-normal text-balance wrap-anywhere',
        length > 9 ? 'text-[82px] leading-[1.35] tracking-[0.045em]' : 'leading-[1.24]',
        length > 6.5 && length <= 9 && 'text-[125px] tracking-[0.045em]',
        length <= 6.5 && 'text-[172px] tracking-[0.09em]'
      )}
      style={{ fontFamily: '"Noto Serif SC", "Songti SC", SimSun, serif' }}
    >
      {name}
      {version && (
        <span
          className="mt-[18px] block text-[46px] leading-[1.3] font-medium tracking-normal text-foreground/70"
          style={{ fontFamily: '"HarmonyOS Sans SC", sans-serif' }}
        >
          {version}
        </span>
      )}
    </h1>
  )
}

const MusicAuthor: React.FC<{ data: DouyinMusicInfoData; hasAuthorProfile: boolean }> = ({ data, hasAuthorProfile }) => {
  const avatar = data.avater_url?.trim()
  const username = data.username?.trim()
  const shortId = data.user_shortid?.trim()

  if (hasAuthorProfile) {
    if (!avatar && !username && !shortId) return null

    return (
      <div className="mx-auto mt-14 flex w-fit max-w-[1060px] items-center justify-center gap-[30px] text-left">
        {avatar && <img src={avatar} alt="" aria-hidden="true" className="size-[118px] shrink-0 rounded-full object-cover" />}
        <div className="min-w-0 wrap-anywhere">
          {username && <h2 className="m-0 text-[52px] leading-[1.24] font-bold text-balance">{username}</h2>}
          {shortId && <div className="mt-2.5 text-[36px] leading-[1.35] text-foreground/70">抖音号 {shortId}</div>}
        </div>
      </div>
    )
  }

  if (!username) return null

  return (
    <div className="mx-auto mt-14 flex w-fit max-w-[1060px] items-baseline justify-center gap-6 text-left">
      <span className="shrink-0 text-[34px] leading-[1.35] tracking-[0.08em] text-foreground/65">曲作者</span>
      <span className="text-[48px] leading-[1.28] font-semibold text-balance">{username}</span>
    </div>
  )
}

/** PGC 曲库信息没有账号档案，用作品数据替代账号统计；缺字段时整项消失。 */
const MusicStatistics: React.FC<{ data: DouyinMusicInfoData; hasAuthorProfile: boolean }> = ({ data, hasAuthorProfile }) => {
  const statistics = data.is_pgc
    ? [
        { label: '使用人数', value: data.user_count },
        { label: '使用作品', value: data.material_use_count }
      ]
    : hasAuthorProfile
      ? [
          { label: '获赞', value: formatOptionalCount(data.total_favorited) },
          { label: '关注', value: formatOptionalCount(data.following_count) },
          { label: '粉丝', value: formatOptionalCount(data.fans) }
        ]
      : []
  const visibleStatistics = statistics.filter(({ value }) => typeof value === 'string' && value.trim().length > 0)

  if (visibleStatistics.length === 0) return null

  return (
    <dl className="mt-[54px] mb-[70px] flex flex-wrap items-center justify-center gap-x-[78px] gap-y-6">
      {visibleStatistics.map(({ label, value }) => (
        <div key={label} className="flex items-baseline gap-[18px]">
          <dt className="text-[34px] leading-[1.35] text-foreground/70">{label}</dt>
          <dd className="m-0 text-[44px] leading-[1.24] font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export const DouyinMusicInfo: React.FC<PosterProps<DouyinMusicInfoData>> = ({ data, ctx }) => {
  const coverUrl = data.image_url?.trim() || ''
  const useDarkTheme = isDark(ctx)
  const isPgc = Boolean(data.is_pgc)
  const palette = getMusicPalette(data.cover_color_hsv)
  const duration = formatDuration(data.duration)
  const createTime = data.create_time?.trim()
  const userCount = data.user_count?.trim()
  const shareUrl = data.share_url?.trim()
  const profileStatisticsExist =
    data.total_favorited !== undefined || data.following_count !== undefined || data.fans !== undefined || Boolean(data.avater_url)
  const hasAuthorProfile = data.has_author_profile ?? Boolean(data.user_shortid || profileStatisticsExist)

  return (
    <DefaultLayout ctx={ctx} className="isolate rounded-[72px]">
      <MusicBackground src={coverUrl} ctx={ctx} palette={palette} />
      <article className="relative px-[92px] pt-[76px] text-foreground tabular-nums wrap-anywhere">
        <header
          className={cn('flex items-center justify-between gap-[30px]', coverUrl ? 'text-white' : 'text-foreground')}
          style={coverUrl ? { textShadow: '0 1px 14px #0004' } : undefined}
        >
          <div className="flex min-w-0 shrink-0 items-center gap-8">
            <img
              src={coverUrl || useDarkTheme ? '/image/douyin/dylogo-light.svg' : '/image/douyin/dylogo-dark.svg'}
              alt="抖音"
              className="h-[76px] w-auto object-contain"
            />
            <span className="text-[43px] leading-[1.15] font-bold">音乐</span>
            {isPgc && (
              <span
                className="rounded-full px-[22px] py-[10px] text-[25px] leading-none font-semibold tracking-[0.08em]"
                style={{ color: palette.accent, backgroundColor: `color-mix(in oklab, ${palette.accent} 20%, transparent)` }}
              >
                PGC 曲库
              </span>
            )}
          </div>
          <div className="flex min-w-0 items-center justify-end gap-8 text-right text-[34px] leading-[1.35]">
            {duration && <span className="shrink-0 font-mono tracking-[0.025em]">{duration}</span>}
            <span className="min-w-0">
              音乐 ID <span className="ml-[9px] tracking-[0.025em]">{data.music_id}</span>
            </span>
          </div>
        </header>

        <section className="mt-[810px] text-center">
          <MusicTitle title={data.desc} />
          <MusicAuthor data={data} hasAuthorProfile={hasAuthorProfile} />
          <MusicStatistics data={data} hasAuthorProfile={hasAuthorProfile} />
        </section>

        <footer className="flex items-center justify-between gap-12 pt-[52px]">
          <div className="min-w-0 flex-1">
            {!isPgc && userCount && (
              <div className="flex items-center gap-[22px] text-[49px] leading-[1.25] font-medium">
                <AudioLines size={66} strokeWidth={2.15} className="shrink-0" />
                <span>
                  <b className="font-bold">{userCount}</b> 人使用过
                </span>
              </div>
            )}
            {createTime && (
              <div className={cn('text-[34px] leading-[1.35] text-foreground/70', !isPgc && userCount && 'mt-6')}>生成于 {createTime}</div>
            )}
          </div>
          {shareUrl && (
            <figure className="m-0 flex shrink-0 items-center gap-[30px]">
              <figcaption className="text-[36px] leading-[1.25] font-medium">扫码获取音频</figcaption>
              <QRCodeWithAvatar
                value={shareUrl}
                avatarUrl={data.avater_url}
                useDarkTheme={useDarkTheme}
                alt="音频直链透明二维码"
                className="size-[300px] shrink-0 object-contain"
                style={{ background: 'transparent' }}
              />
            </figure>
          )}
        </footer>
      </article>
    </DefaultLayout>
  )
}

export default DouyinMusicInfo
