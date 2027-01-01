import type { AmagiFailure, AmagiResult, AmagiSuccess } from '@ikenxuan/amagi'

import { AmagiError } from '@/module/utils/amagi/client'

/** 来源在请求开始前选定；不把失败当作更换 Cookie 或注册原生 App 的理由。 */
export type DouyinWebAppSource = 'web-cookie' | 'web-guest'

const record = (input: unknown): input is Record<string, unknown> => input !== null && typeof input === 'object' && !Array.isArray(input)

/** 只认SDK明确标记的实际返回来源，普通Web回退不能被视作App发布地成功。 */
export const getDouyinGuestResponseSource = (result: unknown): 'web' | 'web-mobile' | 'web-app' | undefined => {
  if (!record(result) || !record(result.meta) || !record(result.meta.douyinGuest)) return undefined
  const source = result.meta.douyinGuest.source
  return source === 'web' || source === 'web-mobile' || source === 'web-app' ? source : undefined
}

/** 只投影同作品已知过滤失败的安全token；不保存凭据、不把story_25_filter猜成TTL。 */
export const withDouyinWorkFilterReason = (failure: AmagiFailure, awemeId: string): AmagiFailure => {
  const { error, meta } = failure
  if (
    meta.endpoint !== 'douyin.appWebCookieWork' ||
    error.kind !== 'forbidden' ||
    !['CONTENT_FILTERED', 'PRIVATE', 'SOURCE_RESTRICTED'].includes(error.code)
  )
    return failure
  const raw = error.raw
  const filter = record(raw) && record(raw.filter_detail) ? raw.filter_detail : undefined
  const token = filter?.filter_reason
  const id = filter?.aweme_id
  if (
    !filter ||
    typeof token !== 'string' ||
    !/^[A-Za-z0-9_]{1,160}$/.test(token) ||
    !((typeof id === 'string' && /^\d+$/.test(id)) || (typeof id === 'number' && Number.isSafeInteger(id) && id > 0)) ||
    String(id) !== awemeId
  )
    return failure
  if (error.message.includes(token)) return failure
  const message = `${error.message}（平台过滤原因：${token}）`
  return {
    ...failure,
    message,
    error: {
      ...error,
      message,
      platform: { code: error.platform?.code ?? '', message: error.platform?.message ? `${error.platform.message}（${token}）` : token }
    }
  }
}

const hasDouyinWebAppData = <T>(result: AmagiSuccess<T>): result is AmagiSuccess<NonNullable<T>> =>
  result.data !== undefined && result.data !== null

/** SDK 的游客管理器保留原始信封语义，在插件业务边界统一失败必抛。 */
export const requireDouyinWebAppResult = <T>(result: AmagiResult<T>, awemeId?: string): AmagiSuccess<NonNullable<T>> => {
  if (!result.success) throw new AmagiError(awemeId ? withDouyinWorkFilterReason(result, awemeId) : result)
  if (!hasDouyinWebAppData(result)) {
    const message = '接口未返回有效数据'
    throw new AmagiError({
      success: false,
      message,
      error: { code: 'EMPTY_RESPONSE', kind: 'parse', message, retryable: false },
      meta: result.meta
    })
  }
  return result
}

/** 作品专用异步守卫：兼容SDK信封与插件已抛异常，只补安全原原因，不换身份或重放。 */
export const requireDouyinWebAppWorkResult = async <T>(returned: Promise<AmagiResult<T>>, awemeId: string): Promise<AmagiSuccess<T>> => {
  try {
    return requireDouyinWebAppResult(await returned, awemeId)
  } catch (error) {
    if (error instanceof AmagiError) {
      const failure = withDouyinWorkFilterReason(error.envelope, awemeId)
      if (failure !== error.envelope) throw new AmagiError(failure)
    }
    throw error
  }
}
