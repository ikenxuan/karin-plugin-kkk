import { describe, expect, it } from 'vitest'

import type { BangumiBilibiliData } from '../../core/ktr/template/bilibili/bangumi/components/types'
import type { BilibiliArticleDynamicData } from '../../core/ktr/template/bilibili/dynamic/DYNAMIC_TYPE_ARTICLE/components/types'
import type { BilibiliVideoDynamicData } from '../../core/ktr/template/bilibili/dynamic/DYNAMIC_TYPE_AV/components/types'
import type { BilibiliDynamicData } from '../../core/ktr/template/bilibili/dynamic/DYNAMIC_TYPE_DRAW/components/types'
import type { BilibiliForwardDynamicData } from '../../core/ktr/template/bilibili/dynamic/DYNAMIC_TYPE_FORWARD/components/types'
import type { BilibiliLiveDynamicData } from '../../core/ktr/template/bilibili/dynamic/DYNAMIC_TYPE_LIVE_RCMD/components/types'
import type { BilibiliWordDynamicData } from '../../core/ktr/template/bilibili/dynamic/DYNAMIC_TYPE_WORD/components/types'
import type { BilibiliUserListData } from '../../core/ktr/template/bilibili/userlist/components/types'
import type { BilibiliVideoInfoData } from '../../core/ktr/template/bilibili/videoInfo/components/types'
import { normalizeBilibiliHomeMock } from '../scripts/home-template-mocks-bilibili'

const textDocument = () => ({
  version: 1 as const,
  platform: 'bilibili',
  nodes: [{ type: 'text' as const, text: '把喜欢的日常认真记录下来。' }]
})

const dynamicBase = () => ({
  avatar_url: 'https://skeleton.invalid/128/128/avatar.png',
  usernameMeta: { name: '山茶同学', vipStatus: 0, nicknameColor: null },
  create_time: '2026-12-11 10:30',
  dianzan: -3.8,
  pinglun: 12.9,
  share: 4.4,
  render_time: '2026-12-11 10:31',
  user_shortid: '10086',
  total_favorited: 2.4,
  following_count: -1.2,
  fans: 89.7,
  dynamicTYPE: '动态解析',
  dynamic_id: '987654321',
  share_url: 'https://example.invalid/dynamic'
})

const imageUrl = (name: string) => `https://skeleton.invalid/1080/1600/${name}.jpg`

const videoInfoFixture = () =>
  ({
    share_url: 'https://example.invalid/video',
    title: '把日常，收进一页',
    desc: textDocument(),
    stat: {
      aid: 123456,
      view: -1.2,
      danmaku: 13.8,
      reply: 22.1,
      favorite: 31.4,
      coin: 40.7,
      share: 5.9,
      now_rank: 2,
      his_rank: 1,
      like: 55.6,
      dislike: -4.2,
      evaluation: '',
      vt: 0
    },
    bvid: 'invalid-bvid',
    ctime: 1_765_000_000,
    pic: imageUrl('video-cover'),
    owner: { mid: 123456, name: '山茶同学', face: 'https://skeleton.invalid/128/128/face.png' },
    hotDanmaku: [
      { content: '这段值得收藏', count: 7.9 },
      { content: '这段值得收藏', count: 3.8 },
      { content: '光线太舒服了', count: -2.5 }
    ]
  }) as unknown as BilibiliVideoInfoData

