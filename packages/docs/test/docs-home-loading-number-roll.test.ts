import { describe, expect, it } from 'vitest'

import { createHomeLoadingNumberRoll, getHomeLoadingNumberRollColumnPose } from '../lib/home-loading-number-roll'

// Deliberately proportional: the narrow 1 must let the tens move inward.
const widths = [60, 32, 55, 56, 58, 54, 59, 50, 62, 59]
const createRoll = (value: number, reducedMotion = false) =>
  createHomeLoadingNumberRoll({ value, widths, suffixWidth: 28, gap: 4, reducedMotion })

describe('loading percentage digit wheels', () => {
  it('rolls 19 to 20 forward across the carry without changing the displayed frame on retarget', () => {
    const roll = createRoll(19)
    const before = roll.sample(0)
    roll.set(20, 0)
    expect(roll.sample(0).columns).toEqual(before.columns)
    const middle = roll.sample(100)
    expect(middle.columns[0]!.position).toBeGreaterThan(9)
    expect(middle.columns[0]!.position).toBeLessThan(10)
    expect(middle.columns[1]!.position).toBeGreaterThan(1)
    expect(middle.columns[1]!.position).toBeLessThan(2)
    expect(middle.settled).toBe(false)
    const end = roll.sample(1000)
    expect(end.columns.map(({ position }) => position)).toEqual([10, 2, 0])
    expect(end.settled).toBe(true)
  })

  it('moves the tens smoothly with the occupied width of the rolling ones, without scaling the type', () => {
    const roll = createRoll(20)
    const start = roll.sample(0)
    expect(start.width).toBe(147)
    expect(start.columns[1]!.x).toBe(-73.5)
    roll.set(21, 0)
    const middle = roll.sample(100)
    const end = roll.sample(1000)
    expect(end.width).toBe(119)
    expect(end.columns[1]!.x).toBe(-59.5)
    expect(middle.columns[1]!.x).toBeGreaterThan(-73.5)
    expect(middle.columns[1]!.x).toBeLessThan(-59.5)
    expect(middle.columns[0]!.width).toBeGreaterThan(32)
    expect(middle.columns[0]!.width).toBeLessThan(60)
  })

  it('keeps proportional glyph spacing while exposing transform-only wheel targets', () => {
    const roll = createRoll(20)
    const start = roll.sample(0)
    roll.set(21, 0)
    const end = roll.sample(280)

    const startTens = getHomeLoadingNumberRollColumnPose(start, 1, 62)
    const endTens = getHomeLoadingNumberRollColumnPose(end, 1, 62)
    const endOnes = getHomeLoadingNumberRollColumnPose(end, 0, 62)

    expect(endTens.x - startTens.x).toBe(14)
    expect(endOnes.position).toBe(1)
    expect(endOnes.opacity).toBe(1)
  })

  it('keeps wheel positions continuous across a carry for static digit tracks', () => {
    const roll = createRoll(19)
    roll.set(20, 0)
    const end = roll.sample(280)

    expect(getHomeLoadingNumberRollColumnPose(end, 0, 62).position).toBe(10)
    expect(getHomeLoadingNumberRollColumnPose(end, 1, 62).position).toBe(2)
  })

  it('reveals the new tens and hundreds without snapping the old digits sideways', () => {
    for (const [from, to, column] of [
      [9, 10, 1],
      [99, 100, 2]
    ] as const) {
      const roll = createRoll(from)
      const initial = roll.sample(0)
      roll.set(to, 0)
      expect(roll.sample(0).columns).toEqual(initial.columns)
      expect(roll.sample(100).columns[column]!.opacity).toBeGreaterThan(0)
      expect(roll.sample(100).columns[column]!.opacity).toBeLessThan(1)
      expect(roll.sample(1000).columns[column]!.opacity).toBe(1)
    }
  })

  it('retargets rapid resource updates from the live wheel positions instead of restarting from an integer', () => {
    const roll = createRoll(27)
    roll.set(28, 0)
    const moving = roll.sample(90)
    roll.set(31, 90)
    expect(roll.sample(90).columns).toEqual(moving.columns)
    expect(roll.sample(120).columns[0]!.position).toBeGreaterThan(moving.columns[0]!.position)
    expect(roll.sample(1000).columns.map(({ position }) => position)).toEqual([11, 3, 0])
    expect(roll.sample(1000).value).toBe(31)
  })

  it('keeps repeated samples from extending the settle time and never invents resource progress', () => {
    const roll = createRoll(42)
    roll.set(43, 0)
    roll.set(43, 200)
    roll.set(41, 220)
    const settled = roll.sample(300)
    expect(settled.settled).toBe(true)
    expect(settled.value).toBe(43)
    expect(settled.columns[0]!.position).toBe(3)
  })

  it('snaps accurately for reduced motion and clamps invalid or out-of-range targets', () => {
    const roll = createRoll(9, true)
    roll.set(100, 10)
    expect(roll.sample(10)).toMatchObject({ value: 100, settled: true })
    expect(roll.sample(10).columns.map(({ position }) => position % 10)).toEqual([0, 0, 1])
    roll.set(Number.NaN, 20)
    roll.set(1000, 30)
    expect(roll.sample(30).value).toBe(100)
  })

  it('reports proportional glyph widths for the screen reader-independent canvas renderer', () => {
    const roll = createRoll(20)
    const initial = roll.sample(0)
    roll.set(21, 0)

    expect(initial.columns[0]!.width).toBe(60)
    expect(roll.sample(280).columns[0]!.width).toBe(32)
    expect(roll.sample(280).columns[1]!.x).toBeGreaterThan(initial.columns[1]!.x)
  })
})
