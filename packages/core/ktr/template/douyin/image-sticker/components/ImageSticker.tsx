import React from 'react'

import type { PosterProps } from '../../../types/ctx'
import type { DouyinImageStickerData } from './types'

/** 将贴字按接口返回的相对坐标绘制在原图上，容器负责裁切越界部分。 */
export const ImageSticker = ({ data }: PosterProps<DouyinImageStickerData>) => (
  <div className="relative overflow-hidden bg-black" style={{ width: data.width, height: data.height }}>
    <img src={data.image} alt="" className="block object-fill w-full h-full" />
    {data.stickers.map((sticker, index) => {
      const height = sticker.height * data.height
      // 以 App 的 26 单位高胶囊为基准，轨迹宽度还包含圆点和间距。
      const unit = height / 26
      const dotSize = 11 * unit
      const pillWidth = Math.max(height, sticker.width * data.width - 14 * unit)
      const { indicatorColor = '#fff', opacity, fontSize, ...pillStyle } = sticker.style

      return (
        <div
          key={`${sticker.text}-${index}`}
          className="absolute size-0"
          style={{
            left: Math.floor(sticker.x * data.width),
            top: Math.floor(sticker.y * data.height),
            opacity,
            transform: `rotate(${sticker.rotation}deg) scale(${sticker.scale})`,
            transformOrigin: '0 0'
          }}
        >
          <span
            className="absolute flex items-center justify-center rounded-full"
            style={{ left: -dotSize / 2, top: -dotSize / 2, width: dotSize, height: dotSize, backgroundColor: 'rgba(0, 0, 0, 0.33)' }}
          >
            <span className="rounded-full" style={{ width: 6 * unit, height: 6 * unit, backgroundColor: indicatorColor }} />
          </span>
          <div
            className="absolute flex items-center justify-center overflow-hidden rounded-full border-solid bg-clip-padding text-center leading-none"
            style={{
              [sticker.orientation === 1 ? 'right' : 'left']: dotSize,
              top: -height / 2,
              width: pillWidth,
              height,
              paddingInline: 4 * unit,
              paddingBottom: unit,
              borderWidth: unit,
              borderColor: 'rgba(255, 255, 255, 0.2)',
              backgroundColor: 'rgba(0, 0, 0, 0.6)',
              color: '#fff',
              fontWeight: 400,
              fontSize: fontSize === undefined ? height * 0.45 : fontSize <= 2 ? fontSize * data.height : fontSize,
              ...pillStyle
            }}
          >
            <span className="truncate">{sticker.text}</span>
          </div>
        </div>
      )
    })}
  </div>
)
