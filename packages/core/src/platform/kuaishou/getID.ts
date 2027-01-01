import { Networks } from '@/module/utils/Network'
import { logger } from '@/module/utils/runtime/logger'
import type { KuaishouDataTypes } from '@/types'

export interface ExtendedKuaishouOptionsType {
  type: KuaishouDataTypes[keyof KuaishouDataTypes]
  [x: string]: any
}

/**
 * @param url 分享链接
 * @param log 输出日志，默认true
 */
export const getKuaishouID = async (url: string, log = true) => {
  let link = new URL(url)
  if (link.hostname === 'v.kuaishou.com' || link.pathname.startsWith('/f/')) {
    link = new URL(await new Networks({ url }).getLongLink())
  }

  // 匹配 kuaishou.com/short-video/{id} 格式的链接
  const work = /(?:^|\.)(?:kuaishou\.com\/short-video|(?:gifshow|chenzhongtech)\.com\/fw\/photo)\/([\w-]+)\/?$/
  const photoId = link.searchParams.get('photoId') || work.exec(link.hostname + link.pathname)?.[1]
  if (!photoId) throw new Error('无法获取作品ID')

  const result = { type: 'one_work' as const, photoId }
  if (log) logger.debug(result)
  return result
}
