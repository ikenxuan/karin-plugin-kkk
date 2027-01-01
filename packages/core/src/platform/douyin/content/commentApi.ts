import type { SuccessAmagiClient } from '@ikenxuan/amagi'

import { canFallbackDouyinApi } from './apiFallback'
import { type DouyinWebAppSource, getDouyinGuestResponseSource, requireDouyinWebAppResult } from './webApp'

type CommentApi = SuccessAmagiClient['douyin']

export interface DouyinCommentOptions {
  app?: boolean
  requestMode?: 'web' | 'web-mobile' | 'web-app'
  webAppSource?: DouyinWebAppSource
  appFallback?: boolean
  /** 已定位的目标评论卡片只展示该评论，不为获取自身详情请求回复列表。 */
  skipReplies?: boolean
}

/** 正常主评论显式 Web-App 保留多图；仅旧移动 Web 兼容模式允许已有回退。 */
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
      webAppSource === 'web-guest'
        ? requireDouyinWebAppResult(await api.web.guest.comments({ ...request, fallback_to_web: true }))
        : requireDouyinWebAppResult(await api.web.comments(request))
    const requestMode = webAppSource === 'web-guest' && getDouyinGuestResponseSource(result) === 'web' ? 'web' : 'web-app'
    return { result, options: { app: false, requestMode, webAppSource } satisfies DouyinCommentOptions }
  }
  if (!preferMobile)
    return { result: requireDouyinWebAppResult(await api.web.comments(params)), options: { app: false } satisfies DouyinCommentOptions }
  try {
    return {
      result: requireDouyinWebAppResult(await api.web.comments({ ...params, request_mode: 'web-mobile' })),
      options: { app: false, requestMode: 'web-mobile', appFallback: fallbackToApp } satisfies DouyinCommentOptions
    }
  } catch (error) {
    if (!canFallbackDouyinApi(error)) throw error
    return fallbackToApp
      ? { result: requireDouyinWebAppResult(await api.app.comments(params)), options: { app: true } satisfies DouyinCommentOptions }
      : { result: requireDouyinWebAppResult(await api.web.comments(params)), options: { app: false } satisfies DouyinCommentOptions }
  }
}

/** 回复跟随一级评论的来源与模式，保留多图与实况图。 */
export const fetchDouyinCommentReplies = async (
  api: Pick<CommentApi, 'web' | 'app'>,
  params: { aweme_id: string; comment_id: string; number: number },
  options: DouyinCommentOptions
) => {
  if (options.webAppSource === 'web-guest' && options.requestMode === 'web') {
    return requireDouyinWebAppResult(await api.web.guest.commentReplies({ ...params, request_mode: 'web' }))
  }
  if (options.webAppSource || options.requestMode === 'web-app') {
    const request = { ...params, request_mode: 'web-app' as const }
    return options.webAppSource === 'web-guest'
      ? requireDouyinWebAppResult(await api.web.guest.commentReplies({ ...request, fallback_to_web: true }))
      : requireDouyinWebAppResult(await api.web.commentReplies(request))
  }
  if (options.app) return requireDouyinWebAppResult(await api.app.commentReplies(params))
  try {
    return requireDouyinWebAppResult(
      await api.web.commentReplies({ ...params, ...(options.requestMode ? { request_mode: options.requestMode } : {}) })
    )
  } catch (error) {
    if (!options.requestMode || !canFallbackDouyinApi(error)) throw error
    return options.appFallback
      ? requireDouyinWebAppResult(await api.app.commentReplies(params))
      : requireDouyinWebAppResult(await api.web.commentReplies(params))
  }
}
