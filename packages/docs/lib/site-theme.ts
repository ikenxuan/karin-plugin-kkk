export function getSiteTheme(pathname: string) {
  const isDocs = pathname === '/docs' || pathname.startsWith('/docs/')

  // forcedTheme 只覆盖当前显示，保留用户保存的明暗或跟随系统偏好。
  return { forcedTheme: isDocs ? undefined : 'dark', hotKey: isDocs ? 'd' : false } as const
}
