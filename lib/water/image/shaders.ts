// lib/water/image/shaders.ts
// GLSL for the image water: one pass draws the water (keyframe 01, the
// listening picture, at rest; Thinking, a ball of the owner's churning water
// turning in 3D, its material taken from the keyframes themselves) moved by
// the voice, with the exact logo inside it; a second draws the drops that
// spill. Everything works on the pictures' own sRGB colours, premultiplied,
// on a transparent canvas.

/** A full-screen triangle; vP is the scene position in R (+y up). */
export const FULL_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec2 aPos;
uniform vec2 uHalf;
out vec2 vP;
void main() {
  vP = aPos * uHalf;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const COMMON = /* glsl */ `
uniform sampler2D uPlate;   // keyframe 01, the listening picture, on its own sharper plate
uniform float uSpan;
uniform float uPlateBias;   // mip bias: the plate is about 1.5x the screen; trilinear alone would soften the picture
vec2 plateUV(vec2 p) { return vec2(p.x, -p.y) / (2.0 * uSpan) + 0.5; }
vec4 plate(vec2 p) { return texture(uPlate, plateUV(p), uPlateBias); }
`;

export const PLATE_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp samplerCube;
in vec2 vP;
out vec4 oCol;
${COMMON}
uniform sampler2D uLogo;
uniform vec4 uLogoRect;     // centre x, y and half width, half height of the artwork (R)
uniform vec4 uLogoUV;       // its rectangle in the texture: u0, v0, u1, v1
uniform mat3 uLogoM;        // the colour the picture gives the logo (premultiplied: M rgb + O a)
uniform vec3 uLogoO;
uniform vec3 uGlowCol;      // the logo's glow in the glassy water (the churning water has its own light round it)
uniform vec3 uGlowLod;      // near and far blur (mip levels) and the near share
uniform float uGlowW;       // how glassy the water is (1: the listening picture)
uniform float uLogoRefract;

// ---- Thinking: a ball of the pictures' own water, turning in 3D (scripts/water_material.py) ----
uniform samplerCube uMat;     // the churning pictures' water round the ball: ln brightness over the light, uMatRange
uniform sampler2D uLightC;    // the light they were seen in (ln brightness, uLightRange): it stays with the viewer
uniform sampler2D uRamp;      // the pictures' colour at each brightness (0..1 across)
uniform sampler2D uRims;      // each churning picture's rim (its lips and spray), unrolled round the ball
uniform vec2 uMatRange;
uniform vec2 uLightRange;
uniform float uMatBias;       // mip bias for the material (keeps it as raspy as the pictures)
uniform float uLightSpan;
uniform vec3 uBall;           // the churning ball now: centre x, y and radius (R); it swells from the listening ball's
uniform mat3 uTurn;           // from the viewer's frame to the ball's: the water under each point now
uniform mat3 uPlateTurn;      // from the viewer's frame to where the listening picture's water sits (identity at rest)
uniform float uChurn;         // 0: the listening picture; 1: the churning water
uniform float uPlateLod;      // the listening picture's light and shade (its blurred self), to carry its water round
uniform float uRimIn;        // inside the ball, each picture's own lips fade in over the turning water from this radius to the rim
uniform vec4 uRimGeom;        // inner and outer radius (in the ball's radius), rows of one band, rows from one band to the next
uniform vec2 uRimSize;        // the rims texture, px
uniform vec4 uRimA;           // the rims' two phases: band, how far the spray has spread (share of its height), weight
uniform vec4 uRimB;
uniform float uPxR;           // R per device pixel

// ---- the voice ----
uniform float uTime;
uniform float uBreath;
uniform vec3 uModeA;        // the ball's 2, 3 and 4 lobed wobble: heights at the rim (R)
uniform vec3 uModeP;        // and their axes (rad)
uniform float uLens;        // the front's swell (R at its strongest)
uniform float uModeTilt;    // how much the modes' slope bends the picture inside
uniform float uRimLight;    // the rim catches more light where it curves more
uniform vec4 uBumps[8];     // rim bulges: angle, height, width
uniform int uBumpN;
uniform vec4 uRings[6];     // ripple rings: age (s), height (R)
uniform int uRingN;
uniform vec3 uRingShape;    // speed (rad/s), width (rad), wavenumber (1/rad)
uniform float uBroad;
uniform float uCap;
uniform float uRefr;
uniform float uFlow;
uniform float uCaustic;
uniform float uGlint;
uniform vec2 uLimb;
uniform float uVis;
uniform vec3 uH1;           // half vectors of the two lights, their sharpness and gain
uniform vec3 uH2;
uniform vec4 uLightPow;     // power 1, gain 1, power 2, gain 2

// The owner's keyframe 05 (detach) on the same square: its fine wet ridges show
// where the voice ruffles the water, its spray where the water spills.
uniform sampler2D uDetach;
uniform vec4 uRidge;        // gain on rings, on wave crests, at the rim where it spills; and everywhere
uniform float uRidgeGain;
uniform vec2 uDetailLod;    // the blurred level its ridges and its spray are taken against
uniform vec4 uSpray[6];     // bursts of spray: angle, age (s), strength, width (rad)
uniform int uSprayN;
uniform vec4 uSprayShape;   // speed (R/s), spread (1/s), fall (R/s^2), life (s)

float wrapd(float a) { return atan(sin(a), cos(a)); }

// ---------- Thinking: the ball turning ----------

const vec3 LUM = vec3(0.2126, 0.7152, 0.0722);

// the ball's front surface over x (R, +y up), a unit vector toward the viewer's side
vec3 front(vec2 x) { return vec3(x, sqrt(max(1.0 - dot(x, x), 0.0))); }

// The churning water at d (its direction on the ball, gx and gy how it
// changes across the pixel; x is the point in R): the pictures' water that the
// turn has brought there, in the light at x. The light multiplies the water's
// brightness; the pictures' own colour scale turns brightness into colour
// (navy, blue, cyan, white), so water carried into dimmer light stays blue.
// Four looks a pixel on a rotated grid, each over half the pixel (and
// uMatBias sharper), averaged as brightness: the pictures' fine strands stay
// as fine as they are without shimmering. The cube map is filtered
// anisotropically, so water seen edge-on toward the rim stays sharp along it.
float matY(vec3 d, vec3 gx, vec3 gy) {
  return exp(mix(uMatRange.x, uMatRange.y, textureGrad(uMat, d, gx, gy).r));
}
vec3 churnAt(vec2 x, vec3 d, vec3 gx, vec3 gy) {
  float l = mix(uLightRange.x, uLightRange.y, texture(uLightC, vec2(x.x, -x.y) / (2.0 * uLightSpan) + 0.5).r);
  float k = 0.5 * exp2(uMatBias);
  vec3 sx = k * gx;
  vec3 sy = k * gy;
  float y = matY(d + 0.375 * gx + 0.125 * gy, sx, sy) + matY(d - 0.125 * gx + 0.375 * gy, sx, sy)
          + matY(d - 0.375 * gx - 0.125 * gy, sx, sy) + matY(d + 0.125 * gx - 0.375 * gy, sx, sy);
  return texture(uRamp, vec2(clamp(0.25 * y * exp(l), 0.0, 1.0), 0.5)).rgb;
}

// The listening picture's water as the turning ball carries it: exactly the
// picture at rest; moving, in the light and shade of where it now is. there is
// how much of it is there (none where it has gone round behind the ball).
vec4 plateCarried(vec2 x, out float there) {
  vec3 v = front(x);
  vec3 s = uPlateTurn * v;
  vec4 c = plate(s.xy);
  float now = dot(textureLod(uPlate, plateUV(x), uPlateLod).rgb, LUM);
  float was = dot(textureLod(uPlate, plateUV(s.xy), uPlateLod).rgb, LUM);
  c.rgb = min(c.rgb * (now / max(was, 0.02)), vec3(c.a));
  there = smoothstep(0.0, 0.6, s.z / max(v.z, 1e-4));
  return c;
}

// One churning picture's rim (band b) at angle th, radius rho (R), premultiplied.
vec4 rimBand(float b, float th, float rho) {
  float f = (rho - uRimGeom.x) / (uRimGeom.y - uRimGeom.x);
  if (f <= 0.0 || f >= 1.0) return vec4(0.0);
  float row = b * uRimGeom.w + 0.5 + f * (uRimGeom.z - 1.0);
  return texture(uRims, vec2(th * 0.15915494 + 0.5, row / uRimSize.y));
}

// The rims round the churning ball (q in its radius): each phase one picture's
// lips and spray, flung out from the rim as it goes (the next one's rising as it
// fades). Inside the ball the same pictures' lips fade in over the turning water
// toward the rim, so the ball's edge is the pictures' own ragged edge, its
// strands running on across it into the spray.
vec4 churnRim(vec2 q) {
  float r = length(q);
  if (r < uRimIn) return vec4(0.0);
  float th = atan(q.y, q.x);
  if (r < 1.0) {
    vec4 c = uRimA.z * rimBand(uRimA.x, th, r) + uRimB.z * rimBand(uRimB.x, th, r);
    return min(c, vec4(1.0)) * smoothstep(uRimIn, 1.0, r);
  }
  vec4 c = uRimA.z * rimBand(uRimA.x, th, 1.0 + (r - 1.0) / (1.0 + uRimA.y));
  c += uRimB.z * rimBand(uRimB.x, th, 1.0 + (r - 1.0) / (1.0 + uRimB.y));
  return min(c, vec4(1.0));
}

// The water at x: the listening picture (exactly, at rest), or the churning
// ball, or on the way from one to the other as the ball starts or stops turning.
vec4 waterAt(vec2 x) {
  vec4 pl = plate(x);
  if (uChurn <= 0.0) return pl;
  vec2 q = (x - uBall.xy) / uBall.z;
  float r = length(q);
  // the water's direction on the ball and how it changes across the pixel,
  // taken here, while every pixel of the quad is still on the same path
  vec3 d = uTurn * front(q * min(1.0, 0.999 / max(r, 1e-6)));
  vec3 gx = dFdx(d);
  vec3 gy = dFdy(d);
  float px = uPxR / uBall.z;
  float edge = 1.0 - smoothstep(1.0 - 1.5 * px, 1.0 + 0.5 * px, r);   // the ball's own edge
  vec4 churn = churnRim(q);
  if (r < 1.0 + 0.5 * px) churn += edge * (1.0 - churn.a) * vec4(churnAt(x, d, gx, gy), 1.0);
  if (uChurn >= 1.0) return churn;
  float there = 1.0;
  vec4 calm = length(x) < 1.0 ? plateCarried(x, there) : pl;
  // Coming in, the churning water takes the ball from the rim inward, its
  // spray first and then its brightest strands (as in the pictures the ridges
  // build and the beads leave at the rim before the whole ball churns); going
  // back to rest, the middle calms first. Never the two pictures at once.
  float y = dot(churn.rgb, LUM) / max(churn.a, 1e-3);
  float front = 1.6 - 2.0 * uChurn - 0.3 * (y - 0.3);
  float w = max(smoothstep(front - 0.1, front + 0.1, r), 1.0 - there);
  return mix(calm, churn, w);
}

// keyframe 05's fine detail at p: the picture less its blurred self
vec4 detail(vec2 p, float lod) {
  vec2 uv = plateUV(p);
  return texture(uDetach, uv, uPlateBias) - textureLod(uDetach, uv, lod);
}

// ---------- the ball's shape ----------

// the rim's own outline at th (R beyond 1): breathing, the wobble, the bulges
float rimAt(float th) {
  return uBreath + uModeA.x * cos(2.0 * th - uModeP.x) + uModeA.y * cos(3.0 * th - uModeP.y) + uModeA.z * cos(4.0 * th - uModeP.z);
}

float shapeL(float th) {
  float s = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= uBumpN) break;
    vec4 b = uBumps[i];
    float d = wrapd(th - b.x);
    s += b.y * exp(-(d * d) / (b.z * b.z));
  }
  return s;
}

