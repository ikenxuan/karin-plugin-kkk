/** 提示属于整条评论的图片组，不表示每张图均为 AI。数组错位时不使用逐图标记。 */
export const hasAiCommentImages = (
  images: readonly string[] | null | undefined,
  commentFlag: unknown,
  imageFlags?: readonly unknown[]
): boolean => {
  if (!images?.some((image) => typeof image === 'string' && image.length > 0)) return false
  if (commentFlag === true) return true
  if (imageFlags?.length !== images.length) return false
  return images.some((image, index) => typeof image === 'string' && image.length > 0 && imageFlags[index] === true)
}

/** 兼容作品AI提示助手；通用作品提示/作者声明逻辑独立放在 work-notice。 */
export { getDouyinWorkAiLabel } from './work-notice'
