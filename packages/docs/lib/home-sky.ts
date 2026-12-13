/** Log-encoded HDR, not an sRGB photograph. Only the source's sky is needed by the matte terrain scene. */
export const HOME_SKY = {
  asset: '/home-world/rogland-clear-night-8k.ktx2',
  hazeAsset: '/home-world/rogland-clear-night-8k-haze.webp',
  sourceWidth: 8192,
  sourceHeight: 4096,
  skyHeight: 1536,
  textureHeight: 2048,
  logMin: -12,
  logRange: 25,
  exposure: 0.38,
  // Rotate the panorama, not the accepted scrolling camera or particle field.
  yaw: -2.2,
  pitch: 0.85,
  // Solid-angle-weighted mean of the supplied HDR sky, used only for diffuse ground illumination.
  irradiance: [0.321721, 0.3295021, 0.3458996] as const
} as const
