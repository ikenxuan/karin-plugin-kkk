import type { SuccessAmagiClient } from '@ikenxuan/amagi'

import { canFallbackDouyinApi } from './apiFallback'
import { type DouyinWebAppSource, requireDouyinWebAppResult } from './webApp'

type CommentApi = SuccessAmagiClient['douyin']

export interface DouyinCommentOptions {
  app?: boolean
  requestMode?: 'web-mobile' | 'web-app'
  webAppSource?: DouyinWebAppSource
  appFallback?: boolean
}

/** 评论扩展优先用移动 Web，只有明确不可用才回退 App。 */
export const fetchDouyinComments = async (
  api: CommentApi,
  params: { aweme_id: string; number: number },
  preferMobile: boolean,
  fallbackToApp: boolean,
  webAppSource?: DouyinWebAppSource
) => {
  if (webAppSource) {
    const request = { ...params, request_mode: 'web-app' as const }
    const result =
      webAppSource === 'web-guest' ? requireDouyinWebAppResult(await api.web.guest.comments(request)) : await api.web.comments(request)
    return { result, options: { app: false, requestMode: 'web-app', webAppSource } satisfies DouyinCommentOptions }
  }
  if (!preferMobile) return { result: await api.web.comments(params), options: { app: false } satisfies DouyinCommentOptions }
  try {
    return {
      result: await api.web.comments({ ...params, request_mode: 'web-mobile' }),
      options: { app: false, requestMode: 'web-mobile', appFallback: fallbackToApp } satisfies DouyinCommentOptions
    }
  } catch (error) {
    if (!canFallbackDouyinApi(error)) throw error
    return fallbackToApp
      ? { result: await api.app.comments(params), options: { app: true } satisfies DouyinCommentOptions }
      : { result: await api.web.comments(params), options: { app: false } satisfies DouyinCommentOptions }
  }
}

/** 回复跟随一级评论的来源与模式，保留多图与实况图。 */
export const fetchDouyinCommentReplies = async (
  api: Pick<CommentApi, 'web' | 'app'>,
  params: { aweme_id: string; comment_id: string; number: number },
  options: DouyinCommentOptions
) => {
  if (options.webAppSource) {
    const request = { ...params, request_mode: 'web-app' as const }
    return options.webAppSource === 'web-guest'
      ? requireDouyinWebAppResult(await api.web.guest.commentReplies(request))
      : api.web.commentReplies(request)
  }
  if (options.app) return api.app.commentReplies(params)
  try {
    return await api.web.commentReplies({ ...params, ...(options.requestMode ? { request_mode: options.requestMode } : {}) })
  } catch (error) {
    if (!options.requestMode || !canFallbackDouyinApi(error)) throw error
    return options.appFallback ? api.app.commentReplies(params) : api.web.commentReplies(params)
  }
}
