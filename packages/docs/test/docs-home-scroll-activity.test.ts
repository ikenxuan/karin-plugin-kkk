import { describe, expect, it } from 'vitest'

import { createHomeScrollActivityTracker } from '../lib/home-scroll-activity'

describe('home scroll activity', () => {
  it('keeps pointer effects paused through Lenis inertia and resumes after scroll settles', () => {
    const activity = createHomeScrollActivityTracker(80)

    expect(activity.update(true, 100)).toEqual({ active: true, started: true, settled: false })
    expect(activity.update(true, 140)).toEqual({ active: true, started: false, settled: false })
    expect(activity.update(true, 180)).toEqual({ active: true, started: false, settled: false })
    expect(activity.update(false, 259)).toEqual({ active: true, started: false, settled: false })
    expect(activity.update(false, 260)).toEqual({ active: false, started: false, settled: true })
    expect(activity.update(false, 300)).toEqual({ active: false, started: false, settled: false })
  })

  it('does not treat a stationary scroll source as active', () => {
    const activity = createHomeScrollActivityTracker()

    expect(activity.update(false, 100)).toEqual({ active: false, started: false, settled: false })
  })
})
