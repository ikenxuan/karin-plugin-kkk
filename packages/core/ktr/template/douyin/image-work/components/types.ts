/** 本模板的数据类型（路由 index.tsx 与 components/ 实现共用）。 */
import type { RichTextDocument } from '@kkk/richtext'

/** 抖音图文中单张媒体的类型。组件内需要时从总类型逐步取：DouyinImageWorkData['image_list']['images'][number]['media_type'] */
type DouyinImageMediaType = 'static' | 'live' | 'clip'

/**
 * 抖音图文作品组件属性接口
 */
export interface DouyinImageWorkData {
  /** 图文图片列表（首项为封面；组件从索引 1 起最多展示 3 张预览图） */
  image_list: {
    /** 图片列表，按原始顺序排列 */
    images: Array<{
      /** 图片 URL */
      url: string
      /** 媒体类型 */
      media_type: DouyinImageMediaType
    }>
    /** 作品总图片数（包含封面） */
    total_count: number
  }
  /** 标题（从描述中按首个句号拆分，含有效 @ 用户与 topic 节点） */
  title?: RichTextDocument
  /** 描述内容（去除标题后的正文，含有效 @ 用户、topic/lineBreak 节点） */
  desc: RichTextDocument
  /** 作者资料中的真实 IP 属地，不由作品 IP 或发布地回填。 */
  author_ip_location?: string
  /** 作品 IP 属地（仅作品字段，不是作者属地） */
  ip_location?: string
  /** 插件离线换算的作品发布地，缺少可靠证据时不显示 */
  publish_location?: string
  /** 作品 risk_infos 中的非声明提示原文，不按 type 数值推断 AI。 */
  platform_notice?: string
  /** 平台作品AI提示，与作者声明独立，不借评论标记。 */
  ai_label?: '作品含 AI 生成内容'
  /** 作者在作品上的声明原文，不把声明字段视为AI事实。 */
  author_declaration?: string
  /** 已验证原始秒数的格式化显示，非法或缺失时为“发布时间未知” */
  create_time_text?: string
  /** 热点搜索词 */
  suggest_word?: {
    hint_text: string
    word: string
  }
  /** 背景音乐信息 */
  music?: {
    /** 音乐作者 */
    author: string
    /** 音乐标题 */
    title: string
    /** 音乐封面 URL */
    cover?: string
  }
  /** 点赞数 */
  dianzan: string
  /** 评论数 */
  pinglun: string
  /** 收藏数 */
  shouchang: string
  /** 分享数 */
  share: string
  /** 创建时间（Unix 时间戳，秒） */
  create_time: number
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
  /** 动态类型 */
  dynamicTYPE?: string
  /** 合作信息 */
  cooperation_info?: {
    co_creator_nums: number
    co_creators: Array<{
      avatar_url?: string
      nickname: string
      role_title: string
    }>
  }
}
