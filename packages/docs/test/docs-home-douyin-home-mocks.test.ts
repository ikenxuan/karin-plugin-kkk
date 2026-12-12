import { describe, expect, it } from 'vitest'

import type { DouyinArticleWorkData } from '../../core/ktr/template/douyin/article-work/components/types'
import type { DouyinCommentData } from '../../core/ktr/template/douyin/comment/components/types'
import type { DouyinImageWorkData } from '../../core/ktr/template/douyin/image-work/components/types'
import type { DouyinMixData } from '../../core/ktr/template/douyin/mix/components/types'
import type { DouyinMusicInfoData } from '../../core/ktr/template/douyin/musicinfo/components/types'
import type { DouyinUserVideoListData } from '../../core/ktr/template/douyin/user_profile/components/types'
import type { DouyinUserListData } from '../../core/ktr/template/douyin/userlist/components/types'
import type { DouyinVideoWorkData } from '../../core/ktr/template/douyin/video-work/components/types'
import { normalizeDouyinHomeMock } from '../scripts/home-template-mocks-douyin'

const textDocument = (...texts: string[]) => ({
  version: 1 as const,
  platform: 'douyin',
  nodes: texts.map((text) => ({ type: 'text' as const, text }))
})

const imageUrl = (name: string) => `https://skeleton.invalid/1080/1600/${name}.jpg`

const videoWorkFixture = () =>
  ({
    image_url: imageUrl('video'),
    title: textDocument('窗边新绿，刚好遇见春天。', '窗边新绿，刚好遇见春天。'),
    desc: textDocument('把日常认真记录下来。'),
    suggest_word: { hint_text: 'generated hint', word: '' },
    dianzan: '128',
    pinglun: '32',
    shouchang: '48',
    share: '12',
    create_time: 1_765_000_000,
    avater_url: 'https://skeleton.invalid/128/128/avatar.png',
    username: '山茶同学',
    抖音号: '123456789',
    获赞: '2.4万',
    关注: '180',
    粉丝: '8.9万',
    share_url: 'https://example.invalid/video',
    cooperation_info: {
      co_creator_nums: 4,
      co_creators: [
        { nickname: '山茶同学', role_title: '共同创作' },
        { nickname: '纸飞机工作室', role_title: '摄影' },
        { nickname: '纸飞机工作室', role_title: '摄影' },
        { nickname: '晚风造物局', role_title: '' }
      ]
    }
  }) as unknown as DouyinVideoWorkData

const commentFixture = () =>
  ({
    Type: '视频',
    CommentLength: 1,
    Region: '浙江',
    suggestWrod: ['周末去哪儿', '周末去哪儿', ' generated words '],
    Resolution: '1080P',
    share_url: 'https://example.invalid/comment',
    Author: '山茶同学',
    AuthorAvatar: 'https://skeleton.invalid/128/128/avatar.png',
    Statistics: { digg_count: -3.7, comment_count: 0, share_count: 5.8, collect_count: 9.2 },
    CreateTime: 1_765_000_000,
    maxDepth: 2,
    CommentsData: [
      {
        cid: 'root',
        userimageurl: 'https://skeleton.invalid/128/128/commenter.png',
        nickname: '晴天收集者',
        text: textDocument('这个布置思路太棒了。'),
        commentimages: [imageUrl('comment-1'), imageUrl('comment-2')],
        commentImageLivePhotos: [true],
        create_time: 1_765_000_001,
        ip_label: '杭州',
        digg_count: 18,
        search_text: [
          { search_text: '周末去哪儿', search_query_id: 'q1' },
          { search_text: '周末去哪儿', search_query_id: 'q1' }
        ],
        replyComment: [
          {
            nickname: '晚风造物局',
            userimageurl: 'https://skeleton.invalid/128/128/reply-1.png',
            text: textDocument('我也觉得很好看。'),
            digg_count: 4,
            create_time: 1_765_000_002,
            ip_label: '苏州',
            text_extra: [],
            label_text: '',
            image_list: [imageUrl('reply-1'), imageUrl('reply-2')],
            imageLivePhotos: [false],
            cid: 'reply-1',
            reply_to_reply_id: 'unrelated',
            reply_to_username: '不存在的用户'
          },
          {
            nickname: '星河漫游者',
            userimageurl: 'https://skeleton.invalid/128/128/reply-2.png',
            text: textDocument('收藏这份灵感。'),
            digg_count: 2,
            create_time: 1_765_000_003,
            ip_label: '上海',
            text_extra: [],
            label_text: '',
            image_list: null,
            cid: 'reply-2',
            reply_to_reply_id: 'root',
            reply_to_username: '晴天收集者'
          }
        ]
      }
    ]
  }) as unknown as DouyinCommentData