// The front surface's height change from the wobble (seen from the front): each
// mode rho^n cos(n th) over the front's depth, so it tilts most near the rim.
float modeH(vec2 x) {
  float r = min(length(x), 0.985);
  float th = atan(x.y, x.x);
  float r2 = r * r;
  float z = max(sqrt(1.0 - r2), 0.2);
  return (uModeA.x * cos(2.0 * th - uModeP.x) * r2
        + uModeA.y * cos(3.0 * th - uModeP.y) * r2 * r
        + uModeA.z * cos(4.0 * th - uModeP.z) * r2 * r2) / z;
}

// One travelling wave over the ball: height a sin(k.n - w t + phase).
float wave(vec3 n, vec3 k, float w, float ph, float a, inout vec3 g, inout float lap, inout float lapW) {
  float x = dot(k, n) - w * uTime + ph;
  float kk = dot(k, k);
  g += a * cos(x) * k;
  lap -= a * kk * sin(x);
  lapW += a * kk;
  return a * sin(x);
}

// The currents inside: a swaying, swirling (divergence-free) displacement, about unit at its largest.
vec2 currents(vec2 q, float t) {
  vec2 v = vec2(0.0);
  v += 1.00 * 2.3 * cos(2.3 * dot(vec2(0.80, 0.60), q) + 0.70 * t + 0.3) * vec2(0.60, -0.80);
  v += 0.85 * 2.9 * cos(2.9 * dot(vec2(-0.45, 0.89), q) - 0.85 * t + 1.9) * vec2(0.89, 0.45);
  v += 0.70 * 3.4 * cos(3.4 * dot(vec2(0.96, -0.28), q) + 1.05 * t + 4.1) * vec2(-0.28, -0.96);
  v += 0.55 * 2.0 * cos(2.0 * dot(vec2(-0.70, -0.71), q) + 0.55 * t + 5.3) * vec2(-0.71, 0.70);
  return v / 7.5;
}

