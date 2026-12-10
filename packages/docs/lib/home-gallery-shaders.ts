import type { Texture } from 'three'

import { HOME_GALLERY_CLOTH, HOME_GALLERY_DEFORMATION } from './home-gallery-deformation'
import { HOME_GALLERY_TEMPLATE_CORNER_RADIUS, HOME_GALLERY_TEMPLATE_WIDTH } from './home-gallery-presentation'

/**
 * 本地参考首页的图像 GLSL，保留原始 stretch / cloth / flare / flow / oil / carpet 算法。
 * 使用 RawShaderMaterial({ glslVersion: GLSL3, transparent: true, premultipliedAlpha: true,
 * depthTest: false, depthWrite: false, side: DoubleSide, forceSinglePass: true, toneMapped: false })。
 * uv 来自可共享的 PlaneGeometry(1, 1, 24, 48)，或 createHomeGalleryPlaneData。
 * 位置由 uRect（CSS px、左上原点）与 uViewport 映射到正交裁剪空间；相机无需承担透视。
 * shader 不使用 model/view/projectionMatrix；Mesh 应设 frustumCulled=false，并以 renderOrder 排序。
 * uCanvasH 默认为 viewportHeight，uOverscan 默认为 0；overscan 时 canvas 总高=二者的 H+2O。
 *
 * 颜色约定：原始 fragment 在显示编码的 RGB 上做油膜/乘法阴影，然后输出预乘 alpha。
 * CanvasTexture 与 poster 均须 colorSpace=NoColorSpace、premultiplyAlpha=false，普通 Canvas flipY=true。
 * 不加入 tonemapping/colorspace/premultiplied_alpha chunks，不再编码 sRGB 或再次预乘。
 * Three.js 的 SRGBColorSpace 纹理会在采样前被硬件线性化，不能直接用于此保真分支。
 * 若父 renderer 带后期处理，须把这一层放在最终输出之后，或显式保持同样的显示编码合成。
 * uCloth 则是数据纹理：Float32Array → RGBA16F、FloatType、NoColorSpace、flipY=false。
 */
