/** 本模板的数据类型（路由 index.tsx 与 components/ 实现共用）。 */
export interface DouyinImageStickerData {
  /** 原图 URL 或浏览器可显示的 data URL */
  image: string
  /** 原图像素宽度 */
  width: number
  /** 原图像素高度 */
  height: number
  /** 当前图片上的贴字 */
  stickers: Array<{
    /** 贴字文字 */
    text: string
    /** 锚点圆心的横坐标，相对图片宽度 */
    x: number
    /** 锚点圆心的纵坐标，相对图片高度 */
    y: number
    /** 宽度，相对图片宽度 */
    width: number
    /** 高度，相对图片高度 */
    height: number
    /** 旋转角度（度） */
    rotation: number
    /** 缩放比例 */
    scale: number
    /** 1 向左展开，旧数据未指定时向右展开 */
    orientation?: number
    /** 贴字样式 */
    style: {
      color?: string
      backgroundColor?: string
      borderColor?: string
      borderWidth?: number
      borderRadius?: number
      opacity?: number
      fontWeight?: number
      fontFamily?: string
      fontSize?: number
      indicatorColor?: string
    }
  }>
}