// ---------- the logo ----------

vec2 logoUV(vec2 p) {
  vec2 rel = (p - uLogoRect.xy) / uLogoRect.zw;
  return vec2(mix(uLogoUV.x, uLogoUV.z, rel.x * 0.5 + 0.5), mix(uLogoUV.y, uLogoUV.w, 0.5 - rel.y * 0.5));
}

vec4 logoAt(vec2 p) {
  vec2 rel = (p - uLogoRect.xy) / uLogoRect.zw;
  vec4 t = texture(uLogo, logoUV(p));
  t *= step(abs(rel.x), 1.0) * step(abs(rel.y), 1.0);
  vec3 c = clamp(uLogoM * t.rgb + uLogoO * t.a, 0.0, 1.0);
  return vec4(min(c, vec3(t.a)), t.a);
}

float logoGlow(vec2 p) {
  // Only near the artwork: outside its box the blurred edge rows would otherwise smear outward.
  vec2 out_ = max(abs(p - uLogoRect.xy) - uLogoRect.zw, 0.0);
  float near = 1.0 - smoothstep(0.0, 0.07, length(out_));
  if (near <= 0.0) return 0.0;
  vec2 uv = clamp(logoUV(p), uLogoUV.xy, uLogoUV.zw);
  return near * (uGlowLod.z * textureLod(uLogo, uv, uGlowLod.x).a + (1.0 - uGlowLod.z) * textureLod(uLogo, uv, uGlowLod.y).a);
}

