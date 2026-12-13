const terrainShapeFunctions = /* glsl */ `
  float terrainHeightAt(vec2 localXZ) {
    vec2 uv = 0.5 - localXZ / 40.0 + vec2(0.0, uGroundScroll);
    return textureLod(uTerrainSurfaceMap, uv, 0.0).w;
  }
`

/** OpenGL tangent normals follow the terrain's mirrored X/Z UVs, including its negative UV handedness. */
const groundNormalFunctions = /* glsl */ `
  uniform sampler2D uGroundNormalMap;

  vec3 groundNormalAt(vec3 surfaceNormal, vec2 groundUv) {
    vec3 normal = normalize(surfaceNormal);
    vec3 tangent = normalize(vec3(normal.y, -normal.x, 0.0));
    vec3 bitangent = -cross(normal, tangent);
    vec3 detail = texture2D(uGroundNormalMap, groundUv).xyz * 2.0 - 1.0;
    return normalize(mat3(tangent, bitangent, normal) * detail);
  }
`

/** A normalized dot product can round above one; fractional powers require a non-negative base. */
export const homeLogoFresnelShader = /* glsl */ `
  float homeLogoFresnelBase(float viewFacing) {
    return 1.0 - clamp(viewFacing, 0.0, 1.0);
  }

  float homeLogoFresnel(float viewFacing) {
    return pow(homeLogoFresnelBase(viewFacing), 2.6);
  }
`

// The supplied HDR's sky and distance haze, shared by the sky dome and matte ground.
// Camera altitude is not a density control; raising the camera must not recolour the whole scene.
export const homeAtmosphereShader = /* glsl */ `
  uniform vec3 uSkyColor;
  uniform sampler2D uSkyMap;
  uniform sampler2D uSkyHazeMap;
  uniform vec2 uSkyStorageTransform;
  uniform mat3 uSkyRotation;
  uniform vec2 uSkyLogRange;
  uniform vec2 uSkyUvTransform;
  uniform float uSkyExposure;
  uniform float uFogDensity;
  uniform float uEnvironmentStrength;
  uniform float uHeroLight;

  vec2 homeSkyUv(vec3 direction) {
    // The orthonormal rotation preserves a unit direction; no per-fragment renormalization is needed.
    vec3 skyDirection = uSkyRotation * direction;
    vec2 uv = vec2(
      atan(skyDirection.z, skyDirection.x) / 6.28318530718 + 0.5,
      asin(clamp(skyDirection.y, -1.0, 1.0)) / 3.14159265359 + 0.5
    );
    // The HDR's photographed ground is deliberately not a second terrain model.
    uv.y = clamp(uv.y * uSkyUvTransform.x + uSkyUvTransform.y, 0.0, 1.0);
    return uv;
  }

  vec3 homeDecodeSky(vec3 encoded) {
    return exp2(encoded * uSkyLogRange.y + uSkyLogRange.x) * uSkyExposure * uEnvironmentStrength;
  }

  vec3 homeSkyRadiance(vec3 direction) {
    vec2 uv = homeSkyUv(direction);
    // Padding keeps every native sky pixel while giving compressed mips power-of-two dimensions.
    uv.y = uv.y * uSkyStorageTransform.x + uSkyStorageTransform.y;
    return homeDecodeSky(texture2D(uSkyMap, uv).rgb);
  }

  vec3 homeSkyHaze(vec3 direction) {
    // Scattered sky light is diffuse: sharp stars must not be projected onto the rock surface by fog.
    return homeDecodeSky(textureLod(uSkyHazeMap, homeSkyUv(direction), 3.0).rgb);
  }

  vec3 homeEnvironmentIrradiance(vec3 normal) {
    float hemisphere = normal.y * 0.5 + 0.5;
    return uSkyColor * (0.025 + hemisphere * 0.05) * uEnvironmentStrength;
  }

  float homeFogTransmittance(vec3 origin, vec3 worldPosition) {
    float distanceToSurface = distance(worldPosition, origin);
    return 1.0 - min(distanceToSurface * uFogDensity, 1.0);
  }

  vec3 homeApplyAtmosphere(vec3 color, vec3 worldPosition) {
    vec3 direction = normalize(worldPosition - cameraPosition);
    float transmittance = homeFogTransmittance(cameraPosition, worldPosition);
    return mix(homeSkyHaze(direction), color, transmittance);
  }
`