const showcaseDynamicFixtures = () => {
  const draw = {
    ...dynamicBase(),
    title: '窗边新绿',
    text: textDocument(),
    image_url: [1, 2, 3].map((index) => ({ image_src: imageUrl(`draw-${index}`) })),
    imageLayout: 'auto'
  } as unknown as BilibiliDynamicData

  const av = {
    ...dynamicBase(),
    text: textDocument(),
    desc: textDocument(),
    dynamic_text: textDocument(),
    image_url: imageUrl('av-cover'),
    coin: -3.2,
    view: 100.9,
    duration_text: '08:01',
    page_length: 98000
  } as unknown as BilibiliVideoDynamicData

  const article = {
    avatar_url: 'https://skeleton.invalid/128/128/avatar.png',
    usernameMeta: { name: '山茶同学', vipStatus: 0, nicknameColor: null },
    create_time: '2026-12-11 10:30',
    title: '一束自然光',
    summary: '记录日常里新鲜的小变化。',
    banner_url: imageUrl('article-banner'),
    categories: [],
    words: 320,
    stats: { view: -1.2, like: 12.8, favorite: 20.5, reply: -4.1, share: 8.6, coin: 0.9, dynamic: 6.3 },
    body: textDocument(),
    render_time: '2026-12-11 10:31',
    dynamicTYPE: '专栏动态解析',
    share_url: 'https://example.invalid/article',
    user_shortid: '10086',
    total_favorited: 55.6,
    following_count: 21.2,
    fans: 89.7
  } as unknown as BilibiliArticleDynamicData

  const forward = {
    ...dynamicBase(),
    text: textDocument(),
    original_content: {
      DYNAMIC_TYPE_DRAW: {
        avatar_url: 'https://skeleton.invalid/128/128/original-avatar.png',
        usernameMeta: { name: '纸飞机工作室', vipStatus: 0, nicknameColor: null },
        create_time: '2026-12-10 10:30',
        text: textDocument(),
        image_url: [1, 2, 3].map((index) => ({ image_src: imageUrl(`forward-draw-${index}`) }))
      }
    },
    imgList: [1, 2, 3].map((index) => imageUrl(`forward-${index}`))
  } as unknown as BilibiliForwardDynamicData

  const live = {
    image_url: imageUrl('live-cover'),
    text: textDocument(),
    liveinf: 'unreadable generated words',
    usernameMeta: { name: '山茶同学', vipStatus: 0, nicknameColor: null },
    avatar_url: 'https://skeleton.invalid/128/128/live-avatar.png',
    fans: '-8.5',
    create_time: '2026-12-11 10:30',
    now_time: '10:00',
    share_url: 'https://example.invalid/live',
    dynamicTYPE: '直播动态解析'
  } as unknown as BilibiliLiveDynamicData

  const word = {
    ...dynamicBase(),
    text: textDocument(),
    additional: {
      type: 'ADDITIONAL_TYPE_VOTE',
      vote: { title: '周末去哪儿', desc: 'some generated prose', status: 4 }
    }
  } as unknown as BilibiliWordDynamicData

  return { draw, av, article, forward, live, word }
}

const nonTextNodes = (value: unknown): Array<Record<string, unknown>> => {
  if (!value || typeof value !== 'object') return []
  if ('version' in value && value.version === 1 && 'nodes' in value && Array.isArray(value.nodes)) {
    return (value.nodes as Array<Record<string, unknown>>).filter(({ type }) => type !== 'text')
  }
  return Object.values(value).flatMap(nonTextNodes)
}

