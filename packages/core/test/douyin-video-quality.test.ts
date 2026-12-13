import { describe, expect, it } from 'vitest'

import { formatDouyinQualityLabel, selectDouyinVideoSource } from '../src/platform/douyin/content/videoQuality'

const createVideoWork = (isByteVC1: number, urlKey: string) => {
  const byteVCVersion = isByteVC1 === 2 ? '2' : '1'

  return {
    bit_rate: [
      {
        bit_rate: 120212,
        format: 'mp4',
        FPS: 30,
        gear_name: '540_2_2',
        HDR_bit: '0',
        HDR_type: '',
        is_bytevc1: isByteVC1,
        is_h265: isByteVC1,
        play_addr: {
          data_size: 301539,
          file_cs: 'bytevc2-checksum',
          height: 1134,
          uri: 'bytevc2-source',
          url_key: urlKey,
          url_list: [`https://example.test/bytevc${byteVCVersion}.mp4`],
          width: 576
        },
        quality_type: 0,
        video_extra: `{"definition":"540p","v_gear_id":"aweme/bvc${byteVCVersion}_test_high"}`
      }
    ],
    play_addr_h264: {
      data_size: 704337,
      file_cs: 'h264-checksum',
      height: 1418,
      uri: 'h264-source',
      url_key: 'v2800_h264_720p_280794',
      url_list: ['https://example.test/h264.mp4'],
      width: 720
    }
  }
}

describe('抖音小众视频编码选源', () => {
  it('移动 Web 没有码率表时从 play_addr 选择可播放源', () => {
    const address = createVideoWork(0, '').play_addr_h264
    const selected = selectDouyinVideoSource({ play_addr: address }, 'adapt')

    expect(selected?.play_addr.url_list[0]).toBe('https://example.test/h264.mp4')
    expect(formatDouyinQualityLabel(selected)).toBe('高清720P')
  })

  it('跳过缺少播放地址的码率项并使用作品级备用地址', () => {
    const address = createVideoWork(0, '').play_addr_h264
    const selected = selectDouyinVideoSource({ bit_rate: [{ format: 'mp4' }], play_addr: address }, '1080p')

    expect(selected?.play_addr.url_list[0]).toBe('https://example.test/h264.mp4')
  })

  it('唯一档位为 ByteVC2 时改用作品详情提供的 H.264 视频源', () => {
    const video = createVideoWork(2, 'v2800_bytevc2_540p_120212')

    const selected = selectDouyinVideoSource(video as never, '4k')

    expect(selected?.play_addr.url_list[0]).toBe('https://example.test/h264.mp4')
    expect(selected?.play_addr.data_size).toBe(704337)
    expect(selected?.is_bytevc1).toBe(0)
    expect(formatDouyinQualityLabel(selected)).toBe('高清720P')
  })

  it('ByteVC2 没有 H.264 备用流时不回传不兼容的视频源', () => {
    const video = { ...createVideoWork(2, 'v2800_bytevc2_540p_120212'), play_addr_h264: undefined }

    expect(selectDouyinVideoSource(video as never, '4k')).toBeNull()
  })

  it('play_addr_h264 实际指向 ByteVC2 时不把它当作兼容备用流', () => {
    const video = createVideoWork(2, 'v2800_bytevc2_540p_120212')
    const mislabeledAddress = video.bit_rate[0].play_addr

    expect(selectDouyinVideoSource({ ...video, play_addr_h264: mislabeledAddress } as never, '4k')).toBeNull()
  })

  it('H.264 备用地址缺少 url_key 时按分辨率识别清晰度', () => {
    const video = createVideoWork(2, 'v2800_bytevc2_540p_120212')
    const h264Address = { ...video.play_addr_h264, url_key: undefined }

    const selected = selectDouyinVideoSource({ ...video, play_addr_h264: h264Address } as never, '4k')

    expect(selected?.play_addr.url_list[0]).toBe('https://example.test/h264.mp4')
    expect(formatDouyinQualityLabel(selected)).toBe('高清720P')
  })

  it('H.264 备用地址缺少 url_key 但复用 ByteVC2 地址时不回传该地址', () => {
    const video = createVideoWork(2, 'v2800_bytevc2_540p_120212')
    const mislabeledAddress = { ...video.bit_rate[0].play_addr, url_key: undefined }

    expect(selectDouyinVideoSource({ ...video, play_addr_h264: mislabeledAddress } as never, '4k')).toBeNull()
  })

  it('ByteVC1 视频仍交给现有兼容性转码流程', () => {
    const video = createVideoWork(1, 'v2800_bytevc1_540p_120212')

    const selected = selectDouyinVideoSource(video as never, '4k')

    expect(selected?.play_addr.url_list[0]).toBe('https://example.test/bytevc1.mp4')
    expect(selected?.is_bytevc1).toBe(1)
  })
})