describe('抖音首页 mock 语义归一化 sidecar', () => {
  it.each(['douyin/video-work', 'douyin/image-work', 'douyin/article-work'])('保持 %s 的作者累计获赞不少于当前作品点赞', (route) => {
    const input = { ...videoWorkFixture(), dianzan: '74,290', 获赞: '5.5739万' }
    const output = normalizeDouyinHomeMock(route, input, 420)

    expect(output.获赞).toBe('104006')
    expect(input.获赞).toBe('5.5739万')
  })

  it('保留足够高的作者获赞，并识别中文计数单位', () => {
    const input = { ...videoWorkFixture(), dianzan: '1.2万', 获赞: '2.4万' }

    expect(normalizeDouyinHomeMock('douyin/video-work', input).获赞).toBe('2.4万')
    expect(normalizeDouyinHomeMock('douyin/video-work', { ...input, 获赞: '9000' }).获赞).toBe('16800')
  })

  it('为视频作品补全搜索词、唯一共创名单和作者职位，并去掉重复富文本文案且不修改输入', () => {
    const input = videoWorkFixture()
    const before = structuredClone(input)
    const output: DouyinVideoWorkData = normalizeDouyinHomeMock('douyin/video-work', input, 420)
    const creators = output.cooperation_info!.co_creators

    expect(output).not.toBe(input)
    expect(input).toEqual(before)
    expect(output.suggest_word?.hint_text).toMatch(/搜/)
    expect(output.suggest_word?.word).toMatch(/[\u3400-\u9fff]/)
    expect(new Set(creators.map(({ nickname }) => nickname)).size).toBe(creators.length)
    expect(creators.find(({ nickname }) => nickname === output.username)?.role_title).toBe('作者')
    expect(output.cooperation_info?.co_creator_nums).toBe(creators.length)
    expect(creators.every(({ role_title }) => /作者|共创|摄影|剪辑|灵感/.test(role_title))).toBe(true)
    expect(output.title?.nodes.map((node) => ('text' in node ? node.text : '')).filter(Boolean)).toEqual(['窗边新绿，刚好遇见春天。'])
  })

  it('does not repeat a video caption again in its description block', () => {
    const input = videoWorkFixture()
    input.title = textDocument('主文案保留', '视频里同一句话')
    input.desc = textDocument('视频里同一句话')

    const output = normalizeDouyinHomeMock('douyin/video-work', input, 420)

    expect(output.title?.nodes.map((node) => ('text' in node ? node.text : '')).filter(Boolean)).toEqual(['主文案保留', '视频里同一句话'])
    expect(output.desc.nodes).toEqual([])
  })

  it('让评论主帖与六层回复链、搜索词、统计和 Live Photo 标记相互一致', () => {
    const input = commentFixture()
    const output: DouyinCommentData = normalizeDouyinHomeMock('douyin/comment', input, 420)
    const root = output.CommentsData[0]!
    const replies = root.replyComment ?? []

    expect(output.maxDepth).toBe(6)
    expect(replies.length).toBeGreaterThanOrEqual(6)
    let parentId = root.cid
    let parentName = root.nickname
    for (const reply of replies.slice(0, 6)) {
      expect(reply.reply_to_reply_id).toBe(parentId)
      expect(reply.reply_to_username).toBe(parentName)
      parentId = reply.cid
      parentName = reply.nickname
    }
    expect(output.CommentLength).toBe(output.CommentsData.length)
    expect(output.Statistics.comment_count).toBeGreaterThanOrEqual(output.CommentLength)
    expect(Object.values(output.Statistics).every((count) => Number.isInteger(count) && count >= 0)).toBe(true)
    expect(new Set(output.suggestWrod).size).toBe(output.suggestWrod.length)
    expect(output.suggestWrod.every((word) => /[\u3400-\u9fff]/.test(word) && !/\s/.test(word))).toBe(true)
    expect(root.commentImageLivePhotos).toHaveLength(root.commentimages!.length)
    for (const reply of replies) {
      if (reply.image_list) expect(reply.imageLivePhotos).toHaveLength(reply.image_list.length)
    }
  })

  it('不会把随机回复正文显示成昵称旁边的徽标', () => {
    const input = commentFixture()
    const replies = input.CommentsData[0]!.replyComment!
    replies[0]!.label_text = '光线和颜色都很舒服，像把春天搬回家。'
    replies[1]!.label_text = '作者'

    const output = normalizeDouyinHomeMock('douyin/comment', input, 420)

    expect(output.CommentsData[0]!.replyComment!.map(({ label_text }) => label_text)).toEqual(['', '作者', '', '', '', ''])
  })

  it('不在同一条六层评论链里重复展示相同文案', () => {
    const input = commentFixture()
    const root = input.CommentsData[0]!
    root.text = textDocument('这个布置思路太棒了。')
    root.replyComment = Array.from({ length: 6 }, (_, index) => ({
      cid: `same-${index}`,
      nickname: `回复者 ${index}`,
      userimageurl: 'https://skeleton.invalid/128/128/reply.png',
      text: textDocument('这个布置思路太棒了。'),
      create_time: 1_765_000_002 + index,
      digg_count: 1,
      ip_label: '杭州',
      text_extra: [],
      label_text: '',
      image_list: null,
      reply_to_reply_id: 'previous',
      reply_to_username: '上一层'
    }))

    const output = normalizeDouyinHomeMock('douyin/comment', input, 420)
    const normalizedRoot = output.CommentsData[0]!
    const comments = [normalizedRoot, ...(normalizedRoot.replyComment ?? [])]
    const texts = comments.map((comment) =>
      comment.text.nodes
        .map((node) => ('text' in node ? node.text : ''))
        .join('')
        .trim()
    )

    expect(new Set(texts).size).toBe(texts.length)
    expect(texts).toHaveLength(7)
  })

  it('避免文章标题重复，并把每张文章图片都纳入 Markdown 正文', () => {
    const input = {
      title: '把日常，收进一页',
      markdown: '# 把日常，收进一页\n\n正文记录。\n\n![封面](https://skeleton.invalid/1080/1600/article-1.jpg)',
      images: [1, 2, 3].map((index) => ({
        ai_high_image_url: imageUrl(`article-${index}`),
        high_image_url: imageUrl(`article-${index}`),
        markdown_url: imageUrl(`article-${index}`),
        origin_image_url: imageUrl(`article-${index}`)
      })),
      read_time: 4,
      dianzan: '12',
      pinglun: '3',
      shouchang: '8',
      share: '2',
      create_time: '2026-12-11 10:30',
      avater_url: 'https://skeleton.invalid/128/128/avatar.png',
      username: '山茶同学',
      抖音号: '123456789',
      获赞: '2.4万',
      关注: '180',
      粉丝: '8.9万',
      share_url: 'https://example.invalid/article'
    } as unknown as DouyinArticleWorkData
    const output = normalizeDouyinHomeMock('douyin/article-work', input, 420)

    expect(output.markdown).not.toMatch(/^#\s+把日常，收进一页\s*$/m)
    for (const image of output.images) expect(output.markdown).toContain(image.markdown_url)
  })

  it('为图集设置有效搜索词、合法媒体类型和匹配的图片总数', () => {
    const input = {
      image_list: {
        images: [
          { url: imageUrl('gallery-1'), media_type: 'unknown' },
          { url: imageUrl('gallery-2'), media_type: 'live' },
          { url: imageUrl('gallery-3'), media_type: 'clip' }
        ],
        total_count: 99
      },
      desc: textDocument('正文'),
      suggest_word: { hint_text: '', word: 'generated phrase' },
      dianzan: '12',
      pinglun: '3',
      shouchang: '8',
      share: '2',
      create_time: 1_765_000_000,
      avater_url: 'https://skeleton.invalid/128/128/avatar.png',
      username: '山茶同学',
      抖音号: '123456789',
      获赞: '2.4万',
      关注: '180',
      粉丝: '8.9万',
      share_url: 'https://example.invalid/gallery'
    } as unknown as DouyinImageWorkData
    const output = normalizeDouyinHomeMock('douyin/image-work', input, 420)

    expect(output.suggest_word?.hint_text).toMatch(/搜/)
    expect(output.suggest_word?.word).toMatch(/[\u3400-\u9fff]/)
    expect(output.image_list.images[0]?.media_type).toBe('static')
    expect(output.image_list.images.every(({ media_type }) => ['static', 'live', 'clip'].includes(media_type))).toBe(true)
    expect(output.image_list.total_count).toBe(output.image_list.images.length)
  })

  it('修复用户主页序号、毫秒时长、Core 等待上限和签名可读性', () => {
    const input = {
      user: {
        head_image: null,
        nickname: '山茶同学',
        short_id: 'shanchatongxue',
        avatar: 'https://skeleton.invalid/128/128/avatar.png',
        signature: '学校 食物',
        follower_count: 1200,
        following_count: 180,
        total_favorited: 24000,
        verified: false,
        ip_location: '杭州'
      },
      videos: [0, 0, 0].map((duration, index) => ({
        aweme_id: `video-${index}`,
        index: 0,
        is_top: false,
        title: `作品 ${index + 1}`,
        cover: imageUrl(`profile-${index}`),
        duration,
        create_time: 1_765_000_000,
        statistics: { like_count: 12, comment_count: 3, share_count: 2, collect_count: 8 },
        is_video: true
      })),
      timeoutSeconds: 300
    } as unknown as DouyinUserVideoListData
    const output = normalizeDouyinHomeMock('douyin/user_profile', input, 420)

    expect(output.videos).toHaveLength(2)
    expect(output.videos.map(({ index }) => index)).toEqual([1, 2])
    expect(output.videos.every(({ duration }) => Number.isInteger(duration) && duration >= 1_000)).toBe(true)
    expect(output.videos.every(({ duration }) => Math.floor(duration / 1000) > 0)).toBe(true)
    expect(output.timeoutSeconds).toBeLessThanOrEqual(120)
    expect(output.user.signature).toBe('记录生活里的灵感，也分享每一个认真创作的瞬间。')
  })

  it('只保留完整的双列作品行，不在用户主页留下孤立卡片', () => {
    const input = {
      user: { nickname: '山茶同学', signature: '记录生活里的灵感', avatar: 'https://skeleton.invalid/128/128/avatar.png' },
      videos: [1, 2, 3, 4, 5].map((index) => ({ aweme_id: `video-${index}`, duration: 60_000, title: `作品 ${index}` }))
    } as unknown as DouyinUserVideoListData

    const output: DouyinUserVideoListData = normalizeDouyinHomeMock('douyin/user_profile', input, 420)

    expect(output.videos).toHaveLength(4)
    expect(output.videos.map(({ index }) => index)).toEqual([1, 2, 3, 4])
  })

  it('将合集选集有效期限制为 Core 的 120 秒 TTL', () => {
    const input = {
      kind: 'collection',
      mix_name: '周末灵感合集',
      image_url: imageUrl('mix'),
      desc: '',
      total_episode: 2,
      updated_to_episode: 2,
      author: {
        nickname: '山茶同学',
        avatar: 'https://skeleton.invalid/128/128/avatar.png',
        short_id: '123456789',
        follower_count: 1200,
        verified: false
      },
      statistics: { play_count: 100, digg_count: 20, collect_count: 8 },
      episodes: [1, 2].map((episode) => ({
        episode: 3 - episode,
        aweme_id: `episode-${episode}`,
        title: `作品 ${episode}`,
        duration: 65_000,
        cover: imageUrl(`mix-${episode}`)
      })),
      timeoutSeconds: 300
    } as unknown as DouyinMixData

    const output = normalizeDouyinHomeMock('douyin/mix', input, 420)

    expect(output.timeoutSeconds).toBe(120)
    expect(output.statistics.play_count).toBeGreaterThanOrEqual(
      Math.ceil(Math.max(input.statistics.digg_count, input.statistics.collect_count) * 1.25)
    )
  })

  it('确保合集播放量明显高于点赞和收藏量', () => {
    const input = {
      kind: 'collection',
      mix_name: '周末灵感合集',
      image_url: imageUrl('mix'),
      desc: '',
      total_episode: 2,
      updated_to_episode: 2,
      author: {
        nickname: '山茶同学',
        avatar: 'https://skeleton.invalid/128/128/avatar.png',
        short_id: '123456789',
        follower_count: 1200,
        verified: false
      },
      statistics: { play_count: 37_000, digg_count: 60_000, collect_count: 78_000 },
      episodes: [],
      timeoutSeconds: 120
    } as unknown as DouyinMixData

    const output = normalizeDouyinHomeMock('douyin/mix', input, 420)

    expect(output.statistics.play_count).toBe(97_500)
    expect(input.statistics.play_count).toBe(37_000)
  })

  it('只为用户列表展示 Core 支持的四种抖音推送类型', () => {
    const input = {
      groupInfo: {
        groupId: '123456',
        groupName: '创作者订阅',
        groupAvatar: 'https://skeleton.invalid/128/128/group.png'
      },
      renderOpt: [
        {
          avatar_img: 'https://skeleton.invalid/128/128/user.png',
          username: '山茶同学',
          short_id: '123456789',
          fans: '1200',
          total_favorited: '24000',
          following_count: '180',
          switch: true,
          pushTypes: ['video', 'draw', 'favorite', 'recommend', 'live', 'post', 'unknown']
        }
      ]
    } as unknown as DouyinUserListData
    const output = normalizeDouyinHomeMock('douyin/userlist', input, 420)

    expect(output.renderOpt[0]?.pushTypes).toEqual(['post', 'favorite', 'recommend', 'live'])
  })

  it('为抖音订阅列表中的每位用户使用不同昵称', () => {
    const input = {
      groupInfo: { groupId: '123456', groupName: '创作者订阅', groupAvatar: 'https://skeleton.invalid/128/128/group.png' },
      renderOpt: Array.from({ length: 4 }, (_, index) => ({
        avatar_img: `https://skeleton.invalid/128/128/user-${index}.png`,
        username: '山茶同学',
        short_id: String(123456780 + index),
        fans: '1200',
        total_favorited: '24000',
        following_count: '180',
        switch: true,
        pushTypes: ['post']
      }))
    } as unknown as DouyinUserListData
    const output = normalizeDouyinHomeMock('douyin/userlist', input, 420)

    expect(new Set(output.renderOpt.map(({ username }) => username)).size).toBe(output.renderOpt.length)
  })

  it('将音乐 mock 封面调整为方形尺寸', () => {
    const input = {
      image_url: imageUrl('music'),
      desc: '窗边的新歌',
      music_id: '123456',
      create_time: '2026-12-11 10:30',
      user_count: '2400',
      avater_url: 'https://skeleton.invalid/128/128/avatar.png',
      username: '山茶同学',
      user_shortid: '123456789',
      total_favorited: 24000,
      following_count: 180,
      fans: 89000,
      share_url: 'https://example.invalid/music'
    } as unknown as DouyinMusicInfoData

    expect(normalizeDouyinHomeMock('douyin/musicinfo', input, 420).image_url).toMatch(/^https:\/\/skeleton\.invalid\/(\d+)\/\1\//)
  })

  it('为音乐详情生成像歌名而不是通用宣传语的描述', () => {
    const input = {
      image_url: imageUrl('music'),
      desc: '整理好每一处细节，让喜欢的内容一眼就能看见。',
      music_id: '123456',
      create_time: '2026-12-11 10:30',
      user_count: '2400',
      avater_url: 'https://skeleton.invalid/128/128/avatar.png',
      username: '山茶同学',
      user_shortid: '123456789',
      total_favorited: 24000,
      following_count: 180,
      fans: 89000,
      share_url: 'https://example.invalid/music'
    } as unknown as DouyinMusicInfoData

    expect(normalizeDouyinHomeMock('douyin/musicinfo', input, 420).desc).toBe('窗边的新歌')
  })
})
