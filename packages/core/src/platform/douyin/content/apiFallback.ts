/** 只对明确的不可用结果换接口，平台风控、限流和网络故障保留原始异常。 */
export const canFallbackDouyinApi = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') return false
  const failure = error as { amagiCode?: string; kind?: string; httpStatus?: number }
  if (failure.kind === 'auth' || failure.kind === 'risk' || failure.httpStatus === 403 || failure.httpStatus === 429) return false
  return failure.amagiCode === 'NOT_FOUND' || failure.amagiCode === 'EMPTY_RESPONSE'
}

/** HTTP 成功但没有目标作品不能继续进入媒体消费。 */
export const unavailableDouyinWork = (): Error =>
  Object.assign(new Error('获取作品详情失败，可能是因为该作品已被删除或设置为私密。'), {
    kind: 'not_found',
    amagiCode: 'NOT_FOUND'
  })
