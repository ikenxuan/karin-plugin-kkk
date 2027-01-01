import React from 'react'

import { isDark } from '../../../../utils/theme'
import { AmbientCover } from '../../../components/AmbientCover'
import { DefaultLayout } from '../../../components/DefaultLayout'
import { QRCodeWithAvatar } from '../../../components/QRCodeWithAvatar'
import type { PosterProps } from '../../../types/ctx'
import type { KuaishouImageWorkData } from './types'

export const KuaishouImageWork: React.FC<PosterProps<KuaishouImageWorkData>> = ({ data, ctx }) => {
  const { images, userName, headUrl, createTime, caption, kwaiId, shareUrl } = data
  const cover = images[0]
  const thumbnails = images.slice(1, 5)
  const remaining = images.length - thumbnails.length - 1
  const stats = [
    { label: '浏览', value: data.viewCount },
    { label: '点赞', value: data.likeCount },
    { label: '评论', value: data.commentCount },
    { label: '分享', value: data.shareCount }
  ].filter(({ value }) => value !== undefined)

  return (
    <DefaultLayout ctx={ctx}>
      {cover && (
        <div className="absolute inset-0 opacity-30">
          <AmbientCover src={cover} ctx={ctx} />
        </div>
      )}
      <article className="relative flex flex-col gap-12 px-20 pt-18">
        <header className="flex items-center gap-7">
          {headUrl && (
            <img
              src={headUrl}
              alt="作者头像"
              width={128}
              height={128}
              className="size-32 shrink-0 rounded-full object-cover"
              referrerPolicy="no-referrer"
            />
          )}
          <div className="min-w-0 flex-1">
            {userName && <div className="truncate text-[56px] leading-tight font-bold">{userName}</div>}
            {createTime && <div className="text-[34px] text-foreground/75 wrap-anywhere">{createTime}</div>}
          </div>
          <span className="shrink-0 text-[50px] font-black text-[#ae3b00] dark:text-[#ff8648]">快手</span>
        </header>

        {caption && <p className="line-clamp-8 text-[48px] leading-[1.55] whitespace-pre-wrap wrap-anywhere">{caption}</p>}

        {cover && (
          <figure>
            <img
              src={cover}
              alt="作品首图"
              width={1280}
              height={1280}
              fetchPriority="high"
              referrerPolicy="no-referrer"
              className="h-auto max-h-[1600px] w-full rounded-[40px] object-contain"
            />
            {thumbnails.length > 0 && (
              <ol aria-label="后续图片" className="mt-5 flex justify-center gap-5">
                {thumbnails.map((src, index) => (
                  <li key={index} className="relative aspect-square max-w-80 min-w-0 flex-1 overflow-hidden rounded-3xl">
                    <img
                      src={src}
                      alt={`作品第 ${index + 2} 张图`}
                      width={320}
                      height={320}
                      referrerPolicy="no-referrer"
                      className="size-full object-cover"
                    />
                    {remaining > 0 && index === thumbnails.length - 1 && (
                      <span className="absolute inset-0 grid place-items-center bg-black/60 text-[68px] font-bold text-white">{`+${remaining}`}</span>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </figure>
        )}

        {(stats.length > 0 || kwaiId || shareUrl) && (
          <footer className="flex items-center gap-14">
            <div className="flex min-w-0 flex-1 flex-col gap-9">
              {stats.length > 0 && (
                <dl className="flex flex-wrap gap-x-16 gap-y-6">
                  {stats.map(({ label, value }) => (
                    <div key={label} className="min-w-32">
                      <dt className="text-[32px] text-foreground/75">{label}</dt>
                      <dd className="text-[48px] font-bold tabular-nums">{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {kwaiId && <div className="truncate text-[36px] font-semibold text-foreground/80">快手号：{kwaiId}</div>}
            </div>
            {shareUrl && (
              <figure className="shrink-0 text-center">
                <QRCodeWithAvatar
                  value={shareUrl}
                  avatarUrl={headUrl}
                  useDarkTheme={isDark(ctx)}
                  alt="作品二维码"
                  width={256}
                  height={256}
                />
                <figcaption className="mt-3 text-[30px] font-semibold">扫码查看作品</figcaption>
              </figure>
            )}
          </footer>
        )}
      </article>
    </DefaultLayout>
  )
}
