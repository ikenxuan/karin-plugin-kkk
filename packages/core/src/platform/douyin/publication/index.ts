import { createResolver } from './resolve'
import type { PublishLocation, PublishLocationResolver, PublishLocationResolverOptions } from './types'
import { createWorkPublicationResolver, type DouyinWorkPublication } from './view'

export type {
  PublishLocation,
  PublishLocationDowngradeReason,
  PublishLocationFields,
  PublishLocationLevel,
  PublishLocationSource,
  PublishLocationResolver,
  PublishLocationResolverOptions
} from './types'

const withoutData = createResolver()
let defaultResolver = withoutData

/** 插件专用离线转换入口，不导入 amagi 转换器，不创建网络客户端。 */
export const createPublishLocationResolver = (options: PublishLocationResolverOptions = {}): PublishLocationResolver =>
  options.dataDirectory ? createResolver(options.dataDirectory) : resolvePublishLocation

/** 启动资源验证成功后切换默认目录；已创建的显式解析器仍保持自己的版本。 */
export const configurePublicationDataDirectory = (dataDirectory: string): void => {
  defaultResolver = createResolver(dataDirectory)
}
export const resolvePublishLocation = (input: unknown): PublishLocation => {
  try {
    return defaultResolver(input)
  } catch {
    // 字典不可读时只保留本次作品的原始字段，不影响其他地区的查询。
    return withoutData(input)
  }
}
export const matchPublishLocation = (input: unknown): PublishLocation => resolvePublishLocation(input)

export type { DouyinWorkPublication } from './view'
export { formatDouyinPublishLocation } from './view'
const resolveWorkPublication = createWorkPublicationResolver(resolvePublishLocation)
export const resolveDouyinWorkPublication = (input: unknown): DouyinWorkPublication => resolveWorkPublication(input)