describe('B站首页 mock 语义归一化 sidecar', () => {
  it('keeps an individual dynamic like count below the creator lifetime likes', () => {
    const input = { ...showcaseDynamicFixtures().draw, dianzan: 92_574, total_favorited: 87_623 }
    const output: BilibiliDynamicData = normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_DRAW', input, 420)

    expect(output.total_favorited).toBe(129_604)
    expect(input.total_favorited).toBe(87_623)
  })

  it('normalizes video counters, legal BV IDs, landscape cover, and unique ranked hot danmaku without mutating input', () => {
    const input = videoInfoFixture()
    const before = structuredClone(input)
    const output: BilibiliVideoInfoData = normalizeBilibiliHomeMock('bilibili/videoInfo', input, 420)

    expect(output).not.toBe(input)
    expect(input).toEqual(before)
    expect(output.pic).toMatch(/^https:\/\/skeleton\.invalid\/1600\/1000\//)
    expect(output.bvid).toMatch(/^BV1[0-9A-Za-z]{9}$/)
    for (const count of [
      output.stat.view,
      output.stat.danmaku,
      output.stat.reply,
      output.stat.favorite,
      output.stat.coin,
      output.stat.share,
      output.stat.like,
      output.stat.dislike
    ]) {
      expect(Number.isInteger(count) && count >= 0).toBe(true)
    }
    expect(output.hotDanmaku).toEqual([
      { content: '这段值得收藏', count: 12 },
      { content: '光线太舒服了', count: 0 }
    ])
    expect(output.hotDanmaku?.map(({ count }) => count)).toEqual([12, 0])
    expect(output.stat.view).toBeGreaterThanOrEqual(
      Math.ceil(
        Math.max(output.stat.danmaku, output.stat.reply, output.stat.favorite, output.stat.coin, output.stat.share, output.stat.like) * 1.25
      )
    )
  })

  it('keeps all showcased Bilibili dynamic rich text documents structured and within the route Data shapes', () => {
    const fixtures = showcaseDynamicFixtures()
    const normalized: Record<string, unknown> = {
      draw: normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_DRAW', fixtures.draw, 420),
      av: normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_AV', fixtures.av, 420),
      article: normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_ARTICLE', fixtures.article, 420),
      forward: normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_FORWARD', fixtures.forward, 420),
      live: normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_LIVE_RCMD', fixtures.live, 420),
      word: normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_WORD', fixtures.word, 420)
    }

    for (const [route, data] of Object.entries(normalized)) {
      const nodes = nonTextNodes(data)
      expect(nodes.length, route).toBeGreaterThan(0)
      expect(nodes.length, route).toBeLessThanOrEqual(1)
      expect(
        nodes.every(({ type }) => type === 'topic' || type === 'at'),
        route
      ).toBe(true)
    }
  })

  it('uses a compact landscape grid for DRAW images instead of stacking portrait images vertically', () => {
    const input = showcaseDynamicFixtures().draw
    const before = structuredClone(input)
    const output: BilibiliDynamicData = normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_DRAW', input, 17)

    expect(input).toEqual(before)
    expect(output.imageLayout).toBe('grid')
    expect(output.image_url).toHaveLength(3)
    expect(output.image_url.every(({ image_src }) => /^https:\/\/skeleton\.invalid\/1600\/1000\//.test(image_src))).toBe(true)
  })

  it('keeps FORWARD selected images compact and horizontal, including the original DRAW collage', () => {
    const input = showcaseDynamicFixtures().forward
    input.text.nodes.push({ type: 'viewPicture', text: '查看图片' })
    const output: BilibiliForwardDynamicData = normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_FORWARD', input, 17)
    const originalImages = output.original_content.DYNAMIC_TYPE_DRAW?.image_url ?? []

    expect(output.imgList).toHaveLength(1)
    expect(output.imgList?.[0]).toMatch(/^https:\/\/skeleton\.invalid\/1600\/1000\//)
    expect(originalImages.length).toBeGreaterThan(1)
    expect(originalImages.every(({ image_src }) => /^https:\/\/skeleton\.invalid\/1600\/1000\//.test(image_src))).toBe(true)
  })

  it('does not show a detached FORWARD image when its text has no view-picture node', () => {
    const input = showcaseDynamicFixtures().forward

    const output: BilibiliForwardDynamicData = normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_FORWARD', input, 17)

    expect(output.imgList).toBeNull()
  })

  it('keeps FORWARD engagement counts in a plausible order and avoids repeating the original sentence', () => {
    const input = {
      ...showcaseDynamicFixtures().forward,
      dianzan: 451,
      pinglun: 605,
      share: 81_692,
      text: {
        ...textDocument(),
        nodes: [{ type: 'text', text: '阳光刚好落在桌边，生活的小变化也值得认真记录。' }]
      },
      original_content: {
        DYNAMIC_TYPE_DRAW: {
          avatar_url: 'https://skeleton.invalid/128/128/original-avatar.png',
          usernameMeta: { name: '纸飞机工作室', vipStatus: 0, nicknameColor: null },
          create_time: '2026-12-10 10:30',
          text: {
            ...textDocument(),
            nodes: [{ type: 'text', text: '阳光刚好落在桌边，生活的小变化也值得认真记录。' }]
          },
          image_url: [{ image_src: imageUrl('forward-draw-1') }]
        }
      }
    } as unknown as BilibiliForwardDynamicData
    const output = normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_FORWARD', input, 420)
    const forwardedText = output.text.nodes.map((node) => ('text' in node ? node.text : '')).join('').trim()
    const originalText = output.original_content.DYNAMIC_TYPE_DRAW?.text?.nodes
      .map((node) => ('text' in node ? node.text : ''))
      .join('')
      .trim()

    expect(Number(output.dianzan)).toBeGreaterThanOrEqual(Number(output.pinglun))
    expect(Number(output.share)).toBeLessThanOrEqual(Number(output.dianzan))
    expect(originalText).not.toBe(forwardedText)
    expect(originalText).toBeTruthy()
  })

  it('does not repeat the forwarded or original sentence in either decoration-card slogan', () => {
    const repeated = '阳光刚好落在桌边，生活的小变化也值得认真记录。'
    const originalRepeated = '把安静的周末留给窗台上的新叶，也留给慢下来的自己。'
    const input = {
      ...showcaseDynamicFixtures().forward,
      text: {
        ...textDocument(),
        nodes: [{ type: 'text', text: repeated }]
      },
      decoration_card: { card_url: imageUrl('decoration'), colors: ['#ff0000'], text: repeated },
      original_content: {
        DYNAMIC_TYPE_DRAW: {
          avatar_url: 'https://skeleton.invalid/128/128/original-avatar.png',
          usernameMeta: { name: '纸飞机工作室', vipStatus: 0, nicknameColor: null },
          create_time: '2026-12-10 10:30',
          decoration_card: { card_url: imageUrl('original-decoration'), colors: ['#ff0000'], text: originalRepeated },
          text: {
            ...textDocument(),
            nodes: [{ type: 'text', text: originalRepeated }]
          },
          image_url: [{ image_src: imageUrl('forward-draw-1') }]
        }
      }
    } as unknown as BilibiliForwardDynamicData

    const output = normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_FORWARD', input, 420)

    expect(output.decoration_card?.text).not.toBe(repeated)
    expect(output.decoration_card?.text).toMatch(/[\u3400-\u9fff]/)
    expect(output.original_content.DYNAMIC_TYPE_DRAW?.decoration_card?.text).not.toBe(originalRepeated)
    expect(output.original_content.DYNAMIC_TYPE_DRAW?.decoration_card?.text).toMatch(/[\u3400-\u9fff]/)
  })

  it('uses different slogans for outer and nested FORWARD decoration cards', () => {
    const repeated = '把这一刻，留给下一次灵感。'
    const input = {
      ...showcaseDynamicFixtures().forward,
      decoration_card: { card_url: imageUrl('outer-decoration'), colors: ['#ff0000'], text: repeated },
      original_content: {
        DYNAMIC_TYPE_DRAW: {
          avatar_url: imageUrl('original-avatar'),
          usernameMeta: { name: '纸飞机工作室', vipStatus: 0, nicknameColor: null },
          create_time: '2026-12-10 10:30',
          decoration_card: { card_url: imageUrl('inner-decoration'), colors: ['#00ff00'], text: repeated },
          text: textDocument(),
          image_url: [{ image_src: imageUrl('original-image') }]
        }
      }
    } as unknown as BilibiliForwardDynamicData

    const output = normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_FORWARD', input, 420)

    expect(output.decoration_card?.text).not.toBe(output.original_content.DYNAMIC_TYPE_DRAW?.decoration_card?.text)
  })

  it('keeps a forwarded AV play count at least as high as its danmaku count', () => {
    const input = {
      ...showcaseDynamicFixtures().forward,
      original_content: {
        DYNAMIC_TYPE_AV: {
          avatar_url: imageUrl('original-avatar'),
          usernameMeta: { name: '纸飞机工作室', vipStatus: 0, nicknameColor: null },
          create_time: '2026-12-10 10:30',
          cover: imageUrl('original-cover'),
          duration_text: '08:30',
          play: '1,165',
          danmaku: '35,289',
          title: textDocument(),
          text: textDocument()
        }
      }
    } as unknown as BilibiliForwardDynamicData

    const output = normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_FORWARD', input, 420)
    const av = output.original_content.DYNAMIC_TYPE_AV!
    const playCount = Number(av.play.replaceAll(',', ''))
    const danmakuCount = Number(av.danmaku.replaceAll(',', ''))

    expect(playCount).toBeGreaterThanOrEqual(danmakuCount)
  })

  it('normalizes AV page count and landscape cover while keeping engagement counters integral and nonnegative', () => {
    const input = showcaseDynamicFixtures().av
    input.view = 1165
    const output: BilibiliVideoDynamicData = normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_AV', input, 81)

    expect(output.image_url).toMatch(/^https:\/\/skeleton\.invalid\/1600\/1000\//)
    expect(output.page_length).toBeGreaterThanOrEqual(1)
    expect(output.page_length).toBeLessThanOrEqual(3)
    for (const count of [
      output.dianzan,
      output.pinglun,
      output.share,
      output.total_favorited,
      output.following_count,
      output.fans,
      output.coin,
      output.view
    ]) {
      expect(Number.isInteger(Number(count)) && Number(count) >= 0).toBe(true)
    }
    expect(Number(output.view)).toBeGreaterThanOrEqual(
      Math.ceil(Math.max(Number(output.dianzan), Number(output.pinglun), Number(output.share), Number(output.coin)) * 1.25)
    )
  })

  it('removes the author and duplicate names or IDs from the Bilibili AV co-creator row', () => {
    const input = {
      ...showcaseDynamicFixtures().av,
      user_shortid: '42',
      usernameMeta: { name: '山茶同学', vipStatus: 0, nicknameColor: null },
      staff: [
        { mid: 42, title: 'UP主', name: '山茶同学', face: imageUrl('author'), follower: 1000 },
        { mid: 1, title: '摄影', name: '晴天收集者', face: imageUrl('creator-1'), follower: 2000 },
        { mid: 2, title: '剪辑', name: '晴天收集者', face: imageUrl('creator-2'), follower: 3000 },
        { mid: 2, title: '灵感搭档', name: '纸飞机工作室', face: imageUrl('creator-3'), follower: 4000 }
      ]
    } as unknown as BilibiliVideoDynamicData
    const output: BilibiliVideoDynamicData = normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_AV', input, 81)

    expect(output.staff).toHaveLength(3)
    expect(output.staff?.[0]?.name).toBe('晴天收集者')
    expect(output.staff?.[1]?.name).not.toBe('晴天收集者')
    expect(output.staff?.[2]?.name).toBe('纸飞机工作室')
    expect(new Set(output.staff?.map(({ name }) => name)).size).toBe(output.staff?.length)
    expect(new Set(output.staff?.map(({ mid }) => mid)).size).toBe(output.staff?.length)
    expect(output.staff?.some(({ mid, name }) => mid === 42 || name === '山茶同学')).toBe(false)
  })

  it('gives the AV dynamic text, video title, and description separate copy instead of repeating one sentence', () => {
    const input = showcaseDynamicFixtures().av
    const output: BilibiliVideoDynamicData = normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_AV', input, 81)
    const documents = [output.dynamic_text, output.text, output.desc].map((document) =>
      document?.nodes
        .map((node) => ('text' in node ? node.text : ''))
        .join('')
        .trim()
    )

    expect(documents.every(Boolean)).toBe(true)
    expect(new Set(documents).size).toBe(documents.length)
  })

  it('removes repeated sentence nodes from Bilibili rich-text documents', () => {
    const input = showcaseDynamicFixtures().live
    input.text = {
      ...textDocument(),
      nodes: [
        { type: 'text', text: '今晚开播，一起聊聊新作品。' },
        { type: 'text', text: '今晚开播，一起聊聊新作品。' }
      ]
    }
    const output: BilibiliLiveDynamicData = normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_LIVE_RCMD', input, 420)
    const textNodes = output.text.nodes.filter((node) => node.type === 'text')

    expect(textNodes.map((node) => ('text' in node ? node.text : ''))).toEqual(['今晚开播，一起聊聊新作品。'])
  })

  it('uses horizontal article and live covers, readable live room metadata, and a participant count for WORD votes', () => {
    const fixtures = showcaseDynamicFixtures()
    const article: BilibiliArticleDynamicData = normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_ARTICLE', fixtures.article, 420)
    const live: BilibiliLiveDynamicData = normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_LIVE_RCMD', fixtures.live, 420)
    const word: BilibiliWordDynamicData = normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_WORD', fixtures.word, 420)

    expect(article.banner_url).toMatch(/^https:\/\/skeleton\.invalid\/1600\/1000\//)
    expect(live.image_url).toMatch(/^https:\/\/skeleton\.invalid\/1600\/1000\//)
    expect(live.liveinf).toMatch(/^\S.+\s\|\s房间号\s\d+$/)
    expect(Number.isInteger(Number(live.fans)) && Number(live.fans) >= 0).toBe(true)
    expect(word.additional?.vote?.desc).toMatch(/^\d[\d,]* 人参与$/)
    for (const count of Object.values(article.stats)) expect(Number.isInteger(count) && count >= 0).toBe(true)
    expect(article.stats.view).toBeGreaterThanOrEqual(
      Math.ceil(Math.max(article.stats.like, article.stats.favorite, article.stats.reply, article.stats.share, article.stats.coin) * 1.25)
    )
  })

  it('确保番剧播放量明显高于点赞、收藏和投币数', () => {
    const input = {
      Stat: {
        coins: 22_000,
        danmakus: 14_000,
        favorite: 67_000,
        favorites: 12_000,
        follow_text: '12万追番',
        likes: 128_000,
        reply: 8_000,
        share: 3_000,
        views: 51_000,
        vt: 0
      },
      Episodes: []
    } as unknown as BangumiBilibiliData

    const output = normalizeBilibiliHomeMock('bilibili/bangumi', input, 420)

    expect(output.Stat.views).toBe(160_000)
    expect(input.Stat.views).toBe(51_000)
  })

  it('避免专栏摘要在正文里原样重复出现', () => {
    const input = showcaseDynamicFixtures().article
    const summary = '把安静的周末留给窗台上的新叶，也留给慢下来的自己。'
    input.summary = summary
    input.body = {
      ...textDocument(),
      nodes: [
        { type: 'text', text: summary },
        { type: 'text', text: '阳光落在新叶上，记录这个周末。' }
      ]
    }

    const output = normalizeBilibiliHomeMock('bilibili/dynamic/DYNAMIC_TYPE_ARTICLE', input, 420)
    const bodyText = output.body.nodes.map((node) => ('text' in node ? node.text : '')).join('')

    expect(bodyText).not.toContain(summary)
    expect(bodyText).toContain('阳光落在新叶上，记录这个周末。')
  })

  it('gives every Bangumi episode a distinct title and publication date', () => {
    const input = {
      mainCover: imageUrl('bangumi-cover'),
      Actors: '主角：配音演员',
      Evaluate: '温柔细腻的故事。',
      Link: 'https://example.invalid/bangumi',
      newEP: { desc: '更新至第 3 话', id: 3, is_new: 1, title: '新的开始' },
      Title: '春日故事',
      Styles: ['治愈'],
      seasonID: 123,
      subtitle: '全 3 话',
      Copyright: 'dujia',
      Stat: {
        coins: 1,
        danmakus: 2,
        favorite: 3,
        favorites: 4,
        follow_text: '12.8万追番',
        likes: 5,
        reply: 6,
        share: 7,
        views: 8,
        vt: 0
      },
      Episodes: [1, 2, 3].map((episode) => ({
        episode,
        cover: imageUrl(`episode-${episode}`),
        bvid: 'BV1xx411c7mQ',
        link: `https://example.invalid/ep/${episode}`,
        long_title: '新的开始',
        pub_time: 1_765_000_000,
        badge: '正片',
        badge_info: { bg_color: '#FB7299', bg_color_night: '#C94F76', text: '正片' }
      }))
    } as unknown as BangumiBilibiliData
    const output: BangumiBilibiliData = normalizeBilibiliHomeMock('bilibili/bangumi', input, 420)
    const publishedDates = output.Episodes.map(({ pub_time }) => new Date(pub_time * 1000).toISOString().slice(0, 10))

    expect(new Set(output.Episodes.map(({ long_title }) => long_title)).size).toBe(output.Episodes.length)
    expect(new Set(publishedDates).size).toBe(output.Episodes.length)
  })

  it('keeps the Bilibili user list filled in complete two-column rows', () => {
    const input = {
      groupInfo: { groupId: '123456', groupName: '创作者订阅', groupAvatar: 'https://skeleton.invalid/128/128/group.png' },
      renderOpt: [1, 2, 3, 4].map((id) => ({
        avatar_img: `https://skeleton.invalid/128/128/user-${id}.png`,
        username: `创作者 ${id}`,
        host_mid: String(id),
        fans: '1200',
        total_favorited: '2400',
        following_count: '180',
        switch: true,
        pushTypes: ['video', 'draw']
      }))
    } as unknown as BilibiliUserListData
    const output: BilibiliUserListData = normalizeBilibiliHomeMock('bilibili/userlist', input, 420)

    expect(output.renderOpt).toHaveLength(4)
    expect(new Set(output.renderOpt.map(({ username }) => username)).size).toBe(4)
    expect(new Set(output.renderOpt.map(({ host_mid }) => host_mid)).size).toBe(4)
    for (const user of output.renderOpt) {
      expect(user.fans).toMatch(/^\d+$/)
      expect(user.total_favorited).toMatch(/^\d+$/)
      expect(user.following_count).toMatch(/^\d+$/)
    }
  })

  it('does not show the same creator name twice in the Bilibili subscription list', () => {
    const input = {
      groupInfo: { groupId: '123456', groupName: '创作者订阅', groupAvatar: 'https://skeleton.invalid/128/128/group.png' },
      renderOpt: [1, 2, 3, 4].map((id) => ({
        avatar_img: `https://skeleton.invalid/128/128/user-${id}.png`,
        username: '山茶同学',
        host_mid: String(id),
        fans: '1200',
        total_favorited: '2400',
        following_count: '180',
        switch: true,
        pushTypes: ['video', 'draw']
      }))
    } as unknown as BilibiliUserListData
    const output: BilibiliUserListData = normalizeBilibiliHomeMock('bilibili/userlist', input, 420)

    expect(new Set(output.renderOpt.map(({ username }) => username)).size).toBe(output.renderOpt.length)
  })
})