float spec(vec3 n, vec3 h, float power) { return pow(max(dot(n, h), 0.0), power); }

void main() {
  vec2 p = vP;
  float r = length(p);
  float th = atan(p.y, p.x);

  // 1. The ball's shape. Breathing moves all of it. The wobble is the ball's own
  //    modes: the rim by their height, the inside by rho^(n+1) of it (a water
  //    ball's surface seen from the front), so the edge wobbles and the middle
  //    stays. The front swells toward the viewer like a lens: the water inside
  //    grows and settles (most half way out). Rim bulges move only the rim.
  float rho = min(r, 1.0);
  float r2 = rho * rho;
  float m2 = uModeA.x * cos(2.0 * th - uModeP.x);
  float m3 = uModeA.y * cos(3.0 * th - uModeP.y);
  float m4 = uModeA.z * cos(4.0 * th - uModeP.z);
  float d = uBreath * r + m2 * r2 * rho + m3 * r2 * r2 + m4 * r2 * r2 * rho
          + uLens * r * (1.0 - r2) + shapeL(th) * smoothstep(0.55, 1.0, r);
  vec2 q = r > 1e-5 ? p * (1.0 - d / r) : p;
  float rq = length(q);

  // 2. The front surface over that point, and the waves on it.
  float inside = 1.0 - smoothstep(uLimb.x, uLimb.y, rq);
  vec3 n0 = vec3(q, sqrt(max(1.0 - rq * rq, 0.0)));
  vec3 g = vec3(0.0);
  float lap = 0.0;
  float lapW = 1e-6;
  float crest = 0.0;          // where the long waves stand highest (0..1)
  float ringMask = 0.0;       // where a syllable's ring is passing (0..1)
  if (uBroad > 0.0) {
    float hb = wave(n0, vec3(3.56, 1.47, 1.68), 2.3, 0.4, uBroad, g, lap, lapW);
    hb += wave(n0, vec3(-2.77, 3.77, 1.76), 2.7, 2.1, uBroad * 0.8, g, lap, lapW);
    hb += wave(n0, vec3(1.15, -5.20, 2.31), 3.0, 4.0, uBroad * 0.65, g, lap, lapW);
    crest = smoothstep(0.3, 0.85, hb / (2.45 * uBroad));
  }
  if (uCap > 0.0) {
    wave(n0, vec3(10.9, -2.30, 2.87), 7.2, 1.1, uCap, g, lap, lapW);
    wave(n0, vec3(-4.02, -11.39, 6.03), 8.1, 3.3, uCap * 0.9, g, lap, lapW);
    wave(n0, vec3(-11.99, 6.74, 6.00), 9.0, 5.2, uCap * 0.8, g, lap, lapW);
    wave(n0, vec3(6.81, 14.98, 4.26), 9.8, 0.6, uCap * 0.7, g, lap, lapW);
    wave(n0, vec3(13.24, 11.34, 7.56), 10.6, 2.4, uCap * 0.6, g, lap, lapW);
  }
  if (uRingN > 0) {
    float s = acos(clamp(n0.z, -1.0, 1.0));            // angle from the front of the ball
    vec2 dir = rq > 1e-5 ? q / rq : vec2(0.0);
    vec3 es = vec3(cos(s) * dir, -sin(s));            // along the surface, away from the front
    float w = uRingShape.y;
    float kr = uRingShape.z;
    for (int i = 0; i < 6; i++) {
      if (i >= uRingN) break;
      vec4 R = uRings[i];
      float x = s - uRingShape.x * R.x;
      float env = exp(-(x * x) / (w * w));
      float a = R.y;
      g += a * env * (-kr * sin(kr * x) - 2.0 * x / (w * w) * cos(kr * x)) * es;
      lap -= a * env * kr * kr * cos(kr * x);
      lapW += a * kr * kr;
      ringMask += R.z * env;
    }
  }
  g -= n0 * dot(n0, g);          // the surface's own slope
  g *= inside;
  // the wobble tilts the front too (most near the rim, where the modes live)
  if (uModeTilt > 0.0 && rq < 1.0) {
    vec2 e = vec2(0.01, 0.0);
    vec2 gm = vec2(modeH(q + e.xy) - modeH(q - e.xy), modeH(q + e.yx) - modeH(q - e.yx)) / (2.0 * e.x);
    g.xy += uModeTilt * n0.z * gm * (1.0 - smoothstep(0.96, 1.0, rq));
  }
  float lapN = clamp(-lap / lapW, -1.0, 1.0) * inside;

  // where the water spills, the rim ruffles first
  float rimRuffle = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= uSprayN || rq < 0.8) break;
    vec4 B = uSpray[i];
    float dd = wrapd(th - B.x);
    rimRuffle += B.z * exp(-(dd * dd) / (B.w * B.w)) * exp(-B.y / 0.35);
  }
  rimRuffle *= smoothstep(0.8, 0.97, rq);
  float ridge = clamp(uRidge.x * ringMask + uRidge.y * crest + uRidge.z * rimRuffle + uRidge.w, 0.0, 1.0)
              * (1.0 - smoothstep(0.985, 1.0, rq));

  // 3. Where the water under this pixel comes from: bent by the waves and the
  //    wobble's tilt, swayed by the currents.
  vec2 refr = -uRefr * g.xy;
  float core = 1.0 - smoothstep(0.78, 0.97, rq);
  vec2 src = q + refr + uFlow * currents(q, uTime) * core;
  vec4 water = waterAt(src);

  // 3b. Keyframe 05's fine wet ridges where the voice ruffles the water.
  if (ridge > 0.002) water.rgb = clamp(water.rgb + detail(src, uDetailLod.x).rgb * (uRidgeGain * ridge * water.a), 0.0, water.a);

  // 4. The pictures' light lines shimmer: brighter where the waves focus light.
  if (uCaustic > 0.0) {
    vec3 straight = water.rgb / max(water.a, 1e-4);
    float lum = dot(straight, vec3(0.25, 0.5, 0.25));
    water.rgb *= 1.0 + uCaustic * lapN * smoothstep(0.18, 0.62, lum);
  }

  // 4b. Where the wobbling rim bulges it curves more and catches more light.
  if (uRimLight > 0.0) {
    float kap = 3.0 * m2 + 8.0 * m3 + 15.0 * m4;      // the rim's curvature change: (n^2 - 1) x each mode
    float band = smoothstep(0.8, 0.97, rq) * (1.0 - smoothstep(1.0, 1.1, rq));
    water.rgb = clamp(water.rgb * (1.0 + uRimLight * clamp(kap, -0.6, 0.6) * band), 0.0, water.a);
  }

  // 5. The exact logo inside the water, in the pictures' colours, with its glow in glassy water.
  //    It sits still in the middle of the ball (only the waves bend it a little).
  vec2 lp = p + uLogoRefract * refr;
  water.rgb += uGlowCol * (uGlowW * logoGlow(lp)) * water.a;
  vec4 logo = logoAt(lp);
  vec4 col = logo + (1.0 - logo.a) * water;

  // 6. Light caught by the moving surface, on top of the pictures' own highlights.
  if (uGlint > 0.0) {
    vec3 n = normalize(n0 - g);
    float gl = uLightPow.y * max(spec(n, uH1, uLightPow.x) - spec(n0, uH1, uLightPow.x), 0.0)
             + uLightPow.w * max(spec(n, uH2, uLightPow.z) - spec(n0, uH2, uLightPow.z), 0.0);
    col.rgb += vec3(0.84, 0.95, 1.0) * gl * uGlint * inside * col.a * (1.0 - 0.75 * logo.a);
  }

  // 7. Spray: keyframe 05's own strands and beads round the rim, thrown out
  //    where the water spills, spreading, falling and fading as they fly.
  if (uSprayN > 0 && r > 0.95) {
    vec4 sp = vec4(0.0);
    for (int i = 0; i < 6; i++) {
      if (i >= uSprayN) break;
      vec4 B = uSpray[i];
      float age = B.y;
      vec2 pg = p + vec2(0.0, 0.5 * uSprayShape.z * age * age);
      float rg = length(pg);
      float tg = atan(pg.y, pg.x);
      float dd = wrapd(tg - B.x);
      float wa = exp(-(dd * dd) / (B.w * B.w));
      if (wa < 0.01) continue;
      float e = rg - (1.0 + rimAt(tg));
      float ep = (e - uSprayShape.x * age) / (1.0 + uSprayShape.y * age);   // where this spray sat in the picture
      if (ep < 0.015) continue;
      vec4 s = max(detail((1.0 + ep) * pg / max(rg, 1e-4), uDetailLod.y), 0.0);
      float life = clamp(age / uSprayShape.w, 0.0, 1.0);
      sp += s * (wa * B.z * smoothstep(0.0, 0.06, age) * (1.0 - life) * (1.0 - life) * smoothstep(0.015, 0.04, ep));
    }
    sp.a = max(sp.a, max(sp.r, max(sp.g, sp.b)));
    sp = min(sp, vec4(1.0));
    col = sp + (1.0 - sp.a) * col;
  }

  col.rgb = clamp(col.rgb, 0.0, col.a);
  oCol = col * uVis;
}`;

/**
 * Drops that spill: the owner's own beads (cut from keyframe 05), one quad
 * each. The rim bulges as a drop gathers and springs back as it leaves (the
 * plate pass draws that); in the air it is the picture's bead.
 */
export const DROP_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 iA;   // x, y, radius, alpha
layout(location = 2) in vec4 iB;   // vx, vy, stretch, seed
uniform vec2 uHalf;
uniform float uPxR;
uniform float uCellR[12];          // each bead's radius as a share of its cell's half size
uniform int uCellN;
out vec2 vD;
flat out vec4 vA;
flat out vec4 vB;
flat out int vCell;
void main() {
  int ci = min(int(floor(iB.w * float(uCellN))), uCellN - 1);
  float h = iA.z / uCellR[ci] * max(iB.z, 1.0) + 2.0 * uPxR;
  vD = aCorner * h;
  vA = iA; vB = iB; vCell = ci;
  gl_Position = vec4((iA.xy + vD) / uHalf, 0.0, 1.0);
}`;

export const DROP_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vD;
flat in vec4 vA;
flat in vec4 vB;
flat in int vCell;
out vec4 oCol;
uniform sampler2D uBeads;
uniform vec4 uCells[12];           // u0, v0, u1, v1 of each bead in the atlas
uniform float uCellR[12];
uniform float uVis;

void main() {
  // a little long along its flight (the picture's light stays where it is: the bead is not turned)
  vec2 v = vB.xy;
  float sp = length(v);
  vec2 ax = sp > 1e-4 ? v / sp : vec2(0.0, -1.0);
  float st = max(vB.z, 1.0);
  vec2 d = vD - ax * dot(vD, ax) * (1.0 - 1.0 / st);
  vec2 l = d / (vA.z / uCellR[vCell]);
  if (max(abs(l.x), abs(l.y)) >= 1.0) discard;
  vec4 cell = uCells[vCell];
  vec4 bead = texture(uBeads, vec2(mix(cell.x, cell.z, 0.5 + 0.5 * l.x), mix(cell.y, cell.w, 0.5 - 0.5 * l.y)));
  if (bead.a <= 0.0) discard;
  oCol = bead * (vA.w * uVis);
}`;
