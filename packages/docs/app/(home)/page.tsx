import type { Metadata } from 'next'

import { OrchestratedHome } from '@/components/home/OrchestratedHome'

export const metadata: Metadata = {
  title: '多平台内容解析与动态推送',
  description: 'karin-plugin-kkk 为 Karin 群聊带来抖音、哔哩哔哩、快手与小红书解析、评论渲染、弹幕烧录、动态推送及媒体卡片。'
}

export default function HomePage() {
  return <OrchestratedHome />
}
