import { createClient } from '@ikenxuan/amagi'

/** 移动评论表情元信息是公开资源端点，不继承账号Cookie或原生设备/签名配置。 */
export const requestDouyinCommentEmojiMetadata = async (): Promise<unknown> =>
  createClient({ request: { timeout: 20_000, maxRedirects: 0 } }).douyin.app.guestEmojiResource()