export const homeGalleryVertexShader = /* glsl */ `precision highp float;
precision highp int;
in vec2 uv;
uniform vec4 uRect; // left, top, width, height in CSS px (viewport space, y down)
uniform vec2 uViewport;
uniform float uCanvasH;     // px the canvas spans (minus overscan); may exceed uViewport.y (touch)
uniform float uOverscan;    // scroll-attached canvas (touch): px of canvas above/below the viewport
uniform float uStretch; // signed: > 0 scrolling down (content moving up)
uniform float uBow;
uniform float uPinch;
uniform float uTime;
uniform float uFlare;
uniform float uZone;
uniform float uPullBand;   // the pull past the end of a case (setPull): the lower screen joins the band
uniform float uCurve;
uniform float uWave;
uniform sampler2D uCloth;   // x/y/z displacement per cloth node, in image heights
uniform float uClothOn;
uniform vec2 uClothGrid;    // cols, rows
uniform float uClothPersp;
uniform vec2 uCursor;       // CSS px
uniform float uActivity;    // |scroll speed|, 0..1 (the smoothed follower)
uniform float uFlareSlow;   // flare multiplier at rest / slow scroll
uniform float uFlareFast;   // flare multiplier at full speed
uniform float uFlow;        // flow amplitude at full speed, \xd7 image height
uniform float uFlowWaves;   // waves across the image height
uniform float uFlowPhase;   // advances with the scroll distance
uniform float uFlowShade;
uniform float uEffects;     // stretch / flare / flow strength (a morph: 0, coming back after it)
uniform float uClothAmt;    // cloth strength (likewise)
uniform vec3 uRipple;       // a landing ripple (ScrollStretch.ripple): front (0 top … 1 bottom), strength, width
// a morph to a full-screen case (ItemMorph): four corners (px) at the end, the ripple
uniform float uMorph;
uniform vec4 uQuadA;        // top-left x, y, top-right x, y
uniform vec4 uQuadB;        // bottom-right x, y, bottom-left x, y
uniform float uMorphWave;
uniform float uMorphPhase;
// …along the carpet's path (ItemMorph.path): a U in the (y, z) plane — down a back wall, a bend,
// along the floor toward the viewer, a bend, up a near wall
uniform vec4 uPathA;       // start y (the image's bottom edge), back wall length, bend radius, floor length
uniform vec4 uPathB;        // travel of the leading edge, sheet length, centre x, width
uniform vec4 uPathC;        // vanishing point x, y, perspective distance, blend to the corners
uniform float uPathTurn;    // how far the rows pulled into the panel have turned over (their back to the viewer)
out vec2 vUv;
out float vZone;
out float vScreenX;
out float vShade;
out float vFlowShade;
out float vFacing;

vec3 cloth(vec2 at) {
  return texture(uCloth, (at * (uClothGrid - 1.0) + 0.5) / uClothGrid).xyz;
}

// The carpet's path at arc length a (px from where it starts; < 0 = above that, on the back
// wall): position (y, z) and the direction it runs (ty, tz) — z toward the viewer, y down
vec4 carpetPath(float a) {
  float y0 = uPathA.x;
  float wall = uPathA.y;
  float r = uPathA.z;
  float floorLength = uPathA.w;
  float bend = 1.5707963 * r;
  if (a <= wall) {
    return vec4(y0 + a, 0.0, 1.0, 0.0);
  }
  a -= wall;
  float yb = y0 + wall;
  if (a <= bend) {
    float t = a / r;
    return vec4(yb + r * sin(t), r - r * cos(t), cos(t), sin(t));
  }
  a -= bend;
  float yf = yb + r;
  if (a <= floorLength) {
    return vec4(yf, r + a, 0.0, 1.0);
  }
  a -= floorLength;
  float zf = r + floorLength;
  if (a <= bend) {
    float t = a / r;
    return vec4(yf - r + r * cos(t), zf + r * sin(t), -sin(t), cos(t));
  }
  a -= bend;
  return vec4(yf - r - a, zf + r, -1.0, 0.0);
}

void main() {
  vUv = uv;
  float yTop = 1.0 - uv.y;
  float s = abs(uStretch) * uEffects;
  float dir = uStretch < 0.0 ? -1.0 : 1.0;
  // 0 at the LEADING edge (the one moving first), 1 at the trailing edge: the image stays
  // pinned where it leads and its tail lags behind, like an elastic sheet being pulled
  float trail = uStretch < 0.0 ? 1.0 - yTop : yTop;
  float px = uRect.x + uv.x * uRect.z;
  float py = uRect.y + yTop * uRect.w;

  // Cloth, in the image's own frame BEFORE stretch/flare: in-plane drag, then depth as
  // perspective (a lift toward the viewer enlarges the surface around the image centre)
  vShade = 0.0;
  if (uClothOn > 0.5) {
    vec3 d = cloth(uv) * uClothAmt;
    px += d.x * uRect.w;
    py -= d.y * uRect.w;
    vec2 c = uRect.xy + uRect.zw * 0.5;
    float grow = 1.0 + d.z * uClothPersp;
    px = c.x + (px - c.x) * grow;
    py = c.y + (py - c.y) * grow;
    // Fold normal (x right, y up) from the depth slope between neighbouring nodes
    vec2 node = 1.0 / (uClothGrid - 1.0);
    float aspect = uRect.z / uRect.w;
    float sx = (cloth(uv + vec2(node.x, 0.0)).z - cloth(uv - vec2(node.x, 0.0)).z) / (2.0 * node.x * aspect);
    float sy = (cloth(uv + vec2(0.0, node.y)).z - cloth(uv - vec2(0.0, node.y)).z) / (2.0 * node.y);
    vec3 n = normalize(vec3(-sx, -sy, 1.0));
    // Lit from the cursor, a little above the surface: 0 on a flat surface, \xb1 on the folds
    vec3 l = normalize(vec3(uCursor.x - px, py - uCursor.y, uRect.w * 0.6));
    vShade = (dot(n, l) - l.z) * uClothAmt;
  }
  // A landing ripple: ONE soft swell flowing up over the image and out at the top — no
  // simulation, so nothing reflects off the edges; the rows it passes widen a little and lift
  // (perspective), its front catches the light, its back falls into shade
  if (uRipple.y > 0.0) {
    float dy = (yTop - uRipple.x) / uRipple.z;
    float bump = exp(-dy * dy) * uRipple.y;
    float cx = uRect.x + uRect.z * 0.5;
    px = cx + (px - cx) * (1.0 + bump);
    py -= bump * uRect.w * 0.35;
    vShade += dy * exp(-dy * dy) * uRipple.y * 3.0;
  }
  // uniform stretch + a bow: the middle of the tail lags more than its corners
  py += dir * s * uRect.w * trail * (1.0 + uBow * sin(uv.x * 3.14159265));
  // the tail narrows slightly, so the stretch reads as elastic rather than a plain scale
  px += (0.5 - uv.x) * uRect.z * uPinch * s * trail * trail;

  // Entry flare, from where this vertex is ON SCREEN: 0 at the top of the bottom band, 1 at the
  // viewport's bottom edge (and below). Smoothstep then a power: the flare stays low and
  // blooms out near the edge, so the sides curve like a bell instead of forming a wedge.
  float f = py / uViewport.y;
  float z = clamp((f - (1.0 - uZone)) / max(uZone, 0.001), 0.0, 1.0);
  float zone = pow(z * z * (3.0 - 2.0 * z), uCurve);
  // pulling on past the end of a case: the lower part of the screen joins the band with the pull,
  // wherever the band itself is — the last image sits high there (flare, flow and oil all follow)
  zone = max(zone, uPullBand * smoothstep(0.0, 0.8, f));

  // Flow: while in the band, a soft wave travels UP through the image — fabric rippling as it
  // is pulled — with amplitude from the scroll SPEED and motion from the scroll DISTANCE (it
  // moves when you move, fades when you stop). Its slope shades the crests/troughs as folds.
  vFlowShade = 0.0;
  if (uFlow > 0.0 && zone > 0.001) {
    float strength = uActivity * zone * uEffects;
    float arg = yTop * uFlowWaves * 6.2831 + uFlowPhase;
    py += uFlow * strength * uRect.w * sin(arg);
    px += uFlow * 0.35 * strength * uRect.w * sin(arg * 0.7 + uv.x * 3.1416 + uFlowPhase * 0.3);
    vFlowShade = uFlowShade * strength * cos(arg);
  }

  // slow ripple travelling down the flare, a little out of phase left vs right
  float organic = 1.0 + uWave * sin(f * 6.0 - uTime * 0.8 + (uv.x - 0.5) * 2.2);
  // Curve follows the scroll speed: subtle when slow, full on a flick, relaxing as it settles
  float flareNow = uFlare * mix(uFlareSlow, uFlareFast, uActivity);
  px += (uv.x - 0.5) * uRect.z * flareNow * zone * organic * uEffects;

  // The morph: the carpet — its back (vFacing < 0) the case colour — with a ripple travelling
  // along it, blending into the four corners (bilinear) at the end
  vFacing = 1.0;
  if (uMorph > 0.5) {
    // The carpet: each row sits on the path at its own distance behind the leading (bottom)
    // edge, so the sheet bends through the U; perspective from a camera above the floor. Its
    // front faces the viewer on the back wall, up on the floor, AWAY on the near wall — there
    // its back (the case colour) shows. At the end it blends into the corners (the panel).
    vec4 at = carpetPath(uPathB.x - (1.0 - yTop) * uPathB.y);
    vec2 normal = vec2(-at.w, at.z);
    vec3 p3 = vec3(uPathB.z + (uv.x - 0.5) * uPathB.w, at.x, at.y);
    float ripple = uMorphWave * sin(yTop * 6.2831853 + uMorphPhase) * (0.65 + 0.35 * sin(uv.x * 3.1415927));
    p3.yz += normal * ripple;
    vec2 view = vec2(uPathC.y - p3.y, uPathC.z - p3.z);
    float facing = dot(normal, view) / max(length(view), 1.0);
    // (no light on it — a shading of the bends / floor read as a hard shadow, Joris 2026-10-27)
    vShade = 0.0;
    // the landing ripple already runs on the way back (Joris: "much earlier, one whole with the
    // transition") — the same swell as on the flat image below, before the projection: on the
    // back wall (where the carpet lands, k = 1) it is exactly that one, no step at the hand-over
    if (uRipple.y > 0.0) {
      float dy = (yTop - uRipple.x) / uRipple.z;
      float bump = exp(-dy * dy) * uRipple.y;
      p3.x = uPathB.z + (p3.x - uPathB.z) * (1.0 + bump);
      p3.y -= bump * uPathB.y * 0.35;
      vShade = dy * bump * 3.0;
    }
    float k = uPathC.z / max(uPathC.z - p3.z, 200.0);
    vec2 onPath = uPathC.xy + (p3.xy - uPathC.xy) * k;
    vec2 topEdge = mix(uQuadA.xy, uQuadA.zw, uv.x);
    vec2 bottomEdge = mix(uQuadB.zw, uQuadB.xy, uv.x);
    vec2 onCorners = mix(topEdge, bottomEdge, yTop);
    vec2 p = mix(onPath, onCorners, uPathC.w);
    px = p.x;
    py = p.y;
    // pulled into the panel's plane, a row turns with it: its back toward the viewer (the part
    // still lying on the floor showed its front — the image — into the panel). Each row flips
    // where the turn passes its own facing — a turn over, never a fade (the image side is never
    // dimmed, Joris 2026-10-27)
    vFacing = mix(facing, -1.0, max(uPathC.w, uPathTurn));
  }

  // (the oil with the other effects: off on a morph, coming back after it)
  vZone = zone * uEffects;
  vScreenX = px / uViewport.x;
  // (fixed canvas: uOverscan 0 → the viewport; touch: the canvas spans viewport \xb1 overscan)
  float cy = (py + uOverscan) / (uCanvasH + 2.0 * uOverscan);
  gl_Position = vec4(px / uViewport.x * 2.0 - 1.0, 1.0 - cy * 2.0, 0.0, 1.0);
}`

