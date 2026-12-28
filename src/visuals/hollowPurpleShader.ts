// =============================================================================
// src/visuals/hollowPurpleShader.ts
// Raw WebGL2 (with WebGL1 fallback) GLSL volumetric plasma simulation for
// Tafakkur's "Hollow Purple" entry sequence.
//
// Techniques:
//   - 2-pass nested domain-warped FBM gaseous plasma & swirling ionized wakes
//   - Gravitational lensing / radial refractive distortion around singularities
//   - Soft Gaussian depth-layered star/dust bokeh
//   - Restrained anamorphic optical streak + chromatic shockwave fringe
//   - ACES filmic tone mapping + triangular hash dithering (zero 8-bit banding)
//
// Strictly isolated from API and shared/ domain layers. Zero external deps.
// =============================================================================

export const HOLLOW_PURPLE_VERTEX_SHADER = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

export const HOLLOW_PURPLE_FRAGMENT_SHADER = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 vUv;

uniform vec2 uResolution;
uniform float uTime;      // Monotonic seconds: 0.0 -> 4.85
uniform float uDissolve;  // 0.0 -> 1.0 smooth cross-dissolve progress

const float PI = 3.14159265359;

// Canonical Tafakkur Stance Colors (linear-friendly HDR base values)
const vec3 VOID_BG         = vec3(0.0196, 0.0039, 0.0706); // #050112
const vec3 APP_INDIGO      = vec3(0.1137, 0.0314, 0.3412); // #1d0857

// FOR (Blue singularity)
const vec3 FOR_DEEP        = vec3(0.1137, 0.3059, 0.8471); // #1d4ed8
const vec3 FOR_CORE        = vec3(0.1843, 0.4824, 1.0000); // #2f7bff
const vec3 FOR_HOT         = vec3(0.7294, 0.9020, 0.9922); // #bae6fd

// AGAINST (Red singularity)
const vec3 AGAINST_DEEP    = vec3(0.6235, 0.0706, 0.2235); // #9f1239
const vec3 AGAINST_CORE    = vec3(0.9373, 0.1373, 0.2353); // #ef233c
const vec3 AGAINST_HOT     = vec3(0.9961, 0.8039, 0.8275); // #fecdd3

// STEELMAN (Hollow Purple fusion)
const vec3 PURPLE_DEEP     = vec3(0.2980, 0.1137, 0.5843); // #4c1d95
const vec3 PURPLE_MID      = vec3(0.5765, 0.2000, 0.9176); // #9333ea
const vec3 PURPLE_MAGENTA  = vec3(0.8510, 0.2745, 0.9373); // #d946ef
const vec3 PURPLE_PEARL    = vec3(0.9804, 0.9098, 1.0000); // #fae8ff

const mat2 OCT_ROT = mat2(0.80, -0.60, 0.60, 0.80);

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// Smooth 2D value noise (quintic Hermite)
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));

  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// 2-octave fast FBM for secondary wisps, wakes, and domain-warp offsets
float fbm2(vec2 p) {
  float v = 0.55 * vnoise(p);
  p = OCT_ROT * p * 2.04 + vec2(13.7, 7.1);
  v += 0.30 * vnoise(p);
  return v;
}

// 3-octave rotated FBM (slimmed from 5 octaves for fast ANGLE/HLSL compile)
float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 3; i++) {
    v += amp * vnoise(p);
    p = OCT_ROT * p * 2.03 + vec2(13.7, 7.1);
    amp *= 0.5;
  }
  return v;
}

// Single-pass domain-warped FBM for billowing organic gaseous plasma
float warpedPlasma(vec2 p, float t, out vec2 warpVec) {
  vec2 q = vec2(
    fbm2(p + vec2(t * 0.24, -t * 0.16)),
    fbm2(p + vec2(5.2, 1.3) + vec2(-t * 0.19, t * 0.22))
  );
  warpVec = q;
  return fbm(p + 2.35 * q + vec2(t * 0.18, -t * 0.14));
}

