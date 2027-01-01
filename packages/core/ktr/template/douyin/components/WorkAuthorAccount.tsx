import { Hash } from 'lucide-react'
import React from 'react'

interface WorkAuthorAccountProps {
  account: string
  authorIp?: string
  compact?: boolean
}

export const WorkAuthorAccount: React.FC<WorkAuthorAccountProps> = ({ account, authorIp, compact }) => {
  const ip = authorIp?.trim().replace(/^IP\s*(?:属地)?\s*[:：]\s*/i, '')

  return (
    <div className={`flex min-w-0 items-center text-foreground/85 dark:text-muted ${compact ? 'text-xl' : 'mt-3 text-[30px]'}`}>
      {!compact && <Hash size={28} className="mr-2 shrink-0" aria-hidden="true" />}
      <span className="truncate select-text">抖音号: {account}</span>
      {ip && (
        <>
          <span aria-hidden="true" className="mx-[0.8em] h-[0.8em] shrink-0 border-l-2 border-foreground/20" />
          <span data-author-ip="" className="max-w-[45%] shrink-0 truncate text-[0.94em] select-text">
            IP：{ip}
          </span>
        </>
      )}
    </div>
  )
}
