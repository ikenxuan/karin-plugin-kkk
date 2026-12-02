import React from 'react'

import type { PosterProps } from '../../../types/ctx'
import type { DouyinImageStickerData } from './types'

type Sticker = DouyinImageStickerData['stickers'][number]

/** 估算文字占宽，保证长中文标题不会溢出胶囊。 */
const getTextUnits = (text: string): number =>
  [...text].reduce((total, char) => {
    if (/\s/.test(char)) return total + 0.35
    if ((char.codePointAt(0) ?? 0) <= 0xff) return total + 0.58
    if (/\p{Extended_Pictographic}/u.test(char)) return total + 1.15
    return total + 1
  }, 0)

const getFontSize = (sticker: Sticker, data: DouyinImageStickerData, pillWidth: number, boxHeight: number): number => {
  const configured = sticker.style.fontSize
  if (configured !== undefined) return configured <= 2 ? configured * data.height : configured
  const widthLimited = pillWidth / Math.max(1, getTextUnits(sticker.text) + 2.2)
  return Math.max(8, Math.min(boxHeight * 0.5, widthLimited))
}

/** 将贴字按接口返回的相对坐标绘制在原图上，容器负责裁切越界部分。 */
export const ImageSticker = ({ data }: PosterProps<DouyinImageStickerData>) => (
  <div className="relative overflow-hidden bg-black" style={{ width: data.width, height: data.height }}>
    <img src={data.image} alt="" className="block object-fill w-full h-full" />
    {data.stickers.map((sticker, index) => {
      const boxWidth = sticker.width * data.width
      const boxHeight = sticker.height * data.height
      const dotInset = Math.max(0, boxHeight * 0.04)
      const dotOuterSize = Math.max(9, boxHeight * 0.28)
      const dotInnerSize = Math.max(6, boxHeight * 0.2)
      const gap = Math.max(6, boxHeight * 0.22)
      const pillWidth = Math.max(1, boxWidth - dotInset - dotOuterSize - gap)
      const fontSize = getFontSize(sticker, data, pillWidth, boxHeight)
      const pillStyle: React.CSSProperties = {
        fontSize,
        ...(sticker.style.color ? { color: sticker.style.color } : {}),
        ...(sticker.style.backgroundColor ? { backgroundColor: sticker.style.backgroundColor } : {}),
        ...(sticker.style.borderColor ? { borderColor: sticker.style.borderColor } : {}),
        ...(sticker.style.borderWidth !== undefined ? { borderWidth: sticker.style.borderWidth } : {}),
        ...(sticker.style.borderRadius !== undefined ? { borderRadius: sticker.style.borderRadius } : {}),
        ...(sticker.style.opacity !== undefined ? { opacity: sticker.style.opacity } : {}),
        ...(sticker.style.fontWeight !== undefined ? { fontWeight: sticker.style.fontWeight } : {}),
        ...(sticker.style.fontFamily ? { fontFamily: sticker.style.fontFamily } : {})
      }

      return (
        <div
          key={`${sticker.text}-${index}`}
          className="absolute flex items-center"
          style={{
            left: `${sticker.x * 100}%`,
            top: `${sticker.y * 100}%`,
            width: `${sticker.width * 100}%`,
            height: `${sticker.height * 100}%`,
            gap,
            paddingLeft: dotInset,
            transform: `rotate(${sticker.rotation}deg) scale(${sticker.scale})`,
            transformOrigin: 'center center'
          }}
        >
          <span
            className="flex shrink-0 items-center justify-center rounded-full bg-black/55 shadow-[0_0_4px_rgba(0,0,0,0.25)]"
            style={{ width: dotOuterSize, height: dotOuterSize }}
          >
            <span
              className="bg-white rounded-full"
              style={{
                width: dotInnerSize,
                height: dotInnerSize,
                ...(sticker.style.indicatorColor ? { backgroundColor: sticker.style.indicatorColor } : {})
              }}
            />
          </span>
          <div
            className="flex h-3/4 min-w-0 flex-1 items-center justify-center overflow-hidden whitespace-nowrap rounded-full border-2 border-white/30 bg-slate-950/75 px-[0.18em] text-center font-light leading-none text-ellipsis text-white"
            style={pillStyle}
          >
            {sticker.text}
          </div>
        </div>
      )
    })}
  </div>
)