export const homeGalleryFragmentShader = /* glsl */ `precision highp float;
precision highp int;
uniform sampler2D uTex;
uniform sampler2D uPoster;  // a video's fallback image (images: their own texture, unused)
uniform float uPosterMix;   // 0 = video frames … 1 = fallback image
uniform vec2 uScale;
uniform vec2 uOffset;
uniform float uTime;
uniform float uOil;
uniform float uClothShade;
uniform float uAlpha;
uniform float uMorph;       // a morph to a full-screen case (ItemMorph)
uniform vec3 uCaseColor;
uniform vec3 uMorphRound;   // its size (px, from its corners) and corner radius (px)
// video control, drawn IN the image (VideoControl state): in frame px from the bottom-left
uniform vec4 uCtrl;     // visible, ring scale, progress, play
uniform vec3 uBars;     // bar0, bar1 (scaleY), anchored at top (1) / bottom (0)
uniform vec2 uFrame;    // frame size
uniform vec3 uRing;     // centre x, centre y, radius (to the stroke centre)
uniform vec4 uCtrlPull; // the magnetic pull (controlPull): the disc's x, y + the icon's on top of it
// the site's glass (CSS --glass-bg / --glass-blur / --glass-outline, readGlass): colour + alpha,
// blur radius (px), outline alpha — the ring's track is the glass's outline
uniform vec4 uGlass;
uniform float uGlassBlur;
uniform float uGlassOutline;
uniform vec4 uGlassHover;         // …hovered (--glass-bg-hover, --glass-outline-hover)
uniform float uGlassOutlineHover;
// "View case", drawn IN the image like the control (ImagePill), frame px, y up:
uniform vec4 uPill;       // shown, hover (the glass's colours), spotlight, the glass's scale
uniform vec4 uPillBox;    // the glass: centre x, y, half width, half height (a full capsule)
uniform vec4 uPillText;   // the copy's box: left, bottom, width, height
uniform vec2 uPillSpot;   // the spotlight's centre
uniform float uPillTurn;  // the click jump's turn (radians, clockwise on screen) about the glass's centre
uniform sampler2D uPillLabel; // the copy, white (alpha)
in vec2 vUv;
in float vZone;
in float vScreenX;
in float vShade;
in float vFlowShade;
in float vFacing;
out vec4 fragColor;

float wave(float x, float t) {
  return sin(x * 4.2 + t * 1.3) * 0.55 + sin(x * 9.7 - t * 2.0) * 0.3 + sin(x * 17.0 + t * 0.7) * 0.15;
}

// Coverage of the control at p (frame px, y up): ring (track = the glass's outline, progress arc from 12 o'clock,
// clockwise), pause bars, play triangle — all scaled with the ring, anti-aliased with fwidth so it
// stays crisp however the image is stretched or folded.
float bar(vec2 d, float cx, float s, float fromTop, float aa) {
  if (s < 0.002) {
    return 0.0;
  }
  float h = 12.0 * s;
  float cy = fromTop > 0.5 ? 6.0 - h * 0.5 : -6.0 + h * 0.5;
  vec2 q = abs(d - vec2(cx, cy)) - vec2(1.0, h * 0.5);
  float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  return 1.0 - smoothstep(-aa, aa, sd);
}

float control(vec2 p) {
  vec2 d = (p - uRing.xy - uCtrlPull.xy) / uCtrl.y;
  vec2 di = d - uCtrlPull.zw / uCtrl.y; // the icon: pulled a little further than the disc
  float aa = max(fwidth(d.x), fwidth(d.y)) * 0.75 + 1e-4;
  float r = length(d);
  float ring = 1.0 - smoothstep(0.75 - aa, 0.75 + aa, abs(r - uRing.z));
  float angle = atan(d.x, d.y);
  float along = (angle < 0.0 ? angle + 6.2831853 : angle) / 6.2831853;
  float done = 1.0 - smoothstep(uCtrl.z - aa / max(uRing.z * 6.2831853, 1.0), uCtrl.z, along);
  float cover = ring * mix(uGlassOutline, 1.0, done);
  cover = max(cover, bar(di, -3.0, uBars.x, uBars.z, aa));
  cover = max(cover, bar(di, 3.0, uBars.y, uBars.z, aa));
  if (uCtrl.w > 0.002) {
    // play triangle (11\xd713, optically nudged right), scaling in from 60%
    vec2 t = (di - vec2(1.0, 0.0)) / mix(0.6, 1.0, uCtrl.w);
    float e1 = -5.5 - t.x;
    float e2 = dot(t - vec2(-5.5, 6.5), normalize(vec2(6.5, 11.0)));
    float e3 = dot(t - vec2(-5.5, -6.5), normalize(vec2(6.5, -11.0)));
    float sd = max(e1, max(e2, e3));
    cover = max(cover, (1.0 - smoothstep(-aa, aa, sd)) * uCtrl.w);
  }
  return cover * uCtrl.x;
}

vec3 hueShift(vec3 c, float h) {
  const vec3 k = vec3(0.57735);
  float cosA = cos(h);
  float sinA = sin(h);
  return c * cosA + cross(k, c) * sinA + k * dot(k, c) * (1.0 - cosA);
}

// the image (or the video with its fallback mixed in) at q, with explicit gradients: these lookups also run
// in a loop inside a branch, where implicit derivatives are undefined (checker fringes)
vec4 sampleImage(vec2 q, vec2 gx, vec2 gy) {
  vec4 c = textureGrad(uTex, q, gx, gy);
  if (uPosterMix > 0.001) {
    c = mix(c, textureGrad(uPoster, q, gx, gy), uPosterMix);
  }
  return c;
}

// the image blurred around uv (like backdrop-filter: --glass-blur) — under the glass
vec3 glassBlur(vec2 uv, vec2 gx, vec2 gy) {
  vec3 blurred = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    float a = float(i) * 2.3999632;
    vec2 o = vec2(cos(a), sin(a)) * uGlassBlur * sqrt((float(i) + 0.5) / 16.0);
    blurred += sampleImage(uv + o / uFrame * uScale, gx, gy).rgb;
  }
  return blurred / 16.0;
}

void main() {
  vec2 uv = (vUv - 0.5) * uScale + 0.5 + uOffset;
  vec2 gx = dFdx(uv);
  vec2 gy = dFdy(uv);
  vec4 media = sampleImage(uv, gx, gy);
  vec3 color = media.rgb;

  // Oil — the same thin-film colour cycle + hue drift as the fullscreen transition's zone,
  // living only in the entry band (strongest at the bottom edge, gone at the band's top)
  if (uOil > 0.0 && vZone > 0.001) {
    float ripple = wave(vScreenX * 1.6 + 0.7, uTime * 1.3);
    float oilT = vZone * 1.4 + ripple * 0.35 + uTime * 0.08;
    vec3 irid = 0.5 + 0.5 * cos(6.2831 * (oilT + vec3(0.0, 0.33, 0.67)));
    float oil = vZone * uOil;
    color = hueShift(color, oil * 0.7 * sin(oilT * 2.0));
    color = mix(color, color * (0.7 + 0.6 * irid) + irid * 0.03, oil);
  }
  // Cloth folds catch and lose the cursor light (multiplicative — an additive lift greys it)
  color *= clamp(1.0 + vShade * uClothShade + vFlowShade, 0.55, 1.45);
  // the control sits on a disc of the site's glass (Joris 2026-10-20: the inverted ring clashed with the image):
  // the image blurred underneath (like backdrop-filter, --glass-blur) under the glass colour (--glass-bg), the
  // icon white — the same glass as every pill (the art director's round, 2026-10-27)
  if (uCtrl.x > 0.002) {
    vec2 p = vUv * uFrame;
    vec2 d = (p - uRing.xy - uCtrlPull.xy) / uCtrl.y;
    float aa = max(fwidth(d.x), fwidth(d.y)) * 0.75 + 1e-4;
    // ends under the middle of the ring's 1.5px stroke, its soft edge hidden by the stroke (Joris 2026-10-22:
    // at ring + 1.5 a thin grey line showed outside the ring)
    float discR = uRing.z;
    float disc = (1.0 - smoothstep(discR - aa, discR + aa, length(d))) * uCtrl.x;
    if (disc > 0.001) {
      color = mix(color, mix(glassBlur(uv, gx, gy), uGlass.rgb, uGlass.a), disc);
    }
    color = mix(color, vec3(1.0), control(p));
  }
  // "View case": the glass-button look (the glass-button mixins) — the blurred image under the
  // glass colour, the 1px outline inside its edge, the spotlight (90px, 14% white) and the copy;
  // the glass scales about its centre on hover, the copy does not
  if (uPill.x > 0.002) {
    vec2 p = vUv * uFrame;
    // turned with the jump: sample the pill's own space (clockwise on screen = negative in y up)
    vec2 r = p - uPillBox.xy;
    float cs = cos(uPillTurn), sn = sin(uPillTurn);
    p = uPillBox.xy + vec2(cs * r.x - sn * r.y, sn * r.x + cs * r.y);
    float aa = max(fwidth(p.x), fwidth(p.y)) * 0.75 + 1e-4;
    float radius = uPillBox.w;
    vec2 e = abs((p - uPillBox.xy) / uPill.w) - vec2(uPillBox.z - radius, 0.0);
    float sd = (length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - radius) * uPill.w;
    float body = 1.0 - smoothstep(-aa, aa, sd);
    if (body > 0.001) {
      vec4 glass = mix(uGlass, uGlassHover, uPill.y);
      color = mix(color, mix(glassBlur(uv, gx, gy), glass.rgb, glass.a), body * uPill.x);
      float outline = clamp(body - (1.0 - smoothstep(-aa, aa, sd + 1.0)), 0.0, 1.0);
      color = mix(color, vec3(1.0), outline * mix(uGlassOutline, uGlassOutlineHover, uPill.y) * uPill.x);
      float spot = 0.08 * max(0.0, 1.0 - length(p - uPillSpot) / 90.0) * uPill.z; // (= the CSS spotlight)
      color = mix(color, vec3(1.0), spot * body * uPill.x);
    }
    vec2 t = (p - uPillText.xy) / uPillText.zw;
    if (t.x >= 0.0 && t.y >= 0.0 && t.x <= 1.0 && t.y <= 1.0) {
      color = mix(color, vec3(1.0), textureLod(uPillLabel, t, 0.0).a * uPill.x);
    }
  }
  float alpha = uAlpha * media.a;
  if (uMorph > 0.5) {
    // turned over, its back IS the case colour (lit by the lift)
    if (vFacing < 0.0) {
      color = uCaseColor * (1.0 + vShade * 0.6);
      media.a = 1.0;
      alpha = uAlpha;
    }
    // rounded corners (the panel's): only inside the corner boxes — the straight edges stay
    // the geometry's own
    float radius = uMorphRound.z;
    vec2 q = abs((vUv - 0.5) * uMorphRound.xy) - (uMorphRound.xy * 0.5 - radius);
    if (radius > 0.0 && q.x > 0.0 && q.y > 0.0) {
      float d = length(q) - radius;
      float aa = max(fwidth(d), 0.0001);
      alpha *= 1.0 - smoothstep(-aa, aa, d);
    }
  } else {
    // Match DefaultLayout's 5rem radius at its native 1440px width; keep the frame clip
    // in UV-space so the scrolling texture and cloth deformation cannot reveal square corners.
    float frameRadius = uFrame.x * (${HOME_GALLERY_TEMPLATE_CORNER_RADIUS}.0 / ${HOME_GALLERY_TEMPLATE_WIDTH}.0);
    vec2 framePoint = vUv * uFrame;
    vec2 frameQ = abs(framePoint - uFrame * 0.5) - (uFrame * 0.5 - vec2(frameRadius));
    float frameDistance = length(max(frameQ, 0.0)) + min(max(frameQ.x, frameQ.y), 0.0) - frameRadius;
    float frameAa = max(fwidth(frameDistance), 0.0001);
    float frameCoverage = 1.0 - smoothstep(-frameAa, frameAa, frameDistance);
    alpha *= frameCoverage;
  }
  fragColor = vec4(color * alpha, alpha);
}`

