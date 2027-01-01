/** 只读取作品顶层的提示和 AI 标记，不从正文或评论推断。 */
const workNotice = (work: unknown) => {
  if (!work || typeof work !== 'object' || Array.isArray(work)) return undefined
  const { risk_infos, is_aigc_media } = work as { risk_infos?: unknown; is_aigc_media?: unknown }
  const risk =
    risk_infos && typeof risk_infos === 'object' && !Array.isArray(risk_infos)
      ? (risk_infos as { content?: unknown; warn?: unknown })
      : undefined
  const content = risk?.warn === true && typeof risk.content === 'string' && risk.content.trim() ? risk.content : ''
  return { content, isAi: is_aigc_media === true }
}

/** 保留作者声明原文，不把声明当成平台的 AI 标记。 */
export const getDouyinAuthorDeclaration = (work: unknown): string | undefined => {
  const content = workNotice(work)?.content
  return content && /^作者声明[：:]/.test(content.trim()) ? content : undefined
}

/** 通用作品提示与作者声明、AI标记独立。 */
export const getDouyinWorkNotice = (work: unknown): string | undefined => {
  const content = workNotice(work)?.content
  return content && !/^作者声明[：:]/.test(content.trim()) ? content : undefined
}

export const getDouyinWorkAiLabel = (work: unknown): '作品含 AI 生成内容' | undefined => {
  const notice = workNotice(work)
  return notice?.isAi || notice?.content.trim() === '作品含 AI 生成内容' ? '作品含 AI 生成内容' : undefined
}
