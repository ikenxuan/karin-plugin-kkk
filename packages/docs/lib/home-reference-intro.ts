import { Quaternion } from 'three'

import animation from './home-reference-intro.json'

/** The local reference's baked intro, including its asymmetric tumble and damped landing. */
export const HOME_REFERENCE_INTRO_DURATION = animation.duration

const sample = (channel: { times: number[]; values: number[] }, time: number) => {
  const { times, values } = channel
  if (time <= times[0]!) return values[0]!
  if (time >= times[times.length - 1]!) return values[values.length - 1]!
  let low = 0
  let high = times.length - 1
  while (high - low > 1) {
    const middle = (low + high) >>> 1
    if (times[middle]! <= time) low = middle
    else high = middle
  }
  const blend = (time - times[low]!) / (times[high]! - times[low]!)
  return values[low]! + (values[high]! - values[low]!) * blend
}

const rotationAt = (time: number) =>
  new Quaternion(
    sample(animation.channels['Rotation.x'], time),
    sample(animation.channels['Rotation.y'], time),
    sample(animation.channels['Rotation.z'], time),
    sample(animation.channels['Rotation.w'], time)
  ).normalize()

const inverseRest = rotationAt(HOME_REFERENCE_INTRO_DURATION).invert()
const inverseStart = inverseRest.clone().multiply(rotationAt(0)).invert()
const negativeIdentity = new Quaternion(0, 0, 0, -1)

export function getHomeReferenceIntroPose(progress: number) {
  const amount = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0))
  const time = amount * HOME_REFERENCE_INTRO_DURATION
  // The source model rests facing backwards. Remove that orientation, retaining the full signed turn.
  // Ease out its small initial tilt so the SVG hand-off starts exactly perpendicular to the camera.
  const correction = Math.min(1, time / 0.1333)
  const rotation = inverseStart
    .clone()
    .slerp(negativeIdentity, correction * correction * (3 - 2 * correction))
    .multiply(inverseRest)
    .multiply(rotationAt(time))
    .normalize()
  return {
    y: amount === 1 ? 0 : sample(animation.channels['Position.y'], time),
    scale: sample(animation.channels['Scale.x'], time),
    depth: sample(animation.channels['Scale.z'], time),
    rotation: amount === 0 ? [0, 0, 0, 1] : rotation.toArray()
  }
}
