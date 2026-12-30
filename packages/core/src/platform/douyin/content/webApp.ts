import type { AmagiResult, AmagiSuccess } from '@ikenxuan/amagi'

import { AmagiError } from '@/module/utils/amagi/client'

/** 来源在请求开始前选定；不把失败当作更换 Cookie 或注册原生 App 的理由。 */
export type DouyinWebAppSource = 'web-cookie' | 'web-guest'

/** SDK 的游客管理器保留原始信封语义，在插件业务边界统一失败必抛。 */
export const requireDouyinWebAppResult = <T>(result: AmagiResult<T>): AmagiSuccess<T> => {
  if (!result.success) throw new AmagiError(result)
  return result
}
