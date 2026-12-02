import { defineTemplate } from '@karinjs/template-react'

import { ImageSticker } from './components/ImageSticker'

export default defineTemplate({
  name: '抖音图文贴字',
  description: '按 App 返回的位置和样式将贴字绘制到原图上',
  component: ImageSticker
})
