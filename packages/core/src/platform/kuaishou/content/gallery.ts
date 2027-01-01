import type { KuaishouVideoWorkResponse } from '@ikenxuan/amagi'

const imageHost = /^(?:[a-z0-9-]+\.)+(?:yximgs|kwimgs)\.com$/i

function atlasUrls(atlas: KuaishouVideoWorkResponse['atlas']): string[] {
  if (!Array.isArray(atlas?.list)) return []
  const hosts = Array.isArray(atlas.cdnList) ? atlas.cdnList.map((item) => item?.cdn) : []
  if (Array.isArray(atlas.cdn)) hosts.push(...atlas.cdn)
  const host = hosts.find((value) => typeof value === 'string' && imageHost.test(value))
  if (!host) return []

  return atlas.list.map((path) => (typeof path === 'string' && /^\/[^/\\\s][^\\\s]*$/.test(path) ? `https://${host}${path}` : ''))
}

function pickImage(urls: string[]): string {
  // GIF、WebP 可以保留多帧，扩展名本身不能证明图片会动。
  return (
    urls.find((url) => /^[^?#]+\.gif(?:[?#]|$)/i.test(url)) ||
    urls.find((url) => /^[^?#]+\.webp(?:[?#]|$)/i.test(url)) ||
    urls.find(Boolean) ||
    ''
  )
}

/** 返回按原顺序排列的图片。非图片作品返回 undefined，图片地址全无效时返回空数组。 */
export function pickKuaishouImages(work: KuaishouVideoWorkResponse): string[] | undefined {
  const { photo, atlas } = work
  const ext = photo?.ext_params?.atlas
  if (atlas || ext || photo?.photoType === 'VERTICAL_ATLAS' || photo?.photoType === 'HORIZONTAL_ATLAS') {
    // 两处图集是同一组图片的不同格式，按下标选一份，不能先过滤再配对。
    const original = atlasUrls(atlas)
    const alternate = atlasUrls(ext)
    return Array.from({ length: Math.max(original.length, alternate.length) }, (_, i) => pickImage([original[i], alternate[i]])).filter(
      Boolean
    )
  }

  if (photo?.photoType !== 'SINGLE_PICTURE') return undefined
  const urls = [photo.coverUrls, photo.webpCoverUrls].flatMap((items) => (Array.isArray(items) ? items.map((item) => item?.url) : []))
  return [pickImage(urls.filter(isKuaishouImageUrl))].filter(Boolean)
}

export function isKuaishouImageUrl(url: unknown): url is string {
  if (typeof url !== 'string' || !URL.canParse(url)) return false
  const parsed = new URL(url)
  return parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.port && imageHost.test(parsed.hostname)
}
