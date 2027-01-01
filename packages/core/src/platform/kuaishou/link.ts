// 消息和二维码共用；卡片里的斜杠可能带 JSON 转义。
export const kuaishouLink =
  /https?:\\?\/\\?\/(?:v\.kuaishou\.com|(?:[\w-]+\.)*kuaishou\.com\\?\/(?:short-video|f)|(?:[\w-]+\.)*(?:gifshow|chenzhongtech)\.com\\?\/fw\\?\/photo)\\?\/[\w-][\w.?%&+=/#-]*/i