export const terrainHeightFragmentShader = /* glsl */ `
  uniform sampler2D uGroundHeightMap;
  varying vec2 vUv;

  float heightAt(vec2 uv) {
    vec2 localXZ = (uv - 0.5) * 40.0;
    float bowl = smoothstep(0.0, 1.0, length(localXZ) / 20.0);
    float rockRelief = texture2D(uGroundHeightMap, uv * 4.0).r - 0.5;
    return (bowl - 0.5) * 8.0 + rockRelief * 1.4;
  }

  void main() {
    const float e = 1.0 / 4096.0;
    float west = heightAt(vUv - vec2(e, 0.0));
    float east = heightAt(vUv + vec2(e, 0.0));
    float south = heightAt(vUv - vec2(0.0, e));
    float north = heightAt(vUv + vec2(0.0, e));
    vec3 normal = normalize(vec3(west - east, 2.0 * e * 40.0, south - north));
    gl_FragColor = vec4(normal, heightAt(vUv));
  }
`

export const terrainVertexShader = /* glsl */ `
  uniform sampler2D uTerrainSurfaceMap;
  uniform float uTerrainYOffset;
  uniform float uGroundScroll;

  varying vec3 vWorld;
  varying vec2 vUv;
  varying vec2 vSurfaceUv;

  void main() {
    vUv = 1.0 - uv;
    vSurfaceUv = vUv + vec2(0.0, uGroundScroll);

    vec3 localPosition = position;
    vec4 surface = texture2D(uTerrainSurfaceMap, vSurfaceUv);
    localPosition.y = surface.w + uTerrainYOffset;

    vec4 world = modelMatrix * vec4(localPosition, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

export const terrainFragmentShader = /* glsl */ `
  uniform vec3 uLogoPos;
  uniform vec3 uLightColor;
  uniform float uLogoIntensity;
  uniform vec3 uCursorLamp;
  uniform float uCursorLampOn;
  uniform vec3 uCursorLampColor;
  uniform float uCursorLampIntensity;
  uniform float uCursorLampRadius;
  uniform sampler2D uParticleLightMap;
  uniform sampler2D uLightMap;
  uniform sampler2D uBlueNoise;
  uniform sampler2D uGroundColorMap;
  uniform sampler2D uTerrainSurfaceMap;
  uniform sampler2D uGroundRoughnessMap;
  uniform float uFade;
  uniform float uHoverBoost;
  uniform float uGroundReadability;

  varying vec3 vWorld;
  varying vec2 vUv;
  varying vec2 vSurfaceUv;

  ${homeAtmosphereShader}
  ${groundNormalFunctions}

  void main() {
    vec2 groundUv = vSurfaceUv * 4.0;
    vec3 sourceNormal = groundNormalAt(texture2D(uTerrainSurfaceMap, vSurfaceUv).xyz, groundUv);
    vec3 normal = vec3(-sourceNormal.x, sourceNormal.y, -sourceNormal.z);
    vec3 albedo = texture2D(uGroundColorMap, groundUv).rgb;
    float roughness = texture2D(uGroundRoughnessMap, groundUv).r;
    float surfaceRoughness = roughness;

    vec3 bakeChannels = min(texture2D(uLightMap, vSurfaceUv).rgb, vec3(1.0));
    bakeChannels.r *= bakeChannels.r;
    vec3 bakedLight = bakeChannels.r * uSkyColor * uEnvironmentStrength;
    bakedLight += mix(bakeChannels.g, bakeChannels.b, 0.34) * uLightColor * uHeroLight;

    vec3 light = bakedLight + homeEnvironmentIrradiance(normal) * mix(0.25, 1.0, bakeChannels.r);

    vec2 particleUv = vec2(vUv.x, vUv.y);
    vec3 particleLight = texture2D(uParticleLightMap, particleUv).rgb;
    float peak = max(particleLight.r, max(particleLight.g, particleLight.b));
    particleLight /= pow(1.0 + pow(peak / 2.5, 3.0), 1.0 / 3.0);
    light += particleLight * (1.0 - 0.3 * uHoverBoost);

    vec3 logoDelta = uLogoPos - vWorld;
    float logoDistanceSquared = dot(logoDelta, logoDelta);
    vec3 logoDir = logoDelta * inversesqrt(max(logoDistanceSquared, 0.0001));
    // An emissive area-like point source at the model centre, not a flat screen-space glow.
    float logoAttenuation = uLogoIntensity / (logoDistanceSquared + 1.0);
    float matteResponse = 1.0 - 0.18 * surfaceRoughness;
    float logoDiffuse = max(dot(normal, logoDir), 0.0) * matteResponse;
    vec3 color = albedo * light;
    color += albedo * logoDiffuse * uLightColor * logoAttenuation * uHeroLight;

    if (uCursorLampOn > 0.001) {
      vec3 cursorDelta = uCursorLamp - vWorld;
      float cursorDistance = length(cursorDelta);
      vec3 cursorDir = cursorDelta / max(cursorDistance, 0.0001);
      float radiusSquared = uCursorLampRadius * uCursorLampRadius;
      float attenuation = uCursorLampIntensity / pow(1.0 + cursorDistance * cursorDistance / radiusSquared, 2.0);
      float diffuse = max(dot(normal, cursorDir), 0.0) * matteResponse;
      color += albedo * diffuse * uCursorLampColor * attenuation * uCursorLampOn;
    }

    color = homeApplyAtmosphere(color, vWorld);
    // Keep real albedo and surface relief barely readable below the output black floor.
    // This neutral material floor adds no directional light; the cursor is the only night-time lamp.
    vec3 nightDetail = (vec3(0.018) + sqrt(max(albedo, vec3(0.0))) * 0.02) * (0.75 + normal.y * 0.25);
    color += nightDetail * uGroundReadability;
    float grain = texture2D(uBlueNoise, gl_FragCoord.xy / 256.0).r - 0.5;
    color += vec3(grain / 255.0);
    color *= uFade;
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

const simplexGradientNoise = /* glsl */ `
  vec3 mod289(vec3 x) { return x - floor(x / 289.0) * 289.0; }
  vec4 mod289(vec4 x) { return x - floor(x / 289.0) * 289.0; }
  vec4 permute(vec4 x) { return mod289((x * 34.0 + 1.0) * x); }
  vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - r * 0.85373472095314; }

  vec4 snoise(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    vec3 i = floor(v + dot(v, vec3(C.y)));
    vec3 x0 = v - i + dot(i, vec3(C.x));
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);
    vec3 x1 = x0 - i1 + C.x;
    vec3 x2 = x0 - i2 + C.y;
    vec3 x3 = x0 - 0.5;
    i = mod289(i);
    vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0))
      + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
    vec4 j = p - 49.0 * floor(p / 49.0);
    vec4 x_ = floor(j / 7.0);
    vec4 y_ = floor(j - 7.0 * x_);
    vec4 x = (x_ * 2.0 + 0.5) / 7.0 - 1.0;
    vec4 y = (y_ * 2.0 + 0.5) / 7.0 - 1.0;
    vec4 h = 1.0 - abs(x) - abs(y);
    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);
    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));
    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
    vec3 g0 = vec3(a0.xy, h.x);
    vec3 g1 = vec3(a0.zw, h.y);
    vec3 g2 = vec3(a1.xy, h.z);
    vec3 g3 = vec3(a1.zw, h.w);
    vec4 norm = taylorInvSqrt(vec4(dot(g0, g0), dot(g1, g1), dot(g2, g2), dot(g3, g3)));
    g0 *= norm.x;
    g1 *= norm.y;
    g2 *= norm.z;
    g3 *= norm.w;
    vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
    vec4 m2 = m * m;
    vec4 m3 = m2 * m;
    vec4 m4 = m2 * m2;
    vec3 grad = -6.0 * m3.x * x0 * dot(x0, g0) + m4.x * g0
      - 6.0 * m3.y * x1 * dot(x1, g1) + m4.y * g1
      - 6.0 * m3.z * x2 * dot(x2, g2) + m4.z * g2
      - 6.0 * m3.w * x3 * dot(x3, g3) + m4.w * g3;
    vec4 px = vec4(dot(x0, g0), dot(x1, g1), dot(x2, g2), dot(x3, g3));
    return 42.0 * vec4(grad, dot(m4, px));
  }

  vec3 curlNoise(vec3 p) {
    vec3 n0 = snoise(p).xyz;
    vec3 n1 = snoise(p + vec3(15.3, 13.1, 17.4)).xyz;
    return cross(n0, n1);
  }
`

export const particleSimulationVertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

/** Snapshot only on an interrupted return, keeping live position and velocity origins immutable during flight. */
export const particleEntrySnapshotFragmentShader = /* glsl */ `
  uniform sampler2D uSource;
  uniform float uOffsetZ;
  varying vec2 vUv;
  void main() {
    vec4 samplePosition = texture2D(uSource, vUv);
    samplePosition.z += uOffsetZ;
    gl_FragColor = samplePosition;
  }
`

export const homeLogoCollisionShader = /* glsl */ `
  uniform vec3 uLogoPosition;
  uniform float uLogoRadius;

  vec3 keepOutsideLogo(vec3 position) {
    vec3 delta = position - uLogoPosition;
    float distanceToLogo = length(delta);
    vec3 direction = distanceToLogo > 0.00001 ? delta / distanceToLogo : vec3(0.0, 0.0, 1.0);
    return uLogoPosition + direction * max(distanceToLogo, uLogoRadius + 0.002);
  }

  vec3 constrainLogoParticle(vec3 start, vec3 target) {
    start = keepOutsideLogo(start);
    vec3 delta = target - start;
    vec3 offset = start - uLogoPosition;
    float radius = uLogoRadius + 0.002;
    float a = dot(delta, delta);
    float b = dot(offset, delta);
    float c = dot(offset, offset) - radius * radius;
    float discriminant = b * b - a * c;
    if (a > 0.000001 && b < 0.0 && discriminant >= 0.0) {
      float entry = (-b - sqrt(discriminant)) / a;
      if (entry >= 0.0 && entry <= 1.0) {
        vec3 contact = start + delta * entry;
        vec3 normal = normalize(contact - uLogoPosition);
        vec3 remaining = delta * (1.0 - entry);
        remaining -= normal * min(dot(remaining, normal), 0.0);
        target = contact + remaining;
      }
    }
    return keepOutsideLogo(target);
  }
`

export const particleSimulationFragmentShader = /* glsl */ `
  precision highp float;

  uniform sampler2D uPositions1;
  uniform sampler2D uPositions2;
  uniform sampler2D uEntryOrigin;
  uniform sampler2D uEntryOriginPrevious;
  uniform float uEntryOriginDt;
  uniform float uEntryFromCurrent;
  uniform float uPreserveEntryVelocity;
  uniform sampler2D uTerrainSurfaceMap;
  uniform sampler2D uLifeSeeds;
  uniform vec3 uAttractor;
  uniform vec3 uRushCamera;
  uniform vec3 uEmitterPosition;
  uniform float uAttractorOn;
  uniform float uDeltaTime;
  uniform float uPreviousDeltaTime;
  uniform float uFrame;
  uniform float uTerrainOffsetZ;
  uniform float uTerrainOffsetDeltaZ;
  uniform float uGroundScroll;
  uniform float uCurlFrequency;
  uniform float uCurlAmplitude;
  uniform float uInertia;
  uniform float uAging;
  uniform float uRush;
  uniform float uAllowRespawn;
  uniform float uEntering;
  uniform float uEntryProgress;
  uniform float uEntryPreviousProgress;
  uniform float uEntryHistoryProgress;
  uniform float uEntrySeed;
  uniform mat4 uEntryCameraMatrix;
  uniform float uReset;
  uniform float uPointSpread;
  varying vec2 vUv;

  ${simplexGradientNoise}
  ${terrainShapeFunctions}
  ${homeLogoCollisionShader}

  float hash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  vec3 hash32(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yzz) * p3.zyx);
  }

  vec3 sphereRandom(float seed) {
    float y = hash21(gl_FragCoord.xy + vec2(seed, 3.7)) * 2.0 - 1.0;
    float radius = sqrt(hash21(gl_FragCoord.yx + vec2(seed, 19.1)));
    float angle = hash21(gl_FragCoord.xy + vec2(seed, 42.0)) * 6.28318530718;
    float planarRadius = sqrt(max(1.0 - y * y, 0.0));
    return vec3(planarRadius * cos(angle), y, planarRadius * sin(angle)) * radius;
  }

  vec4 respawn(float seed) {
    vec3 position = uEmitterPosition + sphereRandom(seed) * uPointSpread;
    vec2 localXZ = vec2(position.x, position.z - uTerrainOffsetZ);
    position.y = max(position.y, terrainHeightAt(localXZ) + 0.2);
    position = keepOutsideLogo(position);
    float initialAge = uReset > 0.5 ? texture2D(uLifeSeeds, vUv).r : 0.0;
    return vec4(position, initialAge);
  }

  void main() {
    vec4 data = texture2D(uPositions1, vUv);
    vec3 position = data.xyz;
    float age = data.w;
    bool entryHandoff = false;
    bool firstLanding = false;
    vec3 entryVelocity = vec3(0.0);

    if (uEntering > 0.5) {
      vec2 entrySeed = hash22(gl_FragCoord.xy + vec2(uEntrySeed, 17.7));
      vec4 life = texture2D(uLifeSeeds, vUv);
      // Camera local +Z is behind its lens. Do not seed the returning field near the logo.
      vec3 cameraBack = vec3((entrySeed * 2.0 - 1.0) * vec2(3.8, 2.6), 2.5 + hash21(gl_FragCoord.xy + uEntrySeed) * 5.0);
      vec3 entryStart = (uEntryCameraMatrix * vec4(cameraBack, 1.0)).xyz;
      vec4 origin = vec4(0.0);
      vec3 incomingVelocity = vec3(0.0);
      bool liveOrigin = false;
      if (uEntryFromCurrent > 0.5) {
        origin = texture2D(uEntryOrigin, vUv);
        liveOrigin = origin.w > 0.0 && origin.w < 1.0;
        if (liveOrigin) {
          entryStart = origin.xyz;
          incomingVelocity = (origin.xyz - texture2D(uEntryOriginPrevious, vUv).xyz) / max(uEntryOriginDt, 0.001);
        }
      }
      vec3 destination = uEmitterPosition + sphereRandom(uEntrySeed + 47.1) * uPointSpread;
      vec2 destinationXZ = vec2(destination.x, destination.z - uTerrainOffsetZ);
      destination.y = max(destination.y, terrainHeightAt(destinationXZ) + 0.2);
      destination = keepOutsideLogo(destination);
      vec2 flowSeed = vec2(hash21(gl_FragCoord.xy), hash21(gl_FragCoord.yx + 17.1));
      entryVelocity = (uAttractor - destination) * mix(0.52, 1.04, uAttractorOn) * (flowSeed.x + 0.5);
      entryVelocity += curlNoise(destination * uCurlFrequency) * uCurlAmplitude * (flowSeed.y + 0.5);
      vec3 logoNormal = normalize(destination - uLogoPosition);
      if (distance(destination, uLogoPosition) < uLogoRadius * 1.12) {
        entryVelocity -= logoNormal * min(dot(entryVelocity, logoNormal), 0.0);
      }

      if (uEntryProgress < life.a) {
        // Live particles must not wait at a new staging delay, stop, change age, or jump back behind the lens.
        // Only already-expired particles use the camera-back arrival, independently of their visible neighbours.
        float delay = liveOrigin ? 0.0 : life.b;
        float phase = clamp((uEntryProgress - delay) / (life.a - delay), 0.0, 1.0);
        float arrival = phase * phase * (3.0 - 2.0 * phase);
        // Hermite carries the caught flight's incoming tangent and the normal flow's terminal tangent.
        float incomingTangent = phase * (1.0 - phase) * (1.0 - phase);
        float tangent = phase * phase * (phase - 1.0);
        float flightDuration = 0.9 * (life.a - delay);
        vec3 bend = curlNoise(destination * uCurlFrequency) * uCurlAmplitude;
        float bendEnvelope = 16.0 * phase * phase * (1.0 - phase) * (1.0 - phase);
        position = mix(entryStart, destination, arrival) + incomingVelocity * flightDuration * incomingTangent
          + entryVelocity * flightDuration * tangent + bend * bendEnvelope;
        vec2 localXZ = vec2(position.x, position.z - uTerrainOffsetZ);
        position.y = max(position.y, terrainHeightAt(localXZ) + 0.04);
        position = uEntryProgress <= 0.0 ? keepOutsideLogo(position) : constrainLogoParticle(data.xyz, position);
        // Independent visible life phases; no shared birth flash or ordinary respawn during the guided flight.
        age = liveOrigin ? origin.w : 0.1 + life.r * 0.8;
        gl_FragColor = vec4(position, age);
        return;
      }
      // Advance the remaining flight even when a suspended frame spans the entire landing window.
      // This is the same trajectory's endpoint, never an ordinary respawn or a history replacement.
      firstLanding = uEntryPreviousProgress < life.a;
      if (firstLanding) {
        float remainingTime = 0.9 * max(0.0, uEntryProgress - life.a);
        position = destination - entryVelocity * max(0.0, uDeltaTime - remainingTime);
      }
      // The Verlet pair must contain two free-flow samples before it can infer outgoing velocity again.
      entryHandoff = uEntryHistoryProgress < life.a;
    }

    bool allowRespawn = uAllowRespawn > 0.5 && uRush < 0.001;
    if (uReset > 0.5 || uFrame < 1.0 || (age > 1.0 && allowRespawn)) {
      gl_FragColor = respawn(hash21(gl_FragCoord.xy + vec2(uFrame, 13.7)));
      return;
    }

    if (!firstLanding) position.z += uTerrainOffsetDeltaZ;
    vec3 previous = texture2D(uPositions2, vUv).xyz;
    previous.z += uTerrainOffsetDeltaZ;
    vec3 velocity = position - previous;
    if (dot(velocity, velocity) > 0.1) velocity = vec3(0.0);
    velocity *= uDeltaTime / max(uPreviousDeltaTime, 0.001);
    if (uPreserveEntryVelocity > 0.5 && uEntryFromCurrent > 0.5) {
      vec4 origin = texture2D(uEntryOrigin, vUv);
      if (origin.w > 0.0 && origin.w < 1.0) {
        velocity = (origin.xyz - texture2D(uEntryOriginPrevious, vUv).xyz) * uDeltaTime / max(uEntryOriginDt, 0.001);
      }
    }
    // Do not mistake a flight displacement for an invalid Verlet impulse and restart from rest.
    if (entryHandoff) velocity = entryVelocity * uDeltaTime;

    vec2 seed = vec2(hash21(gl_FragCoord.xy), hash21(gl_FragCoord.yx + 17.1));
    vec3 cursorDelta = uAttractor - position;
    vec3 impulse = cursorDelta * mix(0.52, 1.04, uAttractorOn) * (seed.x + 0.5) * (1.0 - uRush);
    impulse += curlNoise(position * uCurlFrequency) * uCurlAmplitude * (seed.y + 0.5);
    velocity = mix(impulse * uDeltaTime, velocity, pow(uInertia, uDeltaTime * 60.0));

    vec3 logoDelta = position - uLogoPosition;
    float logoDistance = length(logoDelta);
    velocity += normalize(logoDelta + vec3(0.0001)) * (1.0 - smoothstep(uLogoRadius, uLogoRadius * 1.12, logoDistance)) * 0.72 * uDeltaTime;

    // Reference rush: a direction past the camera, not a focus point or a synthetic wobble.
    if (uRush > 0.001) {
      vec2 rushSeed = hash22(gl_FragCoord.xy);
      vec3 axis = uRushCamera - uLogoPosition;
      axis /= length(axis) + 0.001;
      vec3 fromCenter = logoDelta / (logoDistance + 0.001);
      vec3 randomDirection = hash32(gl_FragCoord.xy + 31.7) * 2.0 - 1.0;
      randomDirection /= length(randomDirection) + 0.001;
      vec3 rushDir = axis * (0.8 + rushSeed.y * 1.4) + fromCenter * 0.6 + randomDirection * 0.9;
      rushDir /= length(rushDir) + 0.001;
      velocity += rushDir * uRush * (rushSeed.x * 1.3 + 0.25) * uDeltaTime * 30.0;
    }

    vec3 start = position;
    position += velocity;
    if (uRush > 0.5) {
      vec3 fromPivot = position - uEmitterPosition;
      float distanceFromPivot = length(fromPivot);
      float maxDistance = uPointSpread * 4.0;
      if (distanceFromPivot > maxDistance) position = uEmitterPosition + fromPivot * (maxDistance / distanceFromPivot);
    }
    float lifeRate = texture2D(uLifeSeeds, vUv).g;
    age += uAging * lifeRate * uDeltaTime * (1.0 - uRush);

    vec2 localXZ = vec2(position.x, position.z - uTerrainOffsetZ);
    position.y = max(position.y, terrainHeightAt(localXZ) + 0.04);
    position = constrainLogoParticle(start, position);
    if (allowRespawn && (length(localXZ) > 24.0 || abs(position.y) > 18.0)) {
      gl_FragColor = respawn(seed.x);
      return;
    }

    gl_FragColor = vec4(position, age);
  }
`

export const particleRenderVertexShader = /* glsl */ `
  attribute vec2 aParticleUv;
  attribute float aTrail;

  uniform sampler2D uHistory0;
  uniform sampler2D uHistory1;
  uniform sampler2D uHistory2;
  uniform mat4 uViewProjection0;
  uniform mat4 uViewProjection1;
  uniform mat4 uViewProjection2;
  uniform float uScreenHeight;
  uniform float uTrailSpan;
  uniform float uPointSize;
  uniform float uFade;
  uniform float uEntryNearFade;
  uniform sampler2D uEntryOrigin;
  uniform float uEntryFromCurrent;
  uniform vec3 uColor0;
  uniform vec3 uColor1;

  varying vec3 vColor;
  varying float vOpacity;

  ${homeLogoCollisionShader}

  vec4 historyAt(vec2 uv, float index) {
    if (index < 0.5) return texture2D(uHistory0, uv);
    if (index < 1.5) return texture2D(uHistory1, uv);
    return texture2D(uHistory2, uv);
  }

  vec4 projectHistory(vec3 position, float index) {
    if (index < 0.5) return uViewProjection0 * vec4(position, 1.0);
    if (index < 1.5) return uViewProjection1 * vec4(position, 1.0);
    return uViewProjection2 * vec4(position, 1.0);
  }

  void main() {
    float historyIndex = aTrail * uTrailSpan;
    float lowerIndex = floor(historyIndex);
    vec4 older = historyAt(aParticleUv, lowerIndex);
    vec4 newer = historyAt(aParticleUv, min(2.0, lowerIndex + 1.0));
    vec4 particle = mix(older, newer, fract(historyIndex));
    vec4 head = texture2D(uHistory0, aParticleUv);

    float ageGap = abs(head.w - particle.w);
    vec3 worldPosition = keepOutsideLogo(particle.xyz);
    vec4 clipPosition = mix(projectHistory(older.xyz, lowerIndex), projectHistory(newer.xyz, lowerIndex + 1.0), fract(historyIndex));
    // Preserve the reference camera-motion trail, then keep its interpolated centre outside the air wall.
    clipPosition += projectionMatrix * viewMatrix * vec4(worldPosition - particle.xyz, 0.0);

    // Equivalent to the reference's reversed smoothstep, expressed with defined GLSL edges.
    float size = (1.0 - smoothstep(0.4, 0.5, abs(head.w - 0.5))) * aParticleUv.x;
    if (ageGap > 0.18 || size <= 0.0 || clipPosition.w <= 0.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vOpacity = 0.0;
      vColor = vec3(0.0);
      return;
    }

    gl_PointSize = size * uPointSize * uScreenHeight / clipPosition.w;
    gl_Position = clipPosition;
    vColor = mix(uColor0, uColor1, aParticleUv.y * aParticleUv.y);
    // Only arriving particles soften at the near plane; keep the approved outward flare unchanged.
    float nearFade = uEntryNearFade;
    if (uEntryFromCurrent > 0.5 && nearFade > 0.0) {
      float originAge = texture2D(uEntryOrigin, aParticleUv).w;
      if (originAge > 0.0 && originAge < 1.0) nearFade = 0.0;
    }
    vOpacity = uFade * mix(1.0, smoothstep(0.8, 2.4, clipPosition.w), nearFade);
  }
`

export const particleRenderFragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying float vOpacity;
  uniform float uBrightness;
  uniform float uHardness;

  void main() {
    float radius = length(gl_PointCoord.xy * 2.0 - 1.0);
    float derivative = length(vec2(dFdx(radius), dFdy(radius)));
    float alpha = 1.0 - smoothstep(min(1.0 - derivative, uHardness), 1.0, radius);
    gl_FragColor = vec4(vColor * uBrightness, 1.0) * (alpha * vOpacity);
  }
`

export const particleLightVertexShader = /* glsl */ `
  attribute vec2 aParticleUv;
  uniform sampler2D uPositions;
  uniform sampler2D uTerrainSurfaceMap;
  uniform float uTerrainOffsetZ;
  uniform float uGroundScroll;
  uniform float uPointSize;
  uniform float uResolution;
  uniform vec3 uColor0;
  uniform vec3 uColor1;
  varying vec3 vColor;
  varying vec3 vParticlePosition;
  varying float vRadius;

  ${terrainShapeFunctions}

  void main() {
    vec4 data = texture2D(uPositions, aParticleUv);
    vec2 localXZ = vec2(data.x, data.z - uTerrainOffsetZ);
    vParticlePosition = vec3(-localXZ.x, data.y, -localXZ.y);
    float size = (1.0 - smoothstep(0.4, 0.5, abs(data.w - 0.5))) * aParticleUv.x;
    vRadius = size * uPointSize * 20.0;
    vec2 uv = vParticlePosition.xz / 40.0 + 0.5;
    gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
    gl_PointSize = max(1.0, vRadius * uResolution / 20.0);
    vColor = mix(uColor0, uColor1, aParticleUv.y * aParticleUv.y);
  }
`

export const particleLightFragmentShader = /* glsl */ `
  precision highp float;
  uniform float uResolution;
  uniform float uBrightness;
  varying vec3 vColor;
  varying vec3 vParticlePosition;
  varying float vRadius;
  uniform sampler2D uTerrainSurfaceMap;
  uniform float uGroundScroll;

  ${groundNormalFunctions}

  void main() {
    if (vRadius <= 0.001) discard;
    vec2 uv = gl_FragCoord.xy / uResolution;
    vec2 localXZ = (uv - 0.5) * 40.0;
    vec4 normalHeight = texture2D(uTerrainSurfaceMap, uv + vec2(0.0, uGroundScroll));
    vec3 normal = groundNormalAt(normalHeight.xyz, (uv + vec2(0.0, uGroundScroll)) * 4.0);
    vec3 surface = vec3(localXZ.x, normalHeight.w, localXZ.y);
    vec3 delta = surface - vParticlePosition;
    float dist = length(delta);
    if (dist > vRadius) discard;
    float brightness = pow(1.0 - min(dist / vRadius, 1.0), 4.0);
    vec3 lightDirection = normalize(vParticlePosition - surface + vec3(0.0, 0.001, 0.0));
    float diffuse = max(0.0, dot(normal, lightDirection));
    brightness *= diffuse * uBrightness;
    gl_FragColor = vec4(vColor, 1.0) * brightness;
  }
`
