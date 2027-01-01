/** 本模板的数据类型（路由 index.tsx 与 components/ 实现共用）。 */

/**
 * 抖音推荐列表组件属性接口
 */
export interface DouyinRecommendListData {
  /** 图片URL */
  image_url: string
  /** 描述内容 */
  desc: string
  /** 点赞数 */
  dianzan: string
  /** 评论数 */
  pinglun: string
  /** 收藏数 */
  shouchang: string
  /** 推荐数 */
  tuijian: string
  /** 分享数 */
  share: string
  /** 创建时间 */
  create_time: string
  /** 发布时间戳（秒），缺少时间文本时用于显示准确时间。 */
  create_time_timestamp?: number
  /** 作品作者的真实 IP 属地，不使用推荐者或作品 IP 回填。 */
  author_ip_location?: string
  /** 被推荐作品自身 IP 属地，不是推荐者或作者 IP */
  ip_location?: string
  /** 插件离线换算的作品发布地 */
  publish_location?: string
  /** 作品 risk_infos 中的非声明提示原文，不按 type 数值推断 AI。 */
  platform_notice?: string
  /** 平台作品AI提示，与作者声明独立，不借评论标记。 */
  ai_label?: '作品含 AI 生成内容'
  /** 作者在作品上的声明原文，不把声明字段视为AI事实。 */
  author_declaration?: string
  /** 推荐者（订阅者）用户名 */
  recommender_username: string
  /** 推荐者头像URL */
  recommender_avatar: string
  /** 推荐者抖音号 */
  recommender_douyin_id: string
  /** 作品作者用户名 */
  author_username: string
  /** 作品作者头像URL */
  author_avatar: string
  /** 作品作者抖音号 */
  author_douyin_id: string
  /** 分享链接 */
  share_url: string
}