function uniform(value: number): { value: number }
function uniform<Value>(value: Value): { value: Value }
function uniform<Value>(value: Value) {
  return { value }
}
const vec2 = (x: number, y: number) => uniform<[number, number]>([x, y])
const vec3 = (x: number, y: number, z: number) => uniform<[number, number, number]>([x, y, z])
const vec4 = (x: number, y: number, z: number, w: number) => uniform<[number, number, number, number]>([x, y, z, w])

/**
 * 每张图像一个 uniforms 对象，所有 Mesh 共享 geometry 与 renderer。
 * 数组值可原地写入，不要用 UniformsUtils.clone 克隆纹理或破坏共享的全局 uniform 引用。
 * 每帧共享项：uViewport/uCanvasH/uOverscan/uTime/uCursor/uStretch/uActivity/uFlowPhase。
 * uStretch=scroll.stretch，uActivity=scroll.speed（有新卡片 kick 时取 max(speed,kick)）。
 * 每卡片项：uRect/uScale/uOffset/uAlpha/uCloth/uClothOn/uClothGrid；uEffects/uClothAmt 可淡出效果。
 * uClothOn=1 时 uClothGrid 必须是实际 cols/rows；静态回退设 uClothOn=0、uEffects=0、uClothAmt=0。
 * DOM 预览交接：纹理与 shader 准备好且首帧绘制成功后直接切换，uAlpha=1，避免双层交叉淡化重影。
 * 视频控制、玻璃 pill 与详情 carpet 全部保留，但默认关闭；KTR Canvas 仅设置 uTex 即可。
 * blankCloth 可传一张共用的 1×1 零位移纹理；未传时 uClothOn=0，故不会读取图像作位移。
 */
