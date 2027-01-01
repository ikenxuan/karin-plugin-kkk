/** 快手图文作品的海报数据。 */
export interface KuaishouImageWorkData {
  /** 按作品顺序排列的全部图片地址，首张用作封面。 */
  images: string[]
  /** 作者昵称。 */
  userName?: string
  /** 作者头像地址。 */
  headUrl?: string
  /** 快手号。 */
  kwaiId?: string
  /** 作品正文。 */
  caption?: string
  /** 已格式化的发布时间。 */
  createTime?: string
  /** 作品分享链接，用于生成二维码。 */
  shareUrl?: string
  /** 浏览量。 */
  viewCount?: number
  /** 点赞数。 */
  likeCount?: number
  /** 评论数。 */
  commentCount?: number
  /** 分享次数。 */
  shareCount?: number
}