// ACES Filmic Tone Mapping (Krzysztof Narkowicz fit)
vec3 acesFilm(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

// Loop-free smooth cell-hashed Gaussian bokeh starfield (avoids 3x3 HLSL unroll)
vec3 bokehStarLayer(vec2 uv, float scale, float t, float fade) {
  vec2 gv = uv * scale;
  vec2 cell = floor(gv);
  vec2 f  = fract(gv) - 0.5;
  vec2 rnd = hash22(cell);
  float active = step(0.62, rnd.x);

  // Keep bokeh centers comfortably inside cell bounds so soft halos never clip
  vec2 pos = (rnd - 0.5) * 0.48
           + 0.04 * vec2(sin(t * 0.6 + rnd.y * 12.0), cos(t * 0.5 + rnd.x * 14.0));
  float d = length(f - pos);
  float radius = mix(0.04, 0.115, fract(rnd.x * 19.3));
  float soft = exp(-(d * d) / (radius * radius)) * active;
  float twinkle = 0.68 + 0.32 * sin(t * (1.4 + rnd.y * 2.2) + rnd.x * 31.0);

  float tintSeed = fract(rnd.y * 13.7);
  vec3 starCol = tintSeed < 0.33
    ? mix(FOR_HOT, FOR_CORE, 0.35)
    : tintSeed < 0.66
      ? mix(PURPLE_PEARL, PURPLE_MAGENTA, 0.3)
      : mix(AGAINST_HOT, AGAINST_CORE, 0.25);

  return starCol * soft * twinkle * 0.40 * fade;
}

// Computes elliptical orbit positions + velocities for Blue (FOR) & Red (AGAINST)
void computeSingularityPaths(
  float t,
  out vec2 pBlue,
  out vec2 pRed,
  out vec2 vBlue,
  out vec2 vRed,
  out float orbEnergy
) {
  // Active during 0.90s -> 3.02s
  float enter = smoothstep(0.90, 1.62, t);
  float spiral = smoothstep(1.52, 2.58, t);
  float pinch  = smoothstep(2.55, 2.98, t);

  // Orbit radius starts wide, tightens gracefully during spiral, pinches to 0
  float baseRx = mix(0.96, 0.52, enter);
  float baseRy = mix(0.32, 0.29, enter);

  // Inhale slight expansion right before final pinch at 2.68s
  float inhale = 1.0 + 0.14 * sin(clamp((t - 2.55) / 0.22, 0.0, 1.0) * PI);
  float shrink = (1.0 - 0.74 * spiral) * (1.0 - pinch * pinch) * inhale;

  float rx = max(0.0, baseRx * shrink);
  float ry = max(0.0, baseRy * shrink);

  // Smoothly accelerating orbital angle (keeps orbs gracefully above/below wordmark)
  float theta = PI + 0.22 * (1.0 - enter)
              + 1.35 * enter
              + 4.45 * spiral * spiral
              + 2.60 * pinch;

  // Analytical tangent approximation for organic wake trails
  float dTheta = 0.12 + 3.2 * spiral + 2.2 * pinch;
  vec2 dirBlue = normalize(vec2(-sin(theta) * (rx + 0.05), cos(theta) * (ry + 0.05)));

  // Initial off-screen glide offsets during 0.90s -> 1.55s
  float offscreenX = (1.0 - enter) * (1.0 - enter) * 0.85;
  float arcLift = sin(enter * PI) * 0.14 * (1.0 - spiral);

  pBlue = vec2(cos(theta) * rx - offscreenX, sin(theta) * ry + arcLift);
  pRed  = vec2(-cos(theta) * rx + offscreenX, -sin(theta) * ry - arcLift);

  vBlue = dirBlue * clamp(dTheta, 0.25, 2.0);
  vRed  = -vBlue;

  float appear = smoothstep(0.90, 1.28, t);
  float vanish = 1.0 - smoothstep(2.90, 3.06, t);
  orbEnergy = appear * vanish;
}

// Organic volumetric plasma orb with swirling gaseous shell + ionized flow wake
vec3 evaluateVolumetricOrb(
  vec2 p,
  vec2 center,
  vec2 vel,
  float radius,
  float t,
  vec3 deepCol,
  vec3 midCol,
  vec3 hotCol
) {
  vec2 rel = p - center;
  float dist = length(rel);

  // Polar swirl domain warp around the singularity
  float ang = atan(rel.y, rel.x);
  vec2 swirlUv = rel * (3.6 / max(radius, 0.04));
  float rot = t * 1.45 - dist * 4.5;
  float cs = cos(rot);
  float sn = sin(rot);
  swirlUv = mat2(cs, -sn, sn, cs) * swirlUv;

  vec2 wv;
  float gas = warpedPlasma(swirlUv, t * 1.15, wv);

  // Volumetric radial falloff modulated by turbulent plasma density
  float effDist = dist / max(radius, 0.02);
  float shellNoise = mix(0.65, 1.42, gas);
  float coreFalloff = exp(-effDist * effDist * 2.15) * 1.35;
  float nebulaHalo  = (0.28 * shellNoise) / (effDist * effDist + 0.22);
  float filaments   = pow(clamp(gas, 0.0, 1.0), 2.4) * exp(-effDist * 0.92) * 1.35;

  // Ionized gaseous wake trailing behind velocity vector
  vec2 vDir = normalize(vel + vec2(0.0001));
  float behind = dot(rel, -vDir);
  float perp   = abs(dot(rel, vec2(-vDir.y, vDir.x)));
  float wakeEnv = smoothstep(-0.04, 0.08, behind) * exp(-max(behind, 0.0) * 3.4);
  float wakeWidth = mix(radius * 0.55, radius * 1.75, clamp(behind * 2.0, 0.0, 1.0));
  float wakeMask = wakeEnv * exp(-(perp * perp) / max(wakeWidth * wakeWidth, 0.001));
  float wakeGas = fbm2(vec2(behind * 6.0 - t * 2.4, perp * 8.0 + sin(ang) * 0.8));
  float wakeIntensity = wakeMask * (0.35 + 0.95 * wakeGas);

  vec3 col = vec3(0.0);
  col += deepCol * (nebulaHalo * 0.95 + wakeIntensity * 1.15);
  col += midCol  * (filaments * 0.95 + coreFalloff * 0.85 + wakeIntensity * 0.65);
  col += hotCol  * (pow(coreFalloff, 2.2) * 0.95);
  return col;
}

// Smooth distance to line segment for magnetic filament tether
float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.00001), 0.0, 1.0);
  return length(pa - ba * h);
}

