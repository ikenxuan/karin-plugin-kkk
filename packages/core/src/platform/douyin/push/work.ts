import type { SuccessAmagiClient } from '@ikenxuan/amagi'

import type { DouyinWebAppSource } from '../content/webApp'
import { fetchDouyinWork } from '../content/work'
import { buildDouyinWorkDetail } from '../types'
import type { DouyinWorkPushItem } from './types'

/** 已筛选的作品推送再取同 ID Web-App 扩展字段，订阅者资料不混入作品原始字段。 */
export const refreshDouyinPushWork = async (
  api: SuccessAmagiClient['douyin'],
  item: DouyinWorkPushItem,
  awemeId: string,
  source: DouyinWebAppSource
): Promise<DouyinWorkPushItem> => {
  const result = await fetchDouyinWork(api, awemeId, { webAppSource: source })
  return {
    ...item,
    Detail_Data: buildDouyinWorkDetail(result.data.aweme_detail, {
      user_info: item.Detail_Data.user_info,
      ...(item.Detail_Data.author_user_info ? { author_user_info: item.Detail_Data.author_user_info } : {})
    })
  }
}
