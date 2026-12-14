import { AudioLines, Music2, UserRound } from 'lucide-react'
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
const isLocalAsset = (url: string): boolean => url.startsWith('/') && !url.startsWith('//')
const cssImageUrl = (url: string): string => `url(${JSON.stringify(url)})`

/** 清晰封面逐渐融入取自同一封面的环境色，文字区再收束到主题底色。 */
const MusicBackground: React.FC<{ src: string; ctx: PosterContext }> = ({ src, ctx }) => (
  <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden select-none">
    {src && <AmbientCover src={src} ctx={ctx} />}
    <div
      className="absolute inset-0"
      style={{
        background:
          'linear-gradient(to bottom, transparent 38%, color-mix(in oklab, var(--background) 76%, transparent) 68%, var(--background) 94%)'
      }}
    />
    <div className="absolute inset-x-0 top-0 h-[1312px]" style={{ maskImage: coverMask }}>
      <div
        className="absolute inset-0 flex items-start justify-center pt-[300px]"
        style={{
          background:
            'radial-gradient(ellipse at 20% 68%, color-mix(in oklab, var(--foreground) 14%, transparent), transparent 62%), radial-gradient(ellipse at 82% 22%, color-mix(in oklab, var(--foreground) 8%, transparent), transparent 54%), linear-gradient(145deg, var(--background), color-mix(in oklab, var(--background) 92%, var(--foreground)))'
        }}
      >
        <Music2 size={280} strokeWidth={1} className="text-foreground/20" />
      </div>
      {/* KTR 会改写 SVG href 的本地资源；远程图片用 CSS 背景，加载失败时自然露出占位。 */}
      {src && isLocalAsset(src) ? (
        <svg className="absolute inset-0 h-full w-full" xmlns="http://www.w3.org/2000/svg">
          <image href={src} width="100%" height="100%" preserveAspectRatio="xMidYMid slice" />
        </svg>
      ) : (
        src && <div aria-hidden="true" className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: cssImageUrl(src) }} />
      )}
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

const MusicAuthor: React.FC<{ data: DouyinMusicInfoData }> = ({ data }) => {
  const avatar = data.avater_url?.trim()

  return (
    <div className="mx-auto mt-14 flex w-fit max-w-[1060px] items-center justify-center gap-[30px] text-left">
      <div className="relative grid size-[118px] shrink-0 place-items-center overflow-hidden rounded-full bg-foreground/10 ring-2 ring-foreground/10">
        <UserRound size={64} strokeWidth={1.6} className="text-foreground/60" />
        {avatar && isLocalAsset(avatar) ? (
          <svg aria-hidden="true" className="absolute inset-0 h-full w-full" xmlns="http://www.w3.org/2000/svg">
            <image href={avatar} width="100%" height="100%" preserveAspectRatio="xMidYMid slice" />
          </svg>
        ) : (
          avatar && (
            <div aria-hidden="true" className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: cssImageUrl(avatar) }} />
          )
        )}
      </div>
      <div className="min-w-0 wrap-anywhere">
        <h2 className="m-0 text-[52px] leading-[1.24] font-bold text-balance">{data.username?.trim() || '未知作者'}</h2>
        {data.user_shortid && <div className="mt-2.5 text-[36px] leading-[1.35] text-foreground/70">抖音号 {data.user_shortid}</div>}
      </div>
    </div>
  )
}

export const DouyinMusicInfo: React.FC<PosterProps<DouyinMusicInfoData>> = ({ data, ctx }) => {
  const coverUrl = data.image_url?.trim() || ''
  const useDarkTheme = isDark(ctx)
  const statistics = [
    { label: '获赞', value: data.total_favorited },
    { label: '关注', value: data.following_count },
    { label: '粉丝', value: data.fans }
  ]

  return (
    <DefaultLayout ctx={ctx} className="isolate rounded-[72px]">
      <MusicBackground src={coverUrl} ctx={ctx} />
      <article className="relative px-[92px] pt-[76px] text-foreground tabular-nums wrap-anywhere">
        <header
          className={cn('flex items-center justify-between gap-[30px]', coverUrl ? 'text-white' : 'text-foreground')}
          style={coverUrl ? { textShadow: '0 1px 14px #0004' } : undefined}
        >
          <div className="flex shrink-0 items-center">
            <img
              src={coverUrl || useDarkTheme ? '/image/douyin/dylogo-light.svg' : '/image/douyin/dylogo-dark.svg'}
              alt="抖音"
              className="h-[76px] w-auto object-contain"
            />
            <span
              className={cn(
                'ml-8 border-l-[3px] pl-[30px] text-[43px] leading-[1.15] font-bold',
                coverUrl ? 'border-white/70' : 'border-foreground/20'
              )}
            >
              音乐
            </span>
          </div>
          <div className="min-w-0 text-right text-[34px] leading-[1.35]">
            音乐 ID <span className="ml-[9px] tracking-[0.025em]">{data.music_id}</span>
          </div>
        </header>

        <section className="mt-[810px] text-center">
          <MusicTitle title={data.desc} />
          <MusicAuthor data={data} />
          <dl className="mt-[54px] mb-[70px] flex flex-wrap items-center justify-center gap-y-6">
            {statistics.map(({ label, value }) => (
              <div key={label} className="flex items-baseline gap-[18px] px-[50px] [&+div]:border-l-2 [&+div]:border-foreground/20">
                <dt className="text-[34px] leading-[1.35] text-foreground/70">{label}</dt>
                <dd className="m-0 text-[44px] leading-[1.24] font-medium">{numberFormat.format(value || 0)}</dd>
              </div>
            ))}
          </dl>
        </section>

        <footer className="flex items-center justify-between gap-12 border-t-2 border-foreground/20 pt-[52px]">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-[22px] text-[49px] leading-[1.25] font-medium">
              <AudioLines size={66} strokeWidth={2.15} className="shrink-0" />
              <span>
                <b className="font-bold">{data.user_count || '0'}</b> 人使用过
              </span>
            </div>
            {data.create_time && <div className="mt-6 text-[34px] leading-[1.35] text-foreground/70">生成于 {data.create_time}</div>}
          </div>
          <figure className="m-0 flex shrink-0 items-center gap-[30px]">
            <figcaption className="text-[36px] leading-[1.25] font-medium">扫码获取音频</figcaption>
            <QRCodeWithAvatar
              value={data.share_url}
              avatarUrl={data.avater_url}
              useDarkTheme={useDarkTheme}
              alt="音频直链二维码"
              className="size-[300px] shrink-0 object-contain"
            />
          </figure>
        </footer>
      </article>
    </DefaultLayout>
  )
}

export default DouyinMusicInfo
