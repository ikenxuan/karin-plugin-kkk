import { format, fromUnixTime } from 'date-fns'
import { Clock, MapPin } from 'lucide-react'
import React from 'react'

import { cn } from '../../../utils/cn'

interface WorkPublicationProps {
  time?: string
  timestamp?: number
  location?: string
  className?: string
  iconSize?: number
}

/** 仅显示层去掉分隔点，原始时间、地区字段和映射不变。 */
const displayText = (value?: string): string | undefined => value?.trim().replace(/\s*[·•]\s*/g, ' ') || undefined

/** 发布时间和作品发布地共用一行，作者 IP 跟随账号展示。 */
export const WorkPublication: React.FC<WorkPublicationProps> = ({ time, timestamp, location, className, iconSize = 28 }) => {
  const text = displayText(time)
  const date =
    text && text !== '发布时间未知'
      ? text
      : typeof timestamp === 'number' && Number.isSafeInteger(timestamp) && timestamp > 0 && timestamp < 253402300800
        ? format(fromUnixTime(timestamp), 'yyyy-MM-dd HH:mm')
        : undefined
  const place = displayText(location)

  return (
    <div
      data-work-publication=""
      className={cn(
        'flex min-w-0 flex-wrap items-start gap-x-[1.2em] gap-y-1 text-[30px] leading-[1.4] text-foreground/85 dark:text-muted',
        className
      )}
    >
      {!date && !place && '发布时间未知'}
      {date && (
        <span data-publication-time="" className="inline-flex min-w-0 max-w-full items-start gap-[0.32em]">
          <Clock data-publication-time-icon="" size={iconSize} className="mt-[0.2em] shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words select-text [overflow-wrap:anywhere]">{date}</span>
        </span>
      )}{' '}
      {place && (
        <span data-publication-location="" className="inline-flex min-w-0 max-w-full items-start gap-[0.32em]">
          <MapPin data-publication-location-icon="" size={iconSize} className="mt-[0.2em] shrink-0" aria-hidden="true" />
          <span className="relative -top-[0.067em] min-w-0 break-words select-text [overflow-wrap:anywhere]">{place}</span>
        </span>
      )}
    </div>
  )
}
