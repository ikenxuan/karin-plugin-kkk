import assets from './home-ground-assets.json'

/** Content hashes allow long-lived HTTP caching without retaining a previous material after updates. */
export const HOME_GROUND = {
  color: assets.color.asset,
  roughness: assets.roughness.asset,
  normal: assets.normal.asset,
  height: '/home-world/rocks-ground-06-8k-height-2k.webp'
} as const

export const HOME_GROUND_NORMAL_PARTS = assets.normal.parts
