import { createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'
const runtime = vi.hoisted(() => ({ replies: vi.fn(), web: vi.fn() }))
vi.mock('@/module/utils/amagi/client', () => ({
  douyinWebApi: { commentReplies: runtime.replies, userProfile: runtime.web },
  douyinAppApi: {}
}))
vi.mock('@/module/utils/config/Config', () => ({ Config: { douyin: { subCommentLimit: 3 }, app: { fakeForward: false } } }))
vi.mock('@/module/utils/common/Common', () => ({
  Common: { tempDri: { images: '/tmp/', video: '/tmp/' }, removeFile: async () => undefined }
}))
vi.mock('@/module/utils/common/Base', () => ({
  downloadFile: async () => {
    throw new Error('OFFLINE_DOWNLOAD_FORBIDDEN')
  }
}))
vi.mock('@/module/utils/media/MotionPhoto', () => ({
  buildGoogleMotionPhoto: async () => {
    throw new Error('OFFLINE_VIDEO_FORBIDDEN')
  }
}))
vi.mock('@/module/utils/media/ImageHelper', () => ({ processImageUrl: async (url: string) => url }))
vi.mock('@/module/utils/Network', () => ({
  Networks: class {
    getHeaders = async () => ({ 'content-type': 'image/jpeg' })
  }
}))
import { douyinComments } from '../src/platform/douyin/content/comments'
import { configureDouyinEmojiDataDirectory, syncDouyinCommentEmojiResources } from '../src/platform/douyin/emoji-resources/store'
import { makeEmojiZip, EMOJI_TEST_PNG } from './fixtures/douyin-emoji-zip'
const dirs: string[] = []
const install = async () => {
  const root = mkdtempSync(join(tmpdir(), 'kkk-comment-emoji-'))
  dirs.push(root)
  const archive = makeEmojiZip({
    'emoji_android/info.json': Buffer.from(
      JSON.stringify({
        stickers: [
          { display_name: '[绝望的凝视]', uri: 'gaze.png', time_limited: 0 },
          { display_name: '[登场]', uri: 'entry.png', time_limited: 1 }
        ]
      })
    ),
    'emoji_android/static/gaze.png': EMOJI_TEST_PNG,
    'emoji_android/static/entry.png': EMOJI_TEST_PNG
  })
  const archivePath = join(root, 'fixture.zip')
  writeFileSync(archivePath, archive)
  const md5 = createHash('md5').update(archive).digest('hex'),
    dataDirectory = join(root, 'data')
  await syncDouyinCommentEmojiResources({
    dataDirectory,
    archivePath,
    requestMeta: async () => ({ data: { android_emoji_resource: { md5, resource_url: 'https://sf26-sign.douyinstatic.com/offline.zip' } } })
  })
  configureDouyinEmojiDataDirectory(dataDirectory)
}
const row = (cid: string, text: string) => ({
  cid,
  aweme_id: '1000000000000000401',
  text,
  text_extra: [],
  user: { nickname: '示例评论者甲' },
  create_time: 1700000000,
  digg_count: 1,
  ip_label: '河北',
  image_list: null,
  label_type: -1
})
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  configureDouyinEmojiDataDirectory('/tmp/kkk-emoji-missing')
  vi.clearAllMocks()
})
describe('真实评论转换器移动表情磁盘补全', () => {
  it('主评论time0和回复time1各自补图，未知名称保持原文字，九图收集不变', async () => {
    await install()
    const urls = Array.from({ length: 9 }, (_, i) => `https://fixture.invalid/${i}.jpg`)
    const root = {
      ...row('2000000000000000401', '九图评论示例[绝望的凝视] [未知表情]'),
      image_list: urls.map((url) => ({ origin_url: { url_list: [url] } }))
    }
    runtime.replies.mockResolvedValue({
      success: true,
      data: {
        comments: [{ ...row('reply', '回复[登场]'), reply_to_reply_id: root.cid, reply_to_username: '示例评论者甲', label_text: '' }]
      },
      meta: {}
    })
    const raw = { comments: [root] },
      before = structuredClone(raw)
    const parsed = await douyinComments(raw as never, [])
    expect(parsed.CommentsData[0].text.nodes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'emoji', name: '[绝望的凝视]', src: expect.stringMatching(/^data:image\/png;base64,/) }),
        expect.objectContaining({ type: 'text', text: ' [未知表情]' })
      ])
    )
    expect(parsed.CommentsData[0].replyComment?.[0].text.nodes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'emoji', name: '[登场]', src: expect.stringMatching(/^data:image\/png;base64,/) })
      ])
    )
    expect(parsed.CommentsData[0].commentimages).toEqual(urls)
    expect(parsed.image_media).toHaveLength(9)
    expect(raw).toEqual(before)
    expect(runtime.web).not.toHaveBeenCalled()
  })
  it('已有网页表情图优先，不因磁盘补全替换或重复', async () => {
    await install()
    const official = 'https://fixture.invalid/official-gaze.png'
    const parsed = await douyinComments({ comments: [row('root', '[绝望的凝视]')] } as never, [{ name: '[绝望的凝视]', url: official }], {
      skipReplies: true
    })
    expect(parsed.CommentsData[0].text.nodes).toEqual([expect.objectContaining({ type: 'emoji', src: official, name: '[绝望的凝视]' })])
    expect(runtime.replies).not.toHaveBeenCalled()
  })
  it('资源尚未下载或缺失时保留原文，不阻断评论', async () => {
    configureDouyinEmojiDataDirectory('/tmp/no-such-emoji-resources')
    const parsed = await douyinComments({ comments: [row('root', '原文[绝望的凝视]')] } as never, [], { skipReplies: true })
    expect(parsed.CommentsData[0].text.nodes).toEqual([expect.objectContaining({ type: 'text', text: '原文[绝望的凝视]' })])
  })
})
