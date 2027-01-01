const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined

const identity = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined)

const authorIp = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length <= 128 && value.trim() ? value.trim() : undefined

/** 任一共有身份冲突即拒绝；同昵称或缺身份不能证明是同一位作者。 */
const sameAuthor = (author: Record<string, unknown>, candidate: Record<string, unknown>): boolean => {
  let matched = false
  for (const key of ['sec_uid', 'uid'] as const) {
    const expected = identity(author[key])
    const actual = identity(candidate[key])
    if (!expected || !actual) continue
    if (expected !== actual) return false
    matched = true
  }
  return matched
}

/** 返回匹配同一作品作者的既有主页资料，不能把推荐者资料贴到作者头部。 */
export const getDouyinMatchingAuthorProfile = <T extends { user?: unknown }>(
  authorValue: unknown,
  ...profiles: Array<T | null | undefined>
): T | undefined => {
  const author = record(authorValue)
  if (!author) return undefined
  return (
    profiles.find((profile) => {
      const candidate = record(profile?.user)
      return Boolean(candidate && sameAuthor(author, candidate))
    }) ?? undefined
  )
}

/** 只使用作品作者或匹配作者的既有资料，不新增请求、不从作品位置反推作者。 */
export const getDouyinAuthorIpLocation = (work: unknown): string | undefined => {
  const data = record(work)
  const author = record(data?.author)
  if (!author) return undefined
  for (const profile of [data?.author_user_info, data?.user_info]) {
    const candidate = record(record(profile)?.user)
    if (!candidate || !sameAuthor(author, candidate)) continue
    const location = authorIp(candidate.ip_location)
    if (location) return location
  }
  return authorIp(author.ip_location)
}