export function createHomeGalleryShaderUniforms(texture: Texture, blankCloth: Texture = texture) {
  const warp = HOME_GALLERY_DEFORMATION
  const cloth = HOME_GALLERY_CLOTH
  return {
    uRect: vec4(0, 0, 1, 1),
    uViewport: vec2(1, 1),
    uCanvasH: uniform(1),
    uOverscan: uniform(0),
    uStretch: uniform(0),
    uBow: uniform(warp.bow),
    uPinch: uniform(warp.pinch),
    uTime: uniform(0),
    uFlare: uniform(warp.flare),
    uZone: uniform(warp.flareZone),
    uPullBand: uniform(0),
    uCurve: uniform(warp.flareCurve),
    uWave: uniform(warp.flareWave),
    uCloth: uniform(blankCloth),
    uClothOn: uniform(0),
    uClothGrid: vec2(1, 1),
    uClothPersp: uniform(cloth.perspective),
    uCursor: vec2(-10000, -10000),
    uActivity: uniform(0),
    uFlareSlow: uniform(warp.flareSlow),
    uFlareFast: uniform(warp.flareFast),
    uFlow: uniform(warp.flow),
    uFlowWaves: uniform(warp.flowWaves),
    uFlowPhase: uniform(0),
    uFlowShade: uniform(warp.flowShade),
    uEffects: uniform(1),
    uClothAmt: uniform(1),
    uRipple: vec3(0, 0, 0.22),
    uMorph: uniform(0),
    uQuadA: vec4(0, 0, 0, 0),
    uQuadB: vec4(0, 0, 0, 0),
    uMorphWave: uniform(0),
    uMorphPhase: uniform(0),
    uPathA: vec4(0, 0, 1, 0),
    uPathB: vec4(0, 1, 0, 1),
    uPathC: vec4(0, 0, 1000, 0),
    uPathTurn: uniform(0),
    uTex: uniform(texture),
    uPoster: uniform(texture),
    uPosterMix: uniform(0),
    uScale: vec2(1, 1),
    uOffset: vec2(0, 0),
    uOil: uniform(warp.oil),
    uClothShade: uniform(cloth.shade),
    uAlpha: uniform(1),
    uCaseColor: vec3(10 / 255, 10 / 255, 10 / 255),
    uMorphRound: vec3(1, 1, 0),
    uCtrl: vec4(0, 1, 0, 0),
    uBars: vec3(1, 1, 1),
    uFrame: vec2(1, 1),
    uRing: vec3(0, 0, 22.75),
    uCtrlPull: vec4(0, 0, 0, 0),
    uGlass: vec4(28 / 255, 28 / 255, 28 / 255, 0.6),
    uGlassBlur: uniform(8),
    uGlassOutline: uniform(0.14),
    uGlassHover: vec4(48 / 255, 48 / 255, 48 / 255, 0.6),
    uGlassOutlineHover: uniform(0.22),
    uPill: vec4(0, 0, 0, 1),
    uPillBox: vec4(0, 0, 1, 1),
    uPillText: vec4(0, 0, 1, 1),
    uPillSpot: vec2(0, 0),
    uPillTurn: uniform(0),
    uPillLabel: uniform(texture)
  }
}

export type HomeGalleryShaderUniforms = ReturnType<typeof createHomeGalleryShaderUniforms>
