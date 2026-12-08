/** 实验室功能配置。 */
export interface laboratoryConfig {
  /** 抖音扩展解析能力；字段名为兼容旧配置沿用。 */
  douyinApp: {
    /** App 签名服务的 HTTP(S) base URL，仅填写服务根地址，不带接口路径。 */
    signUrl: string
    /** 是否在消息中解析抖音 App 分享口令。 */
    commandParse: boolean
    /** 是否优先使用移动 Web 解析日常作品，不可用时回退 App。 */
    dailyWork: boolean
    /** 是否优先使用移动 Web 获取多图和 Live Photo 评论，不可用时回退 App。 */
    appComments: boolean
    /** 是否将 Web/App 图片贴字按接口位置与样式渲染到图片上 */
    imageStickerOverlay: boolean
  }
}
