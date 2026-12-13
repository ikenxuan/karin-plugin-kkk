import { describe, expect, it } from 'vitest'

import * as gallery from '../lib/home-gallery-deformation'

describe('reference gallery scroll deformation', () => {
  it('keeps the signed stretch separate from speed when the scroll direction reverses', () => {
    expect(gallery.createHomeGalleryScrollDeformation).toBeTypeOf('function')
    const scroll = gallery.createHomeGalleryScrollDeformation()
    scroll.step({ scrollY: 0, deltaSeconds: 0.06, viewportHeight: 800 })
    const forward = { ...scroll.step({ scrollY: 192, deltaSeconds: 0.06, viewportHeight: 800 }) }
    expect(forward.activity).toBeCloseTo(0.6321205588285577, 12)
    expect(forward.stretch).toBeCloseTo(0.05689085029457019, 12)
    expect(forward.flowPhase).toBeCloseTo(2.111150263212341, 12)

    const reverse = scroll.step({ scrollY: 0, deltaSeconds: 0.06, viewportHeight: 800 })
    expect(reverse.activity).toBeCloseTo(0.33626729424376145, 12)
    expect(reverse.speed).toBeCloseTo(0.8646647167633873, 12)
    expect(reverse.flowPhase).toBeCloseTo(0, 12)
  })

  it('retains the depth-dependent placement and cubic entry lift in CSS pixels', () => {
    expect(gallery.getHomeGalleryScreenTop).toBeTypeOf('function')
    const frame = { top: 640, height: 300, depth: 2 / 3, viewportHeight: 800 }
    expect(gallery.getHomeGalleryScreenTop(frame)).toBeCloseTo(814.3, 10)
    expect(gallery.getHomeGalleryScreenTop({ ...frame, layered: false })).toBeCloseTo(748, 10)
    expect(gallery.getHomeGalleryScreenTop({ ...frame, effects: 0 })).toBe(640)
  })

  it('crops the texture like centered object-cover without deforming its aspect ratio', () => {
    expect(gallery.getHomeGalleryCoverScale).toBeTypeOf('function')
    expect(gallery.getHomeGalleryCoverScale(2, 1)).toEqual([1, 0.5])
    expect(gallery.getHomeGalleryCoverScale(1, 2)).toEqual([0.5, 1])
    expect(gallery.getHomeGalleryCoverScale(2, 1, 0.5)).toEqual([0.5, 0.25])
  })
})

describe('reference gallery cloth', () => {
  it('reproduces the original six-frame tap displacement, reflected edges and energy', () => {
    expect(gallery.createHomeGalleryCloth).toBeTypeOf('function')
    const cloth = gallery.createHomeGalleryCloth(1)
    cloth.poke(0.5, 0.5)
    for (let frame = 0; frame < 6; frame++) cloth.step(1 / 60)
    const center = (16 * cloth.cols + 16) * 4
    // Literal fixtures from the published simulation, including its Float32 integration.
    expect(cloth.data[center]).toBe(0)
    expect(cloth.data[center + 1]).toBe(0)
    expect(cloth.data[center + 2]).toBeCloseTo(-0.07929179072380066, 10)
    expect(cloth.data[2]).toBeCloseTo(-0.0013090544380247593, 10)
    expect(cloth.energy).toBeCloseTo(0.015573456097220573, 12)
  })

  it('preserves height-normalized pointer drag, velocity smoothing and in-plane motion', () => {
    const cloth = gallery.createHomeGalleryCloth(16 / 9)
    for (const [u, v] of [
      [0.5, 0.5],
      [0.55, 0.56],
      [0.6, 0.59],
      [0.6, 0.59],
      [0.6, 0.59]
    ]) {
      cloth.setPointer({ u, v })
      cloth.step(1 / 60)
    }
    const sample = (10 * cloth.cols + 18) * 4
    expect(cloth.rows).toBe(18)
    expect(cloth.data[sample]).toBeCloseTo(0.012682572938501835, 10)
    expect(cloth.data[sample + 1]).toBeCloseTo(0.006589071359485388, 10)
    expect(cloth.data[sample + 2]).toBeCloseTo(-0.02149670198559761, 10)
    expect(cloth.energy).toBeCloseTo(0.0016692257456668391, 12)
  })

  it('caps accumulated simulation time after a stalled animation frame', () => {
    const stalled = gallery.createHomeGalleryCloth(0.6)
    const bounded = gallery.createHomeGalleryCloth(0.6)
    stalled.poke(0.4, 0.7)
    bounded.poke(0.4, 0.7)
    stalled.step(10)
    bounded.step(0.05)
    expect(stalled.rows).toBe(40)
    expect(stalled.data).toEqual(bounded.data)
    expect(stalled.energy).toBe(bounded.energy)
  })

  it('does not inject motion on pointer entry and clears old pointer velocity on exit', () => {
    const cloth = gallery.createHomeGalleryCloth(3)
    cloth.setPointer({ u: 0, v: 0 })
    cloth.step(1 / 60)
    cloth.setPointer(null)
    cloth.step(1 / 60)
    cloth.setPointer({ u: 1, v: 1 })
    cloth.step(1 / 60)
    expect(cloth.rows).toBe(12)
    expect(cloth.energy).toBe(0)
    expect(cloth.data.every((value) => value === 0)).toBe(true)
  })

  it('keeps strong disturbances finite and bounded, then releases every displacement on reset', () => {
    const cloth = gallery.createHomeGalleryCloth(1)
    cloth.poke(0.5, 0.5, 25)
    for (let frame = 0; frame < 60; frame++) cloth.step(1 / 60)
    expect(cloth.data.every((value) => Number.isFinite(value) && Math.abs(value) <= 0.105)).toBe(true)
    expect(cloth.energy).toBeGreaterThan(0)
    cloth.reset()
    expect(cloth.energy).toBe(0)
    expect(cloth.data.every((value) => value === 0)).toBe(true)
    cloth.dispose()
    cloth.poke(0.5, 0.5)
    cloth.step(1 / 60)
    expect(cloth.energy).toBe(0)
  })

  it('retains the original bottom-up UVs and mesh winding for a reusable Three.js plane', () => {
    expect(gallery.createHomeGalleryPlaneData).toBeTypeOf('function')
    const plane = gallery.createHomeGalleryPlaneData()
    expect(plane.positions).toHaveLength(25 * 49 * 3)
    expect(Array.from(plane.uvs.slice(0, 2))).toEqual([0, 0])
    expect(Array.from(plane.uvs.slice(-2))).toEqual([1, 1])
    expect(Array.from(plane.indices.slice(0, 6))).toEqual([0, 1, 25, 1, 26, 25])
    const carpet = gallery.createHomeGalleryPlaneData(true)
    expect(Array.from(carpet.indices.slice(0, 6))).toEqual([1175, 1176, 1200, 1176, 1201, 1200])
  })
})
