import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

import { createHomePreparationQueue, waitForHomeGpu } from '../lib/home-preparation'
import { createHomeTerrainGrid } from '../lib/home-terrain-grid'

const docsRequire = createRequire(new URL('../package.json', import.meta.url))
const { PlaneGeometry } = await import(pathToFileURL(docsRequire.resolve('three/src/Three.Core.js')).href)

describe('cooperative hidden-scene preparation', () => {
  it('waits for the GPU to finish hidden preparation without a synchronous finish or a render-frame delay', async () => {
    const sync = {}
    const gl = {
      SYNC_GPU_COMMANDS_COMPLETE: 37143,
      TIMEOUT_EXPIRED: 37147,
      WAIT_FAILED: 37149,
      fenceSync: vi.fn(() => sync),
      flush: vi.fn(),
      clientWaitSync: vi.fn().mockReturnValueOnce(37147).mockReturnValueOnce(37147).mockReturnValue(37146),
      deleteSync: vi.fn()
    }
    let paintTurns = 0
    await waitForHomeGpu(gl as unknown as WebGL2RenderingContext, new AbortController().signal, async () => {
      paintTurns++
    })
    expect(paintTurns).toBe(2)
    expect(gl.clientWaitSync.mock.calls.every((args) => args[1] === 0 && args[2] === 0)).toBe(true)
    expect(gl.flush).toHaveBeenCalledOnce()
    expect(gl.deleteSync).toHaveBeenCalledExactlyOnceWith(sync)
  })

  it('releases an outstanding GPU fence when the hidden scene is cancelled', async () => {
    const lifetime = new AbortController()
    const gl = {
      SYNC_GPU_COMMANDS_COMPLETE: 37143,
      TIMEOUT_EXPIRED: 37147,
      WAIT_FAILED: 37149,
      fenceSync: () => ({}),
      flush: () => {},
      clientWaitSync: () => 37147,
      deleteSync: vi.fn()
    }
    await expect(
      waitForHomeGpu(gl as unknown as WebGL2RenderingContext, lifetime.signal, async () => lifetime.abort(new Error('unmounted')))
    ).rejects.toThrow('unmounted')
    expect(gl.deleteSync).toHaveBeenCalledOnce()
  })

  it('gives drawing a task boundary before each upload instead of running a batch in one microtask', async () => {
    const events: string[] = []
    const queue = createHomePreparationQueue(new AbortController().signal, async () => {
      await new Promise<void>((resolve) => setImmediate(resolve))
      events.push('paint')
    })
    const uploads = ['color', 'normal', 'sky'].map((name) =>
      queue.enqueue(() => {
        events.push(name)
        return name
      })
    )
    expect(events).toEqual([])
    expect(await Promise.all(uploads)).toEqual(['color', 'normal', 'sky'])
    expect(events).toEqual(['paint', 'color', 'paint', 'normal', 'paint', 'sky'])
  })

  it('does not overlap a pending shader preparation with the next texture upload', async () => {
    let releaseShader!: () => void
    const compiling = new Promise<void>((resolve) => {
      releaseShader = resolve
    })
    const events: string[] = []
    const queue = createHomePreparationQueue(new AbortController().signal, async () => {})
    const shader = queue.enqueue(async () => {
      events.push('compile')
      await compiling
      events.push('compiled')
    })
    const texture = queue.enqueue(() => events.push('upload'))
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(events).toEqual(['compile'])
    releaseShader()
    await Promise.all([shader, texture])
    expect(events).toEqual(['compile', 'compiled', 'upload'])
  })

  it('cancels deferred GPU work before a renderer can be touched after unmount', async () => {
    const lifetime = new AbortController()
    let releasePaint!: () => void
    const paint = new Promise<void>((resolve) => {
      releasePaint = resolve
    })
    const queue = createHomePreparationQueue(lifetime.signal, () => paint)
    const events: string[] = []
    const upload = queue.enqueue(() => events.push('disposed renderer upload'))
    const rejected = expect(upload).rejects.toThrow('unmounted')
    await new Promise<void>((resolve) => setImmediate(resolve))
    lifetime.abort(new Error('unmounted'))
    releasePaint()
    await rejected
    expect(events).toEqual([])
  })

  it('keeps later cleanup work runnable when an earlier preparation fails', async () => {
    const queue = createHomePreparationQueue(new AbortController().signal, async () => {})
    const failed = queue.enqueue(() => {
      throw new Error('invalid upload')
    })
    const cleanup = queue.enqueue(() => 'released')
    await expect(failed).rejects.toThrow('invalid upload')
    expect(await cleanup).toBe('released')
  })
})

describe('cooperative full-resolution terrain grid', () => {
  it.each([2, 16, 256, 512])('retains every vertex, triangle and UV of the existing %i-segment ground', async (segments) => {
    const original = new PlaneGeometry(40, 40, segments, segments)
    original.rotateX(-Math.PI / 2)
    const originalUv = original.attributes.uv.array as Float32Array
    for (let index = 1; index < originalUv.length; index += 2) originalUv[index] = 1 - originalUv[index]!
    let paintTurns = 0
    const grid = await createHomeTerrainGrid(segments, new AbortController().signal, async () => {
      paintTurns++
    })
    expect(Buffer.from(grid.indices.buffer).equals(Buffer.from(original.index.array.buffer))).toBe(true)
    expect(Buffer.from(grid.uvs.buffer).equals(Buffer.from(originalUv.buffer))).toBe(true)
    expect(grid.positions).toHaveLength(original.attributes.position.array.length)
    let maxDifference = 0
    for (let index = 0; index < grid.positions.length; index += 3) {
      for (let axis = 0; axis < 3; axis++) {
        maxDifference = Math.max(maxDifference, Math.abs(grid.positions[index + axis]! - original.attributes.position.array[index + axis]!))
      }
    }
    expect(maxDifference).toBeLessThan(1e-12)
    if (segments >= 16) expect(paintTurns).toBeGreaterThan(1)
    original.dispose()
  })

  it('rejects a partially built grid on cancellation without handing incomplete buffers to the scene', async () => {
    const lifetime = new AbortController()
    let turns = 0
    const building = createHomeTerrainGrid(512, lifetime.signal, async () => {
      if (++turns === 2) lifetime.abort(new Error('unmounted'))
    })
    await expect(building).rejects.toThrow('unmounted')
    expect(turns).toBe(2)
  })

  it.each([0, -1, 1.5, Number.NaN])('rejects invalid grid dimensions %s before allocating buffers', async (segments) => {
    await expect(createHomeTerrainGrid(segments, new AbortController().signal)).rejects.toThrow('segments')
  })
})
