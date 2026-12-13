import { describe, expect, it } from 'vitest'

import * as motion from '../lib/home-motion'

const flowController = () => {
  expect(motion.createHomeParticleFlow).toBeTypeOf('function')
  return motion.createHomeParticleFlow()
}

describe('home particle arrival from behind the camera', () => {
  it('keeps the original timed outward rush and does not run an arrival on the first hero visit', () => {
    const flow = flowController()
    const initial = flow.update(0, 1 / 60)
    expect(initial.entering).toBe(false)
    expect(initial.resetEntry).toBe(false)
    expect(initial.rush).toBe(0)
    expect(initial.opacity).toBe(1)
    expect(initial.allowRespawn).toBe(true)
    expect(flow.update(0.36, 0.45).rush).toBeCloseTo(0.25)
    expect(flow.update(0.85, 0.45).rush).toBeCloseTo(1)
    const hidden = flow.update(1, 2)
    expect(hidden.active).toBe(false)
    expect(hidden.opacity).toBe(0)
    expect(hidden.resetEntry).toBe(false)
  })

  it('resets the field behind the camera once, then flies in for 0.9s rather than respawning at the logo', () => {
    const flow = flowController()
    flow.update(1, 1)
    const start = flow.update(0.7, 1 / 60)
    expect(start.resetEntry).toBe(true)
    expect(start.entering).toBe(true)
    expect(start.entryProgress).toBe(0)
    expect(start.rush).toBe(0)
    expect(start.nearFade).toBe(1)

    const middle = flow.update(0.7, 0.45)
    expect(middle.entryProgress).toBeCloseTo(0.5)
    expect(middle.entering).toBe(true)
    expect(middle.resetEntry).toBe(false)
    // Stopping above the old 35% rush threshold must not send arriving particles back out.
    expect(middle.rush).toBe(0)
    const landing = flow.update(0.3, 0.45)
    expect(landing.entryProgress).toBeCloseTo(1)
    expect(landing.entering).toBe(true)
    expect(landing.nearFade).toBe(0)
    expect(flow.update(0.3, 1 / 60).entering).toBe(false)
  })

  it('starts behind the camera even if scrolling jumps straight from content to the hero in one frame', () => {
    const flow = flowController()
    flow.update(1, 1)
    const snappedBack = flow.update(0, 5)
    expect(snappedBack.resetEntry).toBe(true)
    expect(snappedBack.entryProgress).toBe(0)
    expect(snappedBack.entering).toBe(true)
    expect(flow.update(0, 0.1).entryProgress).toBeGreaterThan(0)
  })

  it('does not teleport an unfinished outward field when the user immediately reverses a small scroll', () => {
    const flow = flowController()
    flow.update(0.4, 0.1)
    const reversed = flow.update(0.2, 0.1)
    expect(reversed.resetEntry).toBe(false)
    expect(reversed.entering).toBe(false)
    expect(reversed.rush).toBe(0)
  })

  it('interrupts an arrival on downward scroll without another reset, and can arrive again after the next exit', () => {
    const flow = flowController()
    flow.update(1, 1)
    flow.update(0.2, 1 / 60)
    flow.update(0.2, 0.15)
    const interrupted = flow.update(0.6, 1 / 60)
    expect(interrupted.entering).toBe(false)
    expect(interrupted.resetEntry).toBe(false)
    expect(interrupted.rush).toBeGreaterThan(0)
    flow.update(1, 1)
    const returned = flow.update(0.7, 1 / 60)
    expect(returned.resetEntry).toBe(true)
    expect(returned.entryProgress).toBe(0)
    for (let frame = 0; frame < 80; frame++) {
      expect(flow.update(0.7, 1 / 60).resetEntry).toBe(false)
    }
    expect(flow.update(0.7, 1 / 60).rush).toBe(0)
  })

  it.each([0.1, 0.4, 0.75])('keeps the outward flight visible after interrupting an arrival at %ss', (arrivalTime) => {
    const flow = flowController()
    flow.update(1, 1)
    flow.update(0.2, 0)
    const arriving = flow.update(0.2, arrivalTime)
    expect(arriving.entering).toBe(true)
    expect(arriving.entryProgress).toBeLessThan(1)

    // A single wheel burst can cross the entire scroll fade before the timed rush has travelled anywhere.
    const interrupted = flow.update(1, 0.01)
    expect(interrupted.rush).toBeGreaterThan(0)
    expect(interrupted.rush).toBeLessThan(0.001)
    expect(interrupted.active).toBe(true)
    expect(interrupted.opacity).toBe(1)
    expect(interrupted.entering).toBe(false)
    expect(interrupted.resetEntry).toBe(false)
    expect(interrupted.allowRespawn).toBe(false)
    expect(interrupted.light).toBe(0)

    const flyingOut = flow.update(1, 0.44)
    expect(flyingOut.rush).toBeCloseTo(0.25)
    expect(flyingOut.active).toBe(true)
    expect(flyingOut.opacity).toBe(1)

    const dispersing = flow.update(1, 0.405)
    expect(dispersing.rush).toBeCloseTo(0.9025)
    expect(dispersing.active).toBe(true)
    expect(dispersing.opacity).toBeGreaterThan(0)
    expect(dispersing.opacity).toBeLessThan(1)
    const finished = flow.update(1, 0.05)
    expect(finished.rush).toBe(1)
    expect(finished.active).toBe(false)
    expect(finished.opacity).toBe(0)
    expect(flow.update(1, 2).active).toBe(false)
  })

  it('also lets the first outward flight finish when scroll skips straight past the hero', () => {
    const flow = flowController()
    flow.update(0, 0)
    const jumped = flow.update(1, 1 / 60)
    expect(jumped.active).toBe(true)
    expect(jumped.opacity).toBe(1)
    expect(flow.update(1, 1).active).toBe(false)
  })

  it('retargets each interrupted visible arrival without rebuilding its particle field', () => {
    const flow = flowController()
    flow.update(1, 1)
    for (let cycle = 0; cycle < 24; cycle++) {
      const returned = flow.update(0.2, 0.01)
      expect(returned.resetEntry, `arrival ${cycle}`).toBe(cycle === 0)
      expect(returned.resumeEntry, `arrival ${cycle}`).toBe(cycle > 0)
      expect(returned.entryProgress).toBe(0)
      flow.update(0.2, 0.15)
      const interrupted = flow.update(1, 0.01)
      expect(interrupted.active, `interrupted exit ${cycle}`).toBe(true)
      expect(interrupted.opacity).toBe(1)
      expect(interrupted.rush).toBeLessThan(0.001)
      expect(interrupted.allowRespawn).toBe(false)
      const partialExit = flow.update(0.9, 0.1)
      expect(partialExit.active).toBe(true)
      expect(partialExit.opacity).toBe(1)
    }
    expect(flow.update(1, 1).active).toBe(false)
  })

  it('keeps the reduced-motion scroll fade immediate without waiting for a disabled outward flight', () => {
    const flow = flowController()
    flow.update(1, 1, true)
    flow.update(0.2, 0, true)
    flow.update(0.2, 0.1, true)
    const interrupted = flow.update(1, 0.01, true)
    expect(interrupted.active).toBe(false)
    expect(interrupted.opacity).toBe(0)
    expect(interrupted.allowRespawn).toBe(false)
  })

  it('continues from the live GPU positions when an interrupted arrival reverses before the next full exit', () => {
    const flow = flowController()
    flow.update(1, 1)
    flow.update(0.2, 1 / 60)
    flow.update(0.2, 0.15)
    flow.update(0.6, 1 / 60)

    const returned = flow.update(0.2, 1 / 60)
    expect(returned.resetEntry).toBe(false)
    expect(returned.resumeEntry).toBe(true)
    expect(returned.entering).toBe(true)
    expect(returned.entryProgress).toBe(0)
    expect(returned.previousEntryProgress).toBe(0)
    expect(returned.entryHistoryProgress).toBe(0)
    expect(returned.rush).toBe(0)
  })

  it('never falls back to emitter respawn between a cancelled flight and its live-position retarget', () => {
    const flow = flowController()
    flow.update(1, 1)
    flow.update(0.7, 0)
    flow.update(0.7, 0.1)
    const interrupted = flow.update(0.76, 1 / 144)
    expect(interrupted.allowRespawn).toBe(false)
    expect(flow.update(0.74, 0.5).allowRespawn).toBe(false)
    const returned = flow.update(0.7, 1 / 144)
    expect(returned.resetEntry).toBe(false)
    expect(returned.resumeEntry).toBe(true)
    expect(returned.allowRespawn).toBe(false)
    flow.update(0.2, 0.9)
    expect(flow.update(0.2, 1 / 144).allowRespawn).toBe(true)
  })

  it('handles repeated partial exits without losing or reusing an arrival clock', () => {
    const flow = flowController()
    flow.update(1, 1)
    flow.update(0.2, 0)
    for (let cycle = 0; cycle < 24; cycle++) {
      flow.update(0.2, 0.05)
      flow.update(0.6, 1 / 144)
      const returned = flow.update(0.2, 1 / 144)
      expect(returned.resetEntry, `reversal ${cycle}`).toBe(false)
      expect(returned.resumeEntry, `reversal ${cycle}`).toBe(true)
      expect(returned.entryProgress).toBe(0)
      expect(returned.rush).toBe(0)
      expect(flow.update(0.2, 1 / 144).resetEntry).toBe(false)
    }
    flow.update(0.2, 0.9)
    const settled = flow.update(0.2, 1 / 144)
    expect(settled.entering).toBe(false)
    expect(settled.allowRespawn).toBe(true)
  })

  it('rearms after a completed arrival also when the next exit is only partial', () => {
    const flow = flowController()
    flow.update(1, 1)
    flow.update(0.2, 0)
    flow.update(0.2, 1)
    flow.update(0.2, 1 / 60)
    flow.update(0.6, 0.1)
    const returned = flow.update(0.2, 1 / 60)
    expect(returned.resetEntry).toBe(false)
    expect(returned.resumeEntry).toBe(true)
  })

  it('does not relocate a first-visit field just because a fast scroll crosses the old visibility threshold', () => {
    const flow = flowController()
    flow.update(0, 0)
    const exiting = flow.update(0.9, 0.1)
    expect(exiting.active).toBe(true)
    const returned = flow.update(0.7, 1 / 144)
    expect(returned.resetEntry).toBe(false)
    expect(returned.resumeEntry).toBe(true)
    expect(returned.entryFromCurrent).toBe(true)
  })

  it('retains a partially faded field instead of jumping its brightness when an exit is caught', () => {
    const flow = flowController()
    flow.update(0, 0)
    const fading = flow.update(1, 0.87)
    expect(fading.opacity).toBeGreaterThan(0)
    expect(fading.opacity).toBeLessThan(1)
    const caught = flow.update(0.7, 0)
    expect(caught.resetEntry).toBe(false)
    expect(caught.resumeEntry).toBe(true)
    expect(caught.opacity).toBeCloseTo(fading.opacity)
    const brighter = flow.update(0.7, 0.3)
    expect(brighter.opacity).toBeGreaterThan(caught.opacity)
    expect(brighter.opacity).toBeLessThan(1)
    // Reversing once again must depart at the currently displayed brightness.
    expect(flow.update(1, 0).opacity).toBeCloseTo(brighter.opacity)
  })

  it('does not reapply the camera near-plane fade to live particles when catching a visible exit', () => {
    const flow = flowController()
    flow.update(1, 1)
    flow.update(0.2, 0)
    flow.update(0.2, 0.7)
    const exiting = flow.update(0.6, 0.05)
    expect(exiting.nearFade).toBe(0)
    const caught = flow.update(0.2, 0)
    expect(caught.entryFromCurrent).toBe(true)
    expect(caught.resumeEntry).toBe(true)
    // The shader uses entryFromCurrent to exempt already-visible particles from nearFade.
    expect(caught.allowRespawn).toBe(false)
  })

  it('only stages a fresh camera-back field after a timed exit has actually completed', () => {
    const flow = flowController()
    flow.update(1, 1)
    flow.update(0.2, 0)
    flow.update(0.2, 0.6)
    flow.update(1, 0.1)
    const caught = flow.update(0.7, 0)
    expect(caught.resumeEntry).toBe(true)
    flow.update(0.7, 0.4)
    const hidden = flow.update(1, 1)
    expect(hidden.active).toBe(false)
    const fresh = flow.update(0.7, 1 / 144)
    expect(fresh.resetEntry).toBe(true)
    expect(fresh.resumeEntry).toBe(false)
    expect(fresh.entryFromCurrent).toBe(false)
    expect(fresh.entryProgress).toBe(0)
  })

  it('catches a still-visible field even after the rush clock has completed on a partial scroll', () => {
    const flow = flowController()
    flow.update(0, 0)
    const partial = flow.update(0.9, 1)
    expect(partial.rush).toBe(1)
    expect(partial.active).toBe(true)
    expect(partial.opacity).toBeCloseTo(20 / 27)
    const caught = flow.update(0.7, 0)
    expect(caught.resetEntry).toBe(false)
    expect(caught.resumeEntry).toBe(true)
    expect(caught.opacity).toBeCloseTo(partial.opacity)
  })

  it('keeps a fully hidden field hidden until its fresh camera-back arrival begins', () => {
    const flow = flowController()
    flow.update(0, 0)
    expect(flow.update(1, 1).active).toBe(false)
    for (const progress of [0.98, 0.9, 0.8, 0.73]) {
      const waiting = flow.update(progress, 1 / 60)
      expect(waiting.active).toBe(false)
      expect(waiting.opacity).toBe(0)
      expect(waiting.resetEntry).toBe(false)
      expect(waiting.allowRespawn).toBe(false)
    }
    const fresh = flow.update(0.7, 1 / 60)
    expect(fresh.resetEntry).toBe(true)
    expect(fresh.resumeEntry).toBe(false)
    expect(fresh.entering).toBe(true)
    expect(fresh.entryProgress).toBe(0)
  })

  it('hands off the captured velocity when a live retarget is interrupted on its very next GPU sample', () => {
    const flow = flowController()
    flow.update(0, 0)
    flow.update(0.9, 0.2)
    const caught = flow.update(0.7, 0)
    expect(caught.resumeEntry).toBe(true)
    expect(caught.entryProgress).toBe(0)
    const interrupted = flow.update(0.9, 1 / 144)
    expect(interrupted.preserveEntryVelocity).toBe(true)
    expect(interrupted.entering).toBe(false)
    expect(interrupted.active).toBe(true)
    expect(flow.update(0.9, 1 / 144).preserveEntryVelocity).toBe(false)
  })

  it('retains the captured velocity across zero-time entry samples without overriding a later flight history', () => {
    const flow = flowController()
    flow.update(0.9, 0.2)
    flow.update(0.7, 0)
    flow.update(0.7, 0)
    expect(flow.update(0.9, 1 / 144).preserveEntryVelocity).toBe(true)
    flow.update(0.7, 0)
    flow.update(0.7, 0.01)
    expect(flow.update(0.9, 1 / 144).preserveEntryVelocity).toBe(false)

    const fresh = flowController()
    fresh.update(1, 1)
    fresh.update(0.7, 0)
    expect(fresh.update(0.9, 1 / 144).preserveEntryVelocity).toBe(false)
  })

  it('does not finish an outward flight when a stalled frame advances the GPU by only 0.05s', () => {
    const flow = flowController()
    flow.update(0, 0)
    const stalled = flow.update(1, 1.1, false, 0.05)
    expect(stalled.rush).toBeCloseTo(1 / 324)
    expect(stalled.active).toBe(true)
    expect(stalled.opacity).toBe(1)
    // Hidden-tab or overloaded-frame wall time must not consume a flight the GPU never simulated.
    expect(flow.update(1, 30, false, 0).rush).toBeCloseTo(stalled.rush)
    const caught = flow.update(0.7, 1 / 60, false, 1 / 60)
    expect(caught.resetEntry).toBe(false)
    expect(caught.resumeEntry).toBe(true)
  })

  it('keeps an arrival on the same simulation clock when rendering resumes after a hitch', () => {
    const flow = flowController()
    flow.update(1, 1)
    flow.update(0.7, 0)
    flow.update(0.7, 0.45)
    const stalled = flow.update(0.7, 1.1, false, 0.05)
    expect(stalled.entryProgress).toBeCloseTo(5 / 9)
    expect(stalled.entering).toBe(true)
    expect(stalled.allowRespawn).toBe(false)
    const interrupted = flow.update(1, 1.1, false, 0.05)
    expect(interrupted.active).toBe(true)
    expect(interrupted.rush).toBeCloseTo(1 / 324)
  })

  it('has frame-rate-independent arrival timing and settles after a long suspended frame', () => {
    const results: number[] = []
    for (const frequency of [30, 60, 144]) {
      const flow = flowController()
      flow.update(1, 1)
      flow.update(0.2, 0)
      let progress = 0
      for (let frame = 0; frame < frequency / 2; frame++) progress = flow.update(0.2, 1 / frequency).entryProgress
      results.push(progress)
      const resumed = flow.update(0.2, 30)
      expect(resumed.entryProgress).toBe(1)
      expect(resumed.entering).toBe(true)
      expect(flow.update(0.2, 0).entering).toBe(false)
    }
    expect(results[0]).toBeCloseTo(0.5555555556, 9)
    expect(results[1]).toBeCloseTo(results[0]!, 12)
    expect(results[2]).toBeCloseTo(results[0]!, 12)
  })

  it('uses a brief opacity-only arrival under reduced motion', () => {
    const flow = flowController()
    flow.update(1, 1, true)
    const start = flow.update(0.2, 0, true)
    expect(start.entering).toBe(true)
    expect(start.opacity).toBe(0)
    const middle = flow.update(0.2, 0.175, true)
    expect(middle.opacity).toBeCloseTo(0.5)
    const end = flow.update(0.2, 0.175, true)
    expect(end.opacity).toBe(1)
    expect(end.nearFade).toBe(0)
  })

  it('also rearms interrupted reduced-motion arrivals and restores normal births after their fade completes', () => {
    const flow = flowController()
    flow.update(1, 1, true)
    flow.update(0.2, 0, true)
    flow.update(0.2, 0.1, true)
    flow.update(0.6, 1 / 60, true)
    const returned = flow.update(0.2, 1 / 60, true)
    expect(returned.resetEntry).toBe(true)
    expect(returned.opacity).toBe(0)
    expect(returned.allowRespawn).toBe(false)
    flow.update(0.2, 0.35, true)
    const settled = flow.update(0.2, 1 / 60, true)
    expect(settled.entering).toBe(false)
    expect(settled.allowRespawn).toBe(true)
    expect(settled.opacity).toBe(1)
  })

  it('keeps normal births enabled when reduced motion suppresses the outward rush on a partial scroll', () => {
    const flow = flowController()
    flow.update(0, 0, true)
    for (let frame = 0; frame < 120; frame++) {
      const sample = flow.update(0.4, 1 / 60, true)
      expect(sample.entering).toBe(false)
      expect(sample.opacity).toBe(1)
      expect(sample.allowRespawn).toBe(true)
    }
    expect(flow.update(0.2, 1 / 60, true).resetEntry).toBe(false)
    // Scrolling into the actual visibility fade still requires a new arrival.
    flow.update(0.9, 1 / 60, true)
    expect(flow.update(0.2, 1 / 60, true).resetEntry).toBe(true)
  })

  it('stages independent landing windows that finish before the shared arrival clock stops', () => {
    const seeds = motion.createHomeParticleLifeSeeds(32)
    const delays: number[] = []
    const landings: number[] = []
    for (let index = 0; index < seeds.length; index += 4) {
      const delay = seeds[index + 2]!
      const landing = seeds[index + 3]!
      expect(delay).toBeGreaterThanOrEqual(0)
      expect(delay).toBeLessThan(0.18)
      expect(landing).toBeGreaterThanOrEqual(0.7)
      expect(landing).toBeLessThan(0.98)
      expect(landing - delay).toBeGreaterThan(0.5)
      delays.push(delay)
      landings.push(landing)
    }
    expect(new Set(delays).size).toBeGreaterThan(1000)
    expect(new Set(landings).size).toBeGreaterThan(1000)
  })

  it('publishes the preceding GPU sample so each particle can carry velocity through its landing exactly once', () => {
    const flow = flowController()
    const seeds = motion.createHomeParticleLifeSeeds(32)
    const handoffs = new Uint8Array(1024)
    flow.update(1, 1)
    const start = flow.update(0.3, 0)
    expect(start.previousEntryProgress).toBe(0)
    let previous = start.entryProgress
    for (const elapsed of [0.1, 0.075, 0.15, 0.07, 0.125, 0.09, 0.08, 0.1, 0.135]) {
      const sample = flow.update(0.3, elapsed)
      expect(sample.previousEntryProgress).toBe(previous)
      for (let index = 0; index < handoffs.length; index++) {
        const landing = seeds[index * 4 + 3]!
        if (sample.previousEntryProgress < landing && sample.entryProgress >= landing) handoffs[index]!++
      }
      previous = sample.entryProgress
    }
    expect([...handoffs].every((count) => count === 1)).toBe(true)
    const freeFlow = flow.update(0.3, 1 / 60)
    expect(freeFlow.entering).toBe(false)
    expect(freeFlow.previousEntryProgress).toBe(1)
    expect(freeFlow.resetEntry).toBe(false)
  })

  it('keeps the two position-history clocks valid when a suspended frame crosses the entire landing window', () => {
    const flow = flowController()
    flow.update(1, 1)
    flow.update(0.3, 0)
    flow.update(0.3, 0.4)
    const resumed = flow.update(0.3, 2)
    expect(resumed.entryProgress).toBe(1)
    expect(resumed.previousEntryProgress).toBeCloseTo(4 / 9)
    expect(resumed.entryHistoryProgress).toBe(0)
    const closing = flow.update(0.3, 1 / 60)
    expect(closing.entering).toBe(false)
    expect(closing.settlingEntry).toBe(true)
    expect(closing.entryHistoryProgress).toBeCloseTo(4 / 9)
    const settled = flow.update(0.3, 1 / 60)
    expect(settled.settlingEntry).toBe(false)
    expect(settled.entryHistoryProgress).toBe(1)
    expect(settled.resetEntry).toBe(false)

    flow.update(1, 1)
    flow.update(0.3, 0)
    flow.update(0.3, 0.4)
    expect(flow.update(0.6, 1 / 60).settlingEntry).toBe(false)
  })
})

