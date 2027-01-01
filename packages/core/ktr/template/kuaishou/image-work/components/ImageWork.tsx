import { ChatCircleDotsIcon, ClockIcon, EyeIcon, HeartIcon, ImagesIcon, ShareFatIcon } from '@phosphor-icons/react'
import React from 'react'

import { isDark } from '../../../../utils/theme'
import { AmbientCover } from '../../../components/AmbientCover'
import { DefaultLayout } from '../../../components/DefaultLayout'
import { QRCodeWithAvatar } from '../../../components/QRCodeWithAvatar'
import type { PosterProps } from '../../../types/ctx'
import type { KuaishouImageWorkData } from './types'

const counts = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1, useGrouping: false })

const KuaishouAlbum = ({ images }: Pick<KuaishouImageWorkData, 'images'>) => {
  const thumbnails = images.slice(1, 5)
  const remaining = images.length - thumbnails.length - 1
  return (
    <figure className="mt-12">
      <img
        src={images[0]}
        alt="作品首图"
        width={1280}
        height={1280}
        fetchPriority="high"
        referrerPolicy="no-referrer"
        className="mx-auto h-auto max-h-[1600px] w-full rounded-[44px] object-contain drop-shadow-2xl"
      />
      {thumbnails.length > 0 && (
        <figcaption className="mt-8 flex items-center justify-between gap-8">
          <ol aria-label="后续图片" className="flex gap-4">
            {thumbnails.map((src, index) => (
              <li key={index} className="relative size-36 overflow-hidden rounded-3xl ring-2 ring-foreground/10">
                <img
                  src={src}
                  alt={`作品第 ${index + 2} 张图`}
                  width={144}
                  height={144}
                  referrerPolicy="no-referrer"
                  className="size-full object-cover"
                />
                {remaining > 0 && index === thumbnails.length - 1 && (
                  <span className="absolute inset-0 grid place-items-center bg-black/65 text-[44px] font-bold text-white">{`+${remaining}`}</span>
                )}
              </li>
            ))}
          </ol>
          <span className="flex items-center gap-3 text-[34px] font-bold tabular-nums">
            <ImagesIcon size={40} weight="fill" aria-hidden />共 {images.length} 张
          </span>
        </figcaption>
      )}
    </figure>
  )
}

export const KuaishouImageWork: React.FC<PosterProps<KuaishouImageWorkData>> = ({ data, ctx }) => {
  const { images, userName, headUrl, createTime, caption, kwaiId, shareUrl } = data
  const avatar = headUrl && (
    <img
      src={headUrl}
      alt="作者头像"
      width={104}
      height={104}
      className="size-26 shrink-0 rounded-full object-cover"
      referrerPolicy="no-referrer"
    />
  )
  const stats = [
    { icon: EyeIcon, label: '浏览', value: data.viewCount },
    { icon: HeartIcon, label: '点赞', value: data.likeCount },
    { icon: ChatCircleDotsIcon, label: '评论', value: data.commentCount },
    { icon: ShareFatIcon, label: '分享', value: data.shareCount }
  ].flatMap(({ value, ...stat }) => (value == null ? [] : [{ ...stat, value: counts.format(value) }]))

  return (
    <DefaultLayout ctx={ctx}>
      {images[0] && <AmbientCover src={images[0]} ctx={ctx} />}
      <article className="relative px-20 pt-18">
        <header className="flex items-center gap-6">
          {avatar}
          <div className="min-w-0 flex-1 space-y-2">
            {userName && <div className="truncate text-[44px] leading-tight font-bold">{userName}</div>}
            {createTime && (
              <time className="flex items-center gap-2 text-[30px] font-medium text-foreground/80">
                <ClockIcon size={28} weight="fill" aria-hidden />
                {createTime}
              </time>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-3 text-[56px] leading-none font-black">
            <img src="/image/kuaishou/logo.png" alt="" width={60} height={68} className="h-17 w-15 object-cover object-left" />
            快手
          </div>
        </header>
        {caption && (
          <p className="mt-10 line-clamp-8 text-[52px] leading-[1.45] font-semibold whitespace-pre-wrap wrap-anywhere">{caption}</p>
        )}
        {images[0] && <KuaishouAlbum images={images} />}
        {(stats.length > 0 || kwaiId || shareUrl) && (
          <footer className="mt-12 flex items-center gap-14">
            <div className="flex min-w-0 flex-1 flex-col gap-14">
              {stats.length > 0 && (
                <dl className={`flex gap-8 ${stats.some(({ value }) => value.length > 5) ? 'text-[44px]' : 'text-[60px]'}`}>
                  {stats.map(({ icon: Icon, label, value }) => (
                    <div key={label} className="min-w-37.5 flex-1">
                      <dt className="flex items-center gap-3 text-[28px] font-semibold text-foreground/80">
                        <Icon size={36} weight="fill" aria-hidden />
                        {label}
                      </dt>
                      <dd className="mt-2 leading-none font-bold tabular-nums">{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {(kwaiId || (shareUrl && userName)) && (
                <div className="flex items-center gap-6">
                  {avatar}
                  <div className="min-w-0 space-y-2">
                    {userName && <div className="truncate text-[48px] leading-tight font-bold">{userName}</div>}
                    {kwaiId && <div className="truncate text-[32px] font-medium text-foreground/80">快手号：{kwaiId}</div>}
                  </div>
                </div>
              )}
            </div>
            {shareUrl && (
              <figure className="shrink-0 text-center">
                <QRCodeWithAvatar
                  value={shareUrl}
                  avatarUrl={headUrl}
                  useDarkTheme={isDark(ctx)}
                  alt="作品二维码"
                  width={300}
                  height={300}
                />
                <figcaption className="mt-3 text-[28px] font-semibold text-foreground/80">扫码查看作品详情</figcaption>
              </figure>
            )}
          </footer>
        )}
      </article>
    </DefaultLayout>
  )
}
