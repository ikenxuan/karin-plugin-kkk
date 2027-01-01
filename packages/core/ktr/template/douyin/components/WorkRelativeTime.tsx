import { formatDistanceToNow, fromUnixTime } from 'date-fns'
import { zhCN } from 'date-fns/locale'
import { Clock3 } from 'lucide-react'
import React from 'react'

interface WorkRelativeTimeProps {
  timestamp?: number
  iconSize?: number
}

/** 顶部沿用作品原始秒数显示相对时间，底部完整发布时间保持独立。 */
export const WorkRelativeTime: React.FC<WorkRelativeTimeProps> = ({ timestamp, iconSize = 28 }) => {
  if (typeof timestamp !== 'number' || !Number.isSafeInteger(timestamp) || timestamp <= 0 || timestamp >= 253402300800) return null

  const text = formatDistanceToNow(fromUnixTime(timestamp), { addSuffix: true, locale: zhCN })
  return (
    <span data-work-relative-time="" className="inline-flex shrink-0 items-center gap-2">
      <Clock3 size={iconSize} className="shrink-0" aria-hidden="true" />
      <span data-relative-time-text="" className="select-text">
        {text}
      </span>
    </span>
  )
}