describe('camera-coupled scene dimming', () => {
  it('preserves the hero lighting and darkens to a readable floor before the camera is fully overhead', () => {
    expect(motion.getHomeWorldLighting).toBeTypeOf('function')
    const frontal = motion.getHomeWorldLighting(-0.138898)
    expect(frontal.environment).toBe(1)
    expect(frontal.heroLight).toBe(1)
    expect(frontal.groundReadability).toBe(0)
    const almostVertical = motion.getHomeWorldLighting((Math.PI * 4) / 9)
    expect(almostVertical.environment).toBeGreaterThan(0.01)
    expect(almostVertical.environment).toBeLessThan(0.05)
    expect(almostVertical.heroLight).toBe(0)
    expect(almostVertical.groundReadability).toBe(1)
    expect(motion.getHomeWorldLighting(Math.PI / 2)).toEqual(almostVertical)
  })

  it('never dims the logo itself or the cursor lamp while turning off other scene lights', () => {
    expect(motion.getHomeWorldLighting).toBeTypeOf('function')
    for (const transition of [0, 0.25, 0.5, 0.7, 0.82, 1]) {
      const journey = motion.getHomeWorldJourney(0.1, transition)
      const lighting = motion.getHomeWorldLighting(journey.pitch)
      expect(lighting.logo).toBe(1)
      expect(lighting.cursor).toBe(1)
      if (transition >= 0.8) {
        expect(lighting.heroLight).toBe(0)
        expect(lighting.environment).toBeLessThan(0.05)
      }
    }
  })

  it('scrubs dimming continuously and restores exactly the same illumination when scrolling back', () => {
    expect(motion.getHomeWorldLighting).toBeTypeOf('function')
    const forward: number[] = []
    let previous = 1
    for (let step = 0; step <= 200; step++) {
      const lighting = motion.getHomeWorldLighting(((step / 200) * Math.PI) / 2)
      expect(lighting.environment).toBeLessThanOrEqual(previous)
      expect(previous - lighting.environment).toBeLessThan(0.02)
      forward.push(lighting.environment)
      previous = lighting.environment
    }
    for (let step = 200; step >= 0; step--) {
      expect(motion.getHomeWorldLighting(((step / 200) * Math.PI) / 2).environment).toBe(forward[step])
    }
  })
})
