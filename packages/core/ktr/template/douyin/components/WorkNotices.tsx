import React from 'react'

import { cn } from '../../../utils/cn'
import { DouyinAuthorDeclarationIcon, DouyinWorkNoticeIcon } from './Icons'

interface WorkNoticesProps {
  author_declaration?: string
  platform_notice?: string
  ai_label?: string
  className?: string
}

/** 作者声明、平台通用提示和兼容 AI 标签独立展示，不从文案推断 AI 类型。 */
export const WorkNotices: React.FC<WorkNoticesProps> = ({ author_declaration, platform_notice, ai_label, className }) => {
  const hasDeclaration = Boolean(author_declaration?.trim())
  const notices = [platform_notice, ai_label].filter(
    (text, index, values): text is string =>
      Boolean(text?.trim()) && values.findIndex((candidate) => candidate?.trim() === text?.trim()) === index
  )

  if (!hasDeclaration && notices.length === 0) return null

  return (
    <div
      data-work-notices=""
      className={cn(
        'flex min-w-0 flex-wrap items-start gap-x-8 gap-y-1 text-[28px] leading-[1.45] text-foreground/85 dark:text-muted',
        className
      )}
    >
      {hasDeclaration && (
        <div data-author-declaration="" className="inline-flex min-w-0 max-w-full items-start gap-[0.36em]">
          <DouyinAuthorDeclarationIcon className="mt-[0.225em]" />
          <span className="min-w-0 whitespace-pre-wrap break-words select-text [overflow-wrap:anywhere]">{author_declaration}</span>
        </div>
      )}
      {notices.map((text) => (
        <div key={text} data-work-notice="" className="inline-flex min-w-0 max-w-full items-start gap-[0.36em]">
          <DouyinWorkNoticeIcon className="mt-[0.225em]" />
          <span className="min-w-0 whitespace-pre-wrap break-words select-text [overflow-wrap:anywhere]">{text}</span>
        </div>
      ))}
    </div>
  )
}