void main() {
  float t = uTime;
  vec2 aspect = vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
  vec2 uv = (vUv - 0.5) * 2.0 * aspect;
  float rCenter = length(uv);

  // Subtle camera breath / micro tremor during singularity pinch (2.82s - 3.22s)
  float tremorEnv = smoothstep(2.82, 2.98, t) * (1.0 - smoothstep(3.02, 3.30, t));
  vec2 tremor = vec2(
    sin(t * 58.0) * cos(t * 37.0),
    cos(t * 51.0) * sin(t * 43.0)
  ) * 0.0085 * tremorEnv;
  uv += tremor;

  // Singularity orbital state
  vec2 pBlue, pRed, vBlue, vRed;
  float orbEnergy;
  computeSingularityPaths(t, pBlue, pRed, vBlue, vRed, orbEnergy);

  // ---------------------------------------------------------------------------
  // 1. Gravitational Lensing / Radial Refractive Distortion
  // ---------------------------------------------------------------------------
  vec2 lensOffset = vec2(0.0);
  if (orbEnergy > 0.001) {
    vec2 dB = uv - pBlue;
    vec2 dR = uv - pRed;
    float lB = length(dB) + 0.08;
    float lR = length(dR) + 0.08;
    lensOffset -= (dB / (lB * lB + 0.05)) * 0.014 * orbEnergy;
    lensOffset -= (dR / (lR * lR + 0.05)) * 0.014 * orbEnergy;
  }

  // Shockwave refractive ripple (two silky expanding wavefronts)
  float w1t = max(0.0, t - 2.98);
  float w2t = max(0.0, t - 3.20);
  float w1Radius = 0.06 + 1.85 * (1.0 - exp(-w1t * 1.95));
  float w2Radius = 0.04 + 1.65 * (1.0 - exp(-w2t * 1.65));
  float w1Env = smoothstep(2.96, 3.04, t) * exp(-w1t * 1.35);
  float w2Env = smoothstep(3.18, 3.26, t) * exp(-w2t * 1.25);

  float ripple1 = exp(-pow((rCenter - w1Radius) / 0.095, 2.0)) * w1Env;
  float ripple2 = exp(-pow((rCenter - w2Radius) / 0.115, 2.0)) * w2Env;
  vec2 radialDir = uv / max(rCenter, 0.001);
  lensOffset += radialDir * (ripple1 * 0.042 + ripple2 * 0.028);

  vec2 warpedUv = uv + lensOffset;

  // ---------------------------------------------------------------------------
  // 2. Deep Indigo-Void Backdrop Nebula (rises cleanly into #1d0857 in Act V)
  // ---------------------------------------------------------------------------
  float backdropRise = smoothstep(3.35, 4.55, t);
  vec3 baseCanvas = mix(VOID_BG, APP_INDIGO, backdropRise);

  vec2 bgWarp;
  float bgGas = warpedPlasma(warpedUv * 1.15 + vec2(0.0, t * 0.04), t * 0.42, bgWarp);
  float emergeFade = smoothstep(0.0, 0.85, t);
  float hazeBreath = 0.88 + 0.12 * sin(t * 1.3);

  vec3 color = baseCanvas;
  // Soft atmospheric nebula wash (subdued so typography stays ultra-crisp)
  vec3 nebulaCol = mix(PURPLE_DEEP * 0.45, APP_INDIGO * 1.25, bgGas);
  color += nebulaCol * (0.28 + 0.36 * bgGas) * exp(-rCenter * 0.65) * emergeFade * hazeBreath;

  // Subtle ambient left-blue / right-red polarity haze matching AmbientBackdrop
  float leftBias  = exp(-length(warpedUv - vec2(-1.15, 0.05)) * 1.35);
  float rightBias = exp(-length(warpedUv - vec2( 1.15, -0.05)) * 1.35);
  color += FOR_DEEP * leftBias * 0.18 * emergeFade;
  color += AGAINST_DEEP * rightBias * 0.15 * emergeFade;

  // Depth-layered Gaussian bokeh starfield (softens gracefully during surge)
  float starVisibility = emergeFade * (1.0 - 0.55 * smoothstep(2.85, 3.4, t)) * (1.0 - uDissolve * 0.85);
  color += bokehStarLayer(warpedUv + vec2(t * 0.012, -t * 0.008), 4.2, t, starVisibility * 0.72);
  color += bokehStarLayer(warpedUv * 1.35 + vec2(-t * 0.018, t * 0.011), 7.0, t * 1.2, starVisibility * 0.45);

  // ---------------------------------------------------------------------------
  // 3. Act II & III: Volumetric Blue (FOR) & Red (AGAINST) Plasma + Magnetic Tether
  // ---------------------------------------------------------------------------
  if (orbEnergy > 0.001) {
    float pinchShrink = 1.0 - 0.58 * smoothstep(2.55, 2.98, t);
    float orbRadius = mix(0.11, 0.165, smoothstep(0.95, 1.85, t)) * pinchShrink;

    vec3 bluePlasma = evaluateVolumetricOrb(
      uv, pBlue, vBlue, orbRadius, t,
      FOR_DEEP, FOR_CORE, FOR_HOT
    );
    vec3 redPlasma = evaluateVolumetricOrb(
      uv, pRed, vRed, orbRadius, t,
      AGAINST_DEEP, AGAINST_CORE, AGAINST_HOT
    );

    // Gaseous magnetic tether between singularities during accelerating spiral
    float tetherActive = smoothstep(1.68, 2.15, t) * (1.0 - smoothstep(2.88, 3.04, t));
    if (tetherActive > 0.001) {
      float segD = sdSegment(uv, pBlue, pRed);
      float tetherNoise = fbm2(uv * 6.5 + vec2(t * 3.0, -t * 2.4));
      float filament = exp(-pow(segD / (0.022 + 0.045 * tetherNoise), 2.0));
      float blendSide = clamp(dot(uv - pBlue, pRed - pBlue) / max(dot(pRed - pBlue, pRed - pBlue), 0.001), 0.0, 1.0);
      vec3 tetherCol = mix(FOR_CORE, AGAINST_CORE, blendSide);
      tetherCol = mix(tetherCol, PURPLE_MAGENTA, sin(blendSide * PI) * 0.8);
      color += tetherCol * filament * (0.45 + 0.85 * tetherNoise) * tetherActive * 0.85;
    }

    color += (bluePlasma + redPlasma) * orbEnergy;
  }

  // ---------------------------------------------------------------------------
  // 4. Act III Pinch: Soft Singularity Compression & Optical Anamorphic Flare
  // ---------------------------------------------------------------------------
  float pinchGlow = smoothstep(2.52, 2.96, t) * (1.0 - smoothstep(3.04, 3.45, t));
  if (pinchGlow > 0.001) {
    // Graceful core compression bloom (never a flat white flash-bang)
    float coreExp = exp(-rCenter * rCenter * mix(22.0, 7.5, smoothstep(2.82, 3.05, t)));
    color += mix(PURPLE_MAGENTA, PURPLE_PEARL, 0.65) * coreExp * pinchGlow * 1.15;

    // Restrained horizontal anamorphic optical streak (Blue left -> Pearl-Magenta center -> Red right)
    float flareEnv = smoothstep(2.68, 2.98, t) * (1.0 - smoothstep(3.02, 3.55, t));
    float yThin = exp(-abs(uv.y) * 44.0);
    float yBloom = exp(-abs(uv.y) * 10.5) * 0.28;
    float xDecay = exp(-abs(uv.x) * 1.65);
    float sideMix = smoothstep(-0.55, 0.55, uv.x);
    vec3 flareTint = mix(FOR_CORE, AGAINST_CORE, sideMix);
    flareTint = mix(flareTint, PURPLE_PEARL, exp(-uv.x * uv.x * 11.0));
    color += flareTint * (yThin + yBloom) * xDecay * flareEnv * 1.35;
  }

  // ---------------------------------------------------------------------------
  // 5. Act IV & V: Turbulent Hollow Purple Plasma Sphere + Feathered Shockwaves
  // ---------------------------------------------------------------------------
  float purpleBloom = smoothstep(2.92, 3.36, t);
  if (purpleBloom > 0.001) {
    float settleFade = 1.0 - 0.68 * uDissolve;
    float expandOut = 1.0 + 0.42 * uDissolve;
    float sphereR = mix(0.08, 0.46, purpleBloom) * expandOut;

    // Rotating polar turbulence inside the Hollow Purple gaseous shell
    float angP = atan(uv.y, uv.x);
    float rotP = t * 0.75 - rCenter * 2.4;
    float cp = cos(rotP);
    float sp = sin(rotP);
    vec2 pTurbulent = mat2(cp, -sp, sp, cp) * (uv * (2.65 / max(sphereR, 0.1)));

    vec2 pw;
    float pGas = warpedPlasma(pTurbulent, t * 0.95, pw);
    float pGasFine = fbm2(pTurbulent * 2.1 - pw * 1.6 + t * 0.65);

    float nd = rCenter / max(sphereR, 0.05);
    // Volumetric density shell — rich royal violet & magenta swirling gas, pearl-violet heart
    float outerNebula = exp(-nd * 1.45) * (0.55 + 0.95 * pGas);
    float innerShell  = exp(-nd * nd * 1.55) * (0.48 + 0.85 * pGasFine);
    float pearlNucleus = exp(-nd * nd * 6.5) * (0.55 + 0.45 * pGasFine);

    vec3 purpleCol = vec3(0.0);
    purpleCol += PURPLE_DEEP    * outerNebula * 1.15;
    purpleCol += PURPLE_MID     * innerShell  * 1.25;
    purpleCol += PURPLE_MAGENTA * pow(clamp(pGas * pGasFine * 1.45, 0.0, 1.0), 1.35) * exp(-nd * 1.05) * 1.55;
    purpleCol += PURPLE_PEARL   * pearlNucleus * 0.85;

    // Wispy Blue (FOR) & Red (AGAINST) remnant magnetic arcs curling inside outer aura
    float rimRing = exp(-pow((nd - 0.88) / 0.28, 2.0));
    float arcPattern = pow(clamp(fbm2(vec2(angP * 3.0 + t * 1.2, nd * 4.0 - t * 0.8)), 0.0, 1.0), 2.0);
    float blueSide = smoothstep(0.35, -0.55, cos(angP + t * 0.8));
    float redSide  = smoothstep(-0.35, 0.55, cos(angP + t * 0.8));
    purpleCol += FOR_CORE * rimRing * arcPattern * blueSide * 0.72;
    purpleCol += AGAINST_CORE * rimRing * arcPattern * redSide * 0.72;

    color += purpleCol * purpleBloom * settleFade;

    // Two silky feathered shockwave rings with subtle RGB chromatic fringe
    float r1R = exp(-pow((rCenter - (w1Radius + 0.008)) / 0.048, 2.0));
    float r1G = exp(-pow((rCenter -  w1Radius)          / 0.045, 2.0));
    float r1B = exp(-pow((rCenter - (w1Radius - 0.008)) / 0.048, 2.0));
    vec3 wave1 = vec3(
      r1R * AGAINST_HOT.r * 0.95,
      r1G * PURPLE_MAGENTA.g * 0.85,
      r1B * FOR_HOT.b * 1.05
    ) + PURPLE_MID * r1G * 0.65;

    float r2R = exp(-pow((rCenter - (w2Radius + 0.006)) / 0.062, 2.0));
    float r2G = exp(-pow((rCenter -  w2Radius)          / 0.058, 2.0));
    float r2B = exp(-pow((rCenter - (w2Radius - 0.006)) / 0.062, 2.0));
    vec3 wave2 = vec3(
      r2R * PURPLE_MAGENTA.r * 0.85,
      r2G * PURPLE_MID.g * 0.75,
      r2B * FOR_CORE.b * 0.95
    );

    float waveNoise = 0.72 + 0.45 * vnoise(vec2(angP * 4.0, rCenter * 5.0 - t * 2.0));
    color += (wave1 * w1Env * 0.92 + wave2 * w2Env * 0.62) * waveNoise * settleFade;
  }

  // Soft edge vignette (relaxes in Act V to match the app canvas seamlessly)
  float vignette = 1.0 - smoothstep(0.62, 1.85, rCenter) * mix(0.45, 0.14, uDissolve);
  color *= vignette;

  // ACES filmic tone mapping + subtle gamma lift
  color = acesFilm(color);

  // Smoothly converge color toward exact app indigo (#1d0857) during final dissolve
  color = mix(color, APP_INDIGO, smoothstep(0.25, 1.0, uDissolve) * 0.65);

  // Triangular hash dithering to eliminate 8-bit purple/indigo color banding
  float dither = (hash12(gl_FragCoord.xy + fract(t * 17.3) * 100.0)
                + hash12(gl_FragCoord.xy + vec2(17.0, 31.0) - fract(t * 11.7) * 100.0)
                - 1.0) / 255.0;
  color = clamp(color + dither, 0.0, 1.0);

  gl_FragColor = vec4(color, 1.0);
}
`;

export interface HollowPurpleRenderer {
  render(timeSec: number, dissolve: number): void;
  resize(width: number, height: number, dpr: number): void;
  dispose(): void;
}

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

/**
 * Initializes a raw WebGL2 (falling back to WebGL1) fullscreen quad renderer.
 * Returns `null` if WebGL is unavailable so the caller can show a CSS fallback.
 */
export function createHollowPurpleRenderer(
  canvas: HTMLCanvasElement,
): HollowPurpleRenderer | null {
  const ctxOpts: WebGLContextAttributes = {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  };

  const gl =
    (canvas.getContext('webgl2', ctxOpts) as WebGLRenderingContext | null) ??
    (canvas.getContext('webgl', ctxOpts) as WebGLRenderingContext | null);

  if (!gl) return null;

  const vert = compileShader(gl, gl.VERTEX_SHADER, HOLLOW_PURPLE_VERTEX_SHADER);
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, HOLLOW_PURPLE_FRAGMENT_SHADER);
  if (!vert || !frag) {
    if (vert) gl.deleteShader(vert);
    if (frag) gl.deleteShader(frag);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    return null;
  }

  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    return null;
  }

  // Shaders can be flagged for deletion once linked into program
  gl.deleteShader(vert);
  gl.deleteShader(frag);

  const buffer = gl.createBuffer();
  if (!buffer) {
    gl.deleteProgram(program);
    return null;
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );

  const posLoc = gl.getAttribLocation(program, 'aPos');
  const uResolution = gl.getUniformLocation(program, 'uResolution');
  const uTime = gl.getUniformLocation(program, 'uTime');
  const uDissolve = gl.getUniformLocation(program, 'uDissolve');

  gl.useProgram(program);
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

  let disposed = false;
  let pixelWidth = 1;
  let pixelHeight = 1;

  return {
    resize(width: number, height: number, dpr: number) {
      if (disposed) return;
      pixelWidth = Math.max(1, Math.floor(width * dpr));
      pixelHeight = Math.max(1, Math.floor(height * dpr));
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      gl.viewport(0, 0, pixelWidth, pixelHeight);
    },
    render(timeSec: number, dissolve: number) {
      if (disposed) return;
      gl.useProgram(program);
      if (uResolution) gl.uniform2f(uResolution, pixelWidth, pixelHeight);
      if (uTime) gl.uniform1f(uTime, timeSec);
      if (uDissolve) gl.uniform1f(uDissolve, dissolve);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      // Release GPU context only when the canvas actually detaches (safe under React 19 StrictMode)
      queueMicrotask(() => {
        if (!canvas.isConnected) {
          const loseExt = gl.getExtension('WEBGL_lose_context');
          loseExt?.loseContext();
        }
      });
    },
  };
}
