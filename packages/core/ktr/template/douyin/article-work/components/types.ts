/** 本模板的数据类型（路由 index.tsx 与 components/ 实现共用）。 */

/**
 * 文章图片信息
 */
interface ArticleImage {
  /** AI高清图片URL */
  ai_high_image_url: string
  /** 高清图片URL */
  high_image_url: string
  /** Markdown图片URL */
  markdown_url: string
  /** 原始图片 URL */
  origin_image_url: string
  /** CDN 重采样图片 URL */
  resize_url?: string
  /** 同源图片 URL 备选 */
  same_url?: string
}

/**
 * 抖音文章作品组件属性接口
 */
export interface DouyinArticleWorkData {
  /** 文章标题 */
  title: string
  /** 文章Markdown内容 */
  markdown: string
  /** 文章头图；来源为 Web/App fe_data.head_poster_list */
  cover_url?: string
  /** 文章图片列表 */
  images: ArticleImage[]
  /** 阅读时间(分钟) */
  read_time: number
  /** 点赞数 */
  dianzan: string
  /** 评论数 */
  pinglun: string
  /** 收藏数 */
  shouchang: string
  /** 分享数 */
  share: string
  /** 创建时间 */
  create_time: string
  /** 发布时间戳（秒），缺少时间文本时用于显示准确时间。 */
  create_time_timestamp?: number
  /** 作者资料中的真实 IP 属地，不由作品 IP 或发布地回填。 */
  author_ip_location?: string
  /** 作品 IP 属地，不是作者 IP */
  ip_location?: string
  /** 插件离线换算的作品发布地 */
  publish_location?: string
  /** 作品 risk_infos 中的非声明提示原文，不按 type 数值推断 AI。 */
  platform_notice?: string
  /** 平台作品AI提示，与作者声明独立，不借评论标记。 */
  ai_label?: '作品含 AI 生成内容'
  /** 作者在作品上的声明原文，不把声明字段视为AI事实。 */
  author_declaration?: string
  /** 用户头像URL */
  avater_url: string
  /** 用户名 */
  username: string
  /** 抖音号 */
  抖音号: string
  /** 获赞数 */
  获赞: string
  /** 关注数 */
  关注: string
  /** 粉丝数 */
  粉丝: string
  /** 分享链接 */
  share_url: string
}
