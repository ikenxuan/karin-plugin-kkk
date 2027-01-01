import type { SuccessAmagiClient } from '@ikenxuan/amagi'

import { fetchDouyinWork, type DouyinWebMobileSource } from '../content/work'
import { buildDouyinWorkDetail } from '../types'
import type { DouyinWorkPushItem } from './types'

/** 已筛选推送从起点选账号App或游客网页详情；仅成功且缺媒体才同身份补充，订阅者资料独立。 */
export const refreshDouyinPushWork = async (
  api: SuccessAmagiClient['douyin'],
  item: DouyinWorkPushItem,
  awemeId: string,
  source: DouyinWebMobileSource
): Promise<DouyinWorkPushItem> => {
  const result = await fetchDouyinWork(
    api,
    awemeId,
    source === 'web-cookie'
      ? { webAppSource: source, webAppDetailProfile: 'default', webMediaSupplement: true }
      : { webAppSource: source, webAppDetailProfile: 'default', guestWebFallback: true }
  )
  return {
    ...item,
    Detail_Data: buildDouyinWorkDetail(result.data.aweme_detail, {
      user_info: item.Detail_Data.user_info,
      ...(item.Detail_Data.author_user_info ? { author_user_info: item.Detail_Data.author_user_info } : {})
    })
  }
}
