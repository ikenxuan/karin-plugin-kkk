import { getDisabledTooltip } from '../../../../config/disabledRules'
import type { ConfigPageProps } from './pageTypes'

const LaboratoryConfigPage = ({ config, renderers }: ConfigPageProps) => {
  const { renderPageHeader, renderSubSection, renderSwitch, renderTextField } = renderers
  const commandParsePath = ['laboratory', 'douyinApp', 'commandParse']
  const dailyWorkPath = ['laboratory', 'douyinApp', 'dailyWork']
  const appCommentsPath = ['laboratory', 'douyinApp', 'appComments']
  const imageStickerOverlayPath = ['laboratory', 'douyinApp', 'imageStickerOverlay']

  return (
    <>
      {renderPageHeader('实验室', '按需开启实验功能。')}
      {renderSubSection(
        '抖音扩展功能',
        <>
          {renderTextField(
            ['laboratory', 'douyinApp', 'signUrl'],
            'URL签名地址',
            '可选。Web 接口无法获取内容时，使用此签名服务回退到 App 接口。',
            {
              placeholder: 'http://127.0.0.1:8787'
            }
          )}
          {renderSwitch(
            commandParsePath,
            '口令解析',
            '识别并解析 App 分享口令。会检查所有消息，可能延迟其他插件处理。',
            Boolean(getDisabledTooltip(config, commandParsePath))
          )}
          {renderSwitch(
            dailyWorkPath,
            '日常作品解析',
            '优先使用移动 Web 获取详情，保留完整视频画质；无法获取时尝试 App 接口。',
            Boolean(getDisabledTooltip(config, dailyWorkPath))
          )}
          {renderSwitch(
            appCommentsPath,
            'APP评论区',
            '优先使用移动 Web 评论，支持单条多图与 Live Photo；无法获取时尝试 App 接口。',
            Boolean(getDisabledTooltip(config, appCommentsPath))
          )}
          {renderSwitch(
            imageStickerOverlayPath,
            '渲染图片贴字',
            '按接口返回的位置与样式把贴字合成到原图，支持 Web 和 App 数据。',
            Boolean(getDisabledTooltip(config, imageStickerOverlayPath))
          )}
        </>
      )}
    </>
  )
}

export default LaboratoryConfigPage
