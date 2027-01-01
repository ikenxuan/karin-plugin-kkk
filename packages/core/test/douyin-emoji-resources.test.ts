import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync, symlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  completeDouyinCommentEmojis,
  configureDouyinEmojiDataDirectory,
  readDouyinEmojiResourceMetadata,
  syncDouyinCommentEmojiResources
} from '../src/platform/douyin/emoji-resources/store'
import { makeEmojiZip } from './fixtures/douyin-emoji-zip'
const folders: string[] = []
const directory = () => {
  const path = mkdtempSync(join(tmpdir(), 'kkk-emoji-disk-'))
  folders.push(path)
  return path
}
const png = Uint8Array.from(
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+bqf8AAAAASUVORK5CYII=', 'base64')
)
const pack = (
  root: string,
  rows = [
    { display_name: '[绝望的凝视]', uri: 'gaze.png', time_limited: 0 },
    { display_name: '[登场]', uri: 'entrance.png', time_limited: 1 },
    { display_name: '[同图别名]', uri: 'entrance.png', time_limited: 0 }
  ]
) => {
  const bytes = makeEmojiZip({
    'emoji_android/info.json': Buffer.from(JSON.stringify({ stickers: rows })),
    'emoji_android/static/gaze.png': png,
    'emoji_android/static/entrance.png': png
  })
  const archivePath = join(root, 'fixture.zip')
  writeFileSync(archivePath, bytes)
  const md5 = createHash('md5').update(bytes).digest('hex')
  const requestMeta = vi.fn(async () => ({
    success: true,
    data: { android_emoji_resource: { md5, resource_url: 'https://sf26-sign.douyinstatic.com/fixture.zip' } }
  }))
  return { archivePath, requestMeta, md5 }
}
afterEach(() => {
  for (const path of folders.splice(0)) rmSync(path, { recursive: true, force: true })
  configureDouyinEmojiDataDirectory('/tmp/kkk-emoji-none')
})
describe('移动评论emoji资源只安装到磁盘', () => {
  it('官方png文件名实际WebP以文件头识别，不误标PNG或拒绝整个包', async () => {
    const root = directory(),
      dataDirectory = join(root, 'data'),
      archivePath = join(root, 'mixed.zip')
    const webp = Buffer.from('52494646140000005745425056503820080000003001009d012a0100', 'hex')
    const archive = makeEmojiZip({
      'emoji_android/info.json': Buffer.from(
        JSON.stringify({ stickers: [{ display_name: '[绝望的凝视]', uri: 'gaze.png', time_limited: 0 }] })
      ),
      'emoji_android/static/gaze.png': webp
    })
    writeFileSync(archivePath, archive)
    const md5 = createHash('md5').update(archive).digest('hex')
    await syncDouyinCommentEmojiResources({
      dataDirectory,
      archivePath,
      requestMeta: async () => ({ data: { android_emoji_resource: { md5, resource_url: 'https://sf26-sign.douyinstatic.com/mixed.zip' } } })
    })
    expect(completeDouyinCommentEmojis([], ['[绝望的凝视]'], { dataDirectory })[0].url).toMatch(/^data:image\/webp;base64,/)
  })
  it('流式安装，索引仅路径/元数据，PNG不放base64缓存；重启可直接读取', async () => {
    const root = directory(),
      input = pack(root),
      dataDirectory = join(root, 'data')
    const result = await syncDouyinCommentEmojiResources({ dataDirectory, ...input })
    expect(result).toMatchObject({ status: 'updated', count: 3, md5: input.md5 })
    expect(existsSync(join(result.activeDirectory, 'resource.zip'))).toBe(false)
    const index = readFileSync(join(result.activeDirectory, 'index.json'), 'utf8')
    expect(index).not.toContain('base64')
    expect(JSON.parse(index).files).toHaveLength(2)
    configureDouyinEmojiDataDirectory(dataDirectory)
    const list = completeDouyinCommentEmojis([], ['原文[绝望的凝视]'])
    expect(list).toHaveLength(1)
    expect(list[0].name).toBe('[绝望的凝视]')
    expect(list[0].url).toMatch(/^data:image\/png;base64,/)
    expect(input.requestMeta).toHaveBeenCalledOnce()
    const second = await syncDouyinCommentEmojiResources({
      dataDirectory,
      archivePath: '/missing/archive.zip',
      requestMeta: input.requestMeta
    })
    expect(second.status).toBe('current')
    expect(second.activeDirectory).toBe(result.activeDirectory)
  })
  it('只补当前出现缺项，API有效URL优先，0limited与同URI别名都保留', async () => {
    const root = directory(),
      input = pack(root),
      dataDirectory = join(root, 'data')
    await syncDouyinCommentEmojiResources({ dataDirectory, ...input })
    const base = [
        { name: '[登场]', url: 'https://example.test/official.png' },
        { name: '[原有]', url: 'https://example.test/other.png' }
      ],
      before = structuredClone(base)
    const items = completeDouyinCommentEmojis(base, ['[登场][同图别名][绝望的凝视][未知]'], { dataDirectory })
    expect(items.map((x) => x.name)).toEqual(['[登场]', '[原有]', '[绝望的凝视]', '[同图别名]'])
    expect(items[0].url).toBe(base[0].url)
    expect(items[2].url).toMatch(/^data:image\/png/)
    expect(base).toEqual(before)
    expect(completeDouyinCommentEmojis([], ['普通文本'], { dataDirectory })).toEqual([])
    expect(completeDouyinCommentEmojis([], ['[不存在]'], { dataDirectory })).toEqual([])
  })
  it('同名API空图以磁盘补齐，不在列表重复名称', async () => {
    const root = directory(),
      input = pack(root),
      dataDirectory = join(root, 'data')
    await syncDouyinCommentEmojiResources({ dataDirectory, ...input })
    const items = completeDouyinCommentEmojis([{ name: '[登场]', url: '' }], ['[登场]'], { dataDirectory })
    expect(items).toHaveLength(1)
    expect(items[0].url).toMatch(/^data:image\/png/)
  })
  it('单图损坏保留原文本，其它表情仍可补全，不触发网络', async () => {
    const root = directory(),
      input = pack(root),
      dataDirectory = join(root, 'data')
    const result = await syncDouyinCommentEmojiResources({ dataDirectory, ...input })
    writeFileSync(join(result.activeDirectory, 'emoji_android/static/gaze.png'), 'broken')
    expect(completeDouyinCommentEmojis([], ['[绝望的凝视][登场]'], { dataDirectory }).map((i) => i.name)).toEqual(['[登场]'])
  })
  it('元信息失败保留上次完整版本，首次失败不写active', async () => {
    const root = directory(),
      input = pack(root),
      dataDirectory = join(root, 'data')
    const first = await syncDouyinCommentEmojiResources({ dataDirectory, ...input })
    const failed = () => Promise.reject(new Error('offline unavailable'))
    const result = await syncDouyinCommentEmojiResources({ dataDirectory, requestMeta: failed })
    expect(result).toMatchObject({ status: 'fallback', activeDirectory: first.activeDirectory, count: 3 })
    const empty = join(root, 'empty')
    await expect(syncDouyinCommentEmojiResources({ dataDirectory: empty, requestMeta: failed })).rejects.toThrow('offline unavailable')
    expect(existsSync(join(empty, 'active.json'))).toBe(false)
  })
  it('坏MD5不覆盖active，清理stage，不解包可信旧版本以外数据', async () => {
    const root = directory(),
      input = pack(root),
      dataDirectory = join(root, 'data')
    const first = await syncDouyinCommentEmojiResources({ dataDirectory, ...input })
    const before = readFileSync(join(dataDirectory, 'active.json'), 'utf8')
    const requestMeta = async () => ({
      data: { android_emoji_resource: { md5: 'a'.repeat(32), resource_url: 'https://sf26-sign.douyinstatic.com/fixture.zip' } }
    })
    const result = await syncDouyinCommentEmojiResources({ dataDirectory, archivePath: input.archivePath, requestMeta })
    expect(result.status).toBe('fallback')
    expect(readFileSync(join(dataDirectory, 'active.json'), 'utf8')).toBe(before)
    expect(readdirSync(join(dataDirectory, 'versions')).filter((x) => x.startsWith('.stage-'))).toEqual([])
    expect(result.activeDirectory).toBe(first.activeDirectory)
  })
  it('同目录并发单飞只取一次meta并安装一次', async () => {
    const root = directory(),
      input = pack(root),
      dataDirectory = join(root, 'data')
    const results = await Promise.all([
      syncDouyinCommentEmojiResources({ dataDirectory, ...input }),
      syncDouyinCommentEmojiResources({ dataDirectory, ...input })
    ])
    expect(input.requestMeta).toHaveBeenCalledOnce()
    expect(results[0]).toEqual(results[1])
  })
  it('序列化索引超过读取上限时拒绝新active，保留上次完整数据', async () => {
    const root = directory(),
      input = pack(root),
      dataDirectory = join(root, 'data')
    const original = await syncDouyinCommentEmojiResources({ dataDirectory, ...input })
    const pointer = readFileSync(join(dataDirectory, 'active.json'), 'utf8')
    const largeFiles: Record<string, Uint8Array> = {},
      stickers = []
    for (let index = 0; index < 1400; index++) {
      const uri = '表'.repeat(75) + index + '.png'
      stickers.push({ display_name: '[' + '表'.repeat(88) + index + ']', uri })
      largeFiles['emoji_android/static/' + uri] = png
    }
    largeFiles['emoji_android/info.json'] = Buffer.from(JSON.stringify({ stickers }))
    expect(largeFiles['emoji_android/info.json'].length).toBeLessThan(1024 * 1024)
    const bytes = makeEmojiZip(largeFiles),
      archivePath = join(root, 'oversized-index.zip')
    writeFileSync(archivePath, bytes)
    const md5 = createHash('md5').update(bytes).digest('hex')
    const result = await syncDouyinCommentEmojiResources({
      dataDirectory,
      archivePath,
      requestMeta: async () => ({ data: { android_emoji_resource: { md5, resource_url: 'https://sf26-sign.douyinstatic.com/b.zip' } } })
    })
    expect(result.status).toBe('fallback')
    expect(result.activeDirectory).toBe(original.activeDirectory)
    expect(readFileSync(join(dataDirectory, 'active.json'), 'utf8')).toBe(pointer)
    expect(readdirSync(join(dataDirectory, 'versions')).filter((name) => name.startsWith('.stage-'))).toEqual([])
    expect(completeDouyinCommentEmojis([], ['[绝望的凝视]'], { dataDirectory })).toHaveLength(1)
  })
  it('active路径穿越或PNG软链接不读外部文件', async () => {
    const root = directory(),
      input = pack(root),
      dataDirectory = join(root, 'data')
    const result = await syncDouyinCommentEmojiResources({ dataDirectory, ...input })
    const path = join(result.activeDirectory, 'emoji_android/static/gaze.png')
    rmSync(path)
    symlinkSync(join(root, 'fixture.zip'), path)
    expect(completeDouyinCommentEmojis([], ['[绝望的凝视]'], { dataDirectory })).toEqual([])
    writeFileSync(join(dataDirectory, 'active.json'), JSON.stringify({ directory: '../../outside' }))
    expect(completeDouyinCommentEmojis([], ['[登场]'], { dataDirectory })).toEqual([])
  })
  it('嵌套失败元数据不按合法包地址安装', () => {
    const data = { android_emoji_resource: { md5: 'a'.repeat(32), resource_url: 'https://sf26-sign.douyinstatic.com/a.zip' } }
    expect(() => readDouyinEmojiResourceMetadata({ data: { success: false, data } })).toThrow('Emoji metadata failed')
  })
  it.each([
    'http://sf26-sign.douyinstatic.com/a.zip',
    'https://evil.example/a.zip',
    'https://sf26-sign.douyinstatic.com.evil.example/a.zip',
    'https://user@sf26-sign.douyinstatic.com/a.zip',
    'https://127.0.0.1/a.zip'
  ])('拒绝不可信资源URL %s', (url) => {
    expect(() =>
      readDouyinEmojiResourceMetadata({ data: { android_emoji_resource: { md5: 'a'.repeat(32), resource_url: url } } })
    ).toThrow()
  })
})
