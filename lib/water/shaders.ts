// lib/water/shaders.ts
// GLSL ES 3.00 for the water sphere. Three programs share one chunk (COMMON):
//   background  the navy backdrop (or a checkerboard wall for optical checks)
//   body        the displaced water body: analytic refraction through the
//               front surface, the logo plane inside, the back surface, out
//   sprites     beads, necks and wisps as impostor water spheres
// Units are R and seconds, as in config.ts. Lighting is linear; the output is
// converted to sRGB once, by hand. There is no global tone mapping, so the
// logo keeps its own colours; only water highlights roll off (softClip).

/** Uniforms and functions shared by every program. */
const COMMON = /* glsl */ `
precision highp float;
precision highp int;

#define PI 3.14159265359

// ---- the surface field (all set by engine.ts each frame) ----
uniform mat3 uML0, uML1, uML2;   // Listening layers: world dir -> noise domain (scale, vortex frame, 8 s rotation)
uniform vec3 uOL0, uOL1, uOL2;   // their periodic domain offsets (harmonics 1, 2, 4 of the 8 s phase)
uniform mat3 uMT0, uMT1, uMT2;   // Thinking layers (4 s rotation)
uniform vec3 uOT0, uOT1;         // broad and medium offsets (harmonics 1, 2 of the 4 s phase)
uniform vec3 uOTF[3];            // fine octave offsets (harmonic 4)
uniform vec4 uAmp;               // broad, medium, fine (geometry) amplitudes, body limit H
uniform vec4 uMix;               // x flow mix (0 Listening field .. 1 Thinking field), y crest amplitude, z fine normal amplitude, w shear on
uniform vec2 uShear;             // how far the broad current shears medium and fine layers along the flow
uniform vec4 uMask;              // logo mask: half extents x, y, corner, feather
uniform float uMaskReduce;       // fraction of medium and fine detail removed inside the mask
uniform float uMaskFine;         // fraction of the fine normal detail removed there (the finest creases tear letters)
uniform vec3 uAxis;              // vortex axis (world)
uniform mat3 uVR;                // the vortex frame turning with the 4 s flow: rows e1, e2, axis
uniform vec2 uHelix;             // white-water streams: helix pitch along the axis, half width (R)
uniform vec4 uBump[24];          // gather mounds and merge ripples: xyz site, w amplitude
uniform vec4 uBumpS[24];         // x width (rad), y ring wavenumber (0 = mound), z ring phase
uniform int uBumpN;
uniform float uPxR;              // R per device pixel: thin lines never get narrower than a pixel

// ---- environment ----
uniform int uCheck;              // 1: checkerboard wall behind the sphere (inspection)

// ---- simplex noise with analytic gradient ----
// After Ian McEwan and Stefan Gustavson, webgl-noise (MIT licence).
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 10.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v, out vec3 grad) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
            i.z + vec4(0.0, i1.z, i2.z, 1.0))
          + i.y + vec4(0.0, i1.y, i2.y, 1.0))
          + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.5 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  vec4 m2 = m * m;
  vec4 m4 = m2 * m2;
  vec4 pdotx = vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3));
  vec4 temp = m2 * m * pdotx;
  grad = -8.0 * (temp.x * x0 + temp.y * x1 + temp.z * x2 + temp.w * x3);
  grad += m4.x * p0 + m4.y * p1 + m4.z * p2 + m4.w * p3;
  grad *= 105.0;
  return 105.0 * dot(m4, pdotx);
}

// A domain rotation about the vortex axis (z in the vortex frame) by th.
vec3 rotZ(vec3 p, float c, float s) { return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }
// Its transpose applied to a gradient.
vec3 rotZT(vec3 g, float c, float s) { return vec3(c * g.x + s * g.y, -s * g.x + c * g.y, g.z); }

// Ridged fold: narrow ridges, broad valleys, mean about zero (the softened
// |n| averages about 0.26 for this noise). s is softened so ridge tops are
// narrow but rounded: sharper ones tore the refracted logo and fell under a
// pixel. Gain 2.2 keeps its range near the plain noise's.
float ridged(float n, vec3 gn, float soft, out vec3 gr, out float s) {
  s = sqrt(n * n + soft);
  gr = -2.2 * (n / s) * gn;
  return (0.26 - s) * 2.2;
}

// Soft logo mask on the front: 1 over the projected logo, feathered to 0.
float logoMask(vec3 d, out vec2 gxy) {
  vec2 q = abs(d.xy) - (uMask.xy - uMask.z);
  vec2 qp = max(q, 0.0);
  float sdf = length(qp) + min(max(q.x, q.y), 0.0) - uMask.z;
  vec2 gs = length(qp) > 0.0 ? qp / length(qp) : (q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
  gs *= sign(d.xy + 1e-9);
  float front = smoothstep(0.05, 0.4, d.z);
  float u = clamp(sdf / uMask.w, 0.0, 1.0);
  float m = 1.0 - u * u * (3.0 - 2.0 * u);
  float dm = (sdf > 0.0 && sdf < uMask.w) ? -6.0 * u * (1.0 - u) / uMask.w : 0.0;
  gxy = dm * gs * front;
  return m * front;
}

// Filaments: how close this point is to the capillary crease lines on the
// raised current bands (0..1), for the white water. Set by waterField.
float gFilament = 0.0;
// The raised current bands there (0..1), for their aerated look. Set by waterField.
float gBand = 0.0;
// The Thinking broad, medium and first fine noise values there (they steer the strands).
float gNM = 0.0, gNF = 0.0;
// The white-water streams (0..1): ribbons along level lines of the broad current.
float gCore = 0.0;
// The streams' helix coordinate (R) and its slope along the surface, for the strands.
float gHel = 0.0, gHs = 1.0;

// The water surface: height above R (a radius fraction) at unit direction d,
// with its 3D gradient (for exact normals) and the crest activity there.
//   fineAmp  amplitude of the fine capillary layer (geometry or normal detail)
//   fade     per-octave filter for the fine layer (0 removes an octave)
float waterField(vec3 d, float fineAmp, vec3 fade, out vec3 G, out float crestOut) {
  float f = clamp(uMix.x, 0.0, 1.0);
  float wl = 1.0 - f, wt = f;
  float wn = inversesqrt(wl * wl + wt * wt);   // keeps the blend's variance steady
  wl *= wn; wt *= wn;

  vec2 mg;
  float mask = logoMask(d, mg);
  // The mask's own slope is left out of the normals: where it fades the
  // waves out, the ramp it made acted as a prism and showed duplicate pieces
  // of the letters just outside the artwork. (The displacement keeps it.)
  vec3 gmask = vec3(0.0);
  float keep = 1.0 - uMaskReduce * mask;
  vec3 gkeep = -uMaskReduce * gmask;

  float b = 0.0, m = 0.0, fi = 0.0;
  vec3 gb = vec3(0.0), gm = vec3(0.0), gf = vec3(0.0);
  vec3 g;
  float crest = 0.0;
  vec3 gc = vec3(0.0);

  if (wl > 0.0) {
    float n = snoise(uML0 * d + uOL0, g); b += wl * n; gb += wl * (transpose(uML0) * g);
    n = snoise(uML1 * d + uOL1, g); m += wl * n; gm += wl * (transpose(uML1) * g);
    n = snoise(uML2 * d + uOL2, g); fi += wl * n; gf += wl * (transpose(uML2) * g);
  }

  float band = 0.0;
  vec3 gband = vec3(0.0);
  float fil = 0.0;
  float rib = 0.0;
  if (wt > 0.0) {
    // broad: two or three rolling bands, stretched along the flow
    float bt = snoise(uMT0 * d + uOT0, g);
    vec3 gbt = transpose(uMT0) * g;
    b += wt * bt; gb += wt * gbt;

    // the white-water streams: a loose helix round the vortex axis that
    // turns with the flow (one turn per 4 s, so it also climbs one pitch
    // along the axis), warped by the broad current, brighter where the
    // current is raised. Its level offset over its slope is a distance, so
    // each stream keeps its width as it wraps the sphere.
    vec3 vq = uVR * d;
    float rho = max(length(vq.xy), 0.08);
    float tw = uHelix.x * 0.5 / PI;
    float hel = vq.z + tw * atan(vq.y, vq.x) + 0.16 * bt;
    float hd = (fract(hel / uHelix.x + 0.5) - 0.5) * uHelix.x;
    float hs = sqrt(rho * rho + (tw / rho) * (tw / rho));
    float e1 = hd / (hs * uHelix.y);
    rib = exp(-e1 * e1) * (0.4 + 0.6 * smoothstep(-0.45, 0.35, bt));
    gHel = hel; gHs = hs;

    // the raised current bands (0..1): where folds, crests and white water gather
    float rb = clamp((bt + 0.25) / 0.6, 0.0, 1.0);
    band = rb * rb * (3.0 - 2.0 * rb);
    gband = (bt > -0.25 && bt < 0.35) ? (6.0 * rb * (1.0 - rb) / 0.6) * gbt : vec3(0.0);

    // medium: ridged folds, sheared along the flow by the broad current
    float th = uShear.x * bt;
    float c = cos(th), s = sin(th);
    vec3 w = rotZ(uMT1 * d, c, s);
    float nm = snoise(w + uOT1, g);
    gNM = nm;
    vec3 gnm = transpose(uMT1) * rotZT(g, c, s) + (uShear.x * dot(g, vec3(-w.y, w.x, 0.0))) * gbt;
    vec3 grm; float sm;
    float rm = ridged(nm, gnm, 0.0144 + 0.05 * mask, grm, sm);
    m += wt * rm; gm += wt * grm;

    // crests: lips along the fold lines on the bands, mostly where the water
    // turns away toward the silhouette (the side weight varies slowly; its
    // own gradient is left out)
    if (uMix.y > 0.0) {
      float u = clamp(sm / 0.16, 0.0, 1.0);
      float line = (1.0 - u) * (1.0 - u);
      vec3 gline = (sm < 0.16) ? (-2.0 * (1.0 - u) / 0.16) * ((nm / sm) * gnm) : vec3(0.0);
      float side = 0.35 + 0.65 * (1.0 - smoothstep(0.3, 0.85, d.z));
      crest = line * band * side;
      gc = (gline * band + line * gband) * side;
    }

    // fine: capillary creases riding on both larger layers
    float thf = uShear.y * (bt + 0.5 * rm);
    vec3 gthf = uShear.y * (gbt + 0.5 * grm);
    float cf = cos(thf), sf = sin(thf);
    vec3 wf = rotZ(uMT2 * d, cf, sf);
    float sum = 0.0, wsum = 0.0, a = 1.0, scale = 1.0, fsum = 0.0;
    vec3 gsum = vec3(0.0);
    for (int k = 0; k < 3; k++) {
      float fk = fade[k];
      if (fk > 0.0) {
        vec3 q = wf * scale + uOTF[k];
        float nf = snoise(q, g);
        if (k == 0) gNF = nf;
        vec3 gq = g * scale;                       // d n / d wf
        vec3 gnf = transpose(uMT2) * rotZT(gq, cf, sf) + dot(gq, vec3(-wf.y, wf.x, 0.0)) * gthf;
        vec3 grf; float sfk;
        float rf = ridged(nf, gnf, 0.0144, grf, sfk);
        sum += a * fk * rf; gsum += a * fk * grf;
        // the crease line itself: at least about a pixel wide, same energy when widened
        float sig = max(0.08, 1.2 * length(gnf) * uPxR / max(d.z, 0.2));
        float e = nf / sig;
        fsum += a * fk * (0.08 / sig) * exp(-e * e);
      }
      wsum += a;
      a *= 0.5; scale *= 2.0;
    }
    fi += wt * sum / wsum; gf += wt * gsum / wsum;
    fil = wt * fsum / wsum;
  }

  // Combine within the body limit: h = H tanh(raw / H), no hard clamp.
  // Folds gather on the raised bands; between them the water stays smoother,
  // and over the artwork they are never enriched.
  float fold = mix(1.0, 0.18 + 0.82 * band, wt);
  vec3 gfold = wt * 0.82 * gband;
  if (fold > 1.0) { float o = fold - 1.0; fold = 1.0 + o * (1.0 - mask); gfold = gfold * (1.0 - mask) - o * gmask; }
  float am = uAmp.y * keep * fold;
  vec3 gam = uAmp.y * (gkeep * fold + keep * gfold);
  // Gentle broad flow over the artwork (brief 5.2 keeps it, softened).
  float kb = 1.0 - 0.6 * mask;
  vec3 gkb = -0.6 * gmask;
  // Fine raspiness everywhere, richer on the current bands and the crests,
  // never enriched over the artwork.
  float rich = mix(1.0, 0.06 + 1.8 * band, wt) + 1.5 * crest;
  vec3 grich = wt * 1.8 * gband + 1.5 * gc;
  if (rich > 1.0) { float o = rich - 1.0; rich = 1.0 + o * (1.0 - mask); grich = grich * (1.0 - mask) - o * gmask; }
  // the fine layer: the finest creases tear thin letters, so they are kept lower over the artwork
  float kf = 1.0 - max(uMaskReduce, uMaskFine) * mask;
  vec3 gkf = -max(uMaskReduce, uMaskFine) * gmask;
  float af = fineAmp * kf * rich;
  vec3 gaf = fineAmp * (gkf * rich + kf * grich);
  // (the shading terms are held off the strokes themselves in the body shader)
  gFilament = fil * (0.2 + 0.8 * band) * (1.0 - 0.5 * mask);
  gBand = wt * band * (1.0 - 0.7 * mask);
  gCore = wt * rib * (1.0 - 0.5 * mask);
  float raw = uAmp.x * kb * b + am * m + af * fi;
  vec3 graw = uAmp.x * (kb * gb + gkb * b) + am * gm + gam * m + af * gf + gaf * fi;
  float H = uAmp.w;
  float tz = tanh(raw / H);
  float h = H * tz;
  vec3 gh = (1.0 - tz * tz) * graw;

  // Local crest extension beyond the body.
  float ckeep = 1.0 - mask;
  float ca = uMix.y * ckeep;
  float c3 = crest * crest * crest;
  h += ca * c3;
  gh += ca * 3.0 * crest * crest * gc - uMix.y * c3 * gmask;
  crestOut = crest * ckeep;

  // Gather mounds and merge ripples from the beads. Each is a small lens,
  // so over the artwork they are kept low (they tore the wordmark).
  float hb = 0.0;
  vec3 ghb = vec3(0.0);
  for (int i = 0; i < 24; i++) {
    if (i >= uBumpN) break;
    vec3 st = uBump[i].xyz;
    float c2 = max(0.0, 2.0 - 2.0 * dot(d, st));
    float w2 = uBumpS[i].x * uBumpS[i].x;
    float e = exp(-c2 / w2);
    if (e < 1e-3) continue;
    float amp = uBump[i].w;
    if (uBumpS[i].y == 0.0) {
      hb += amp * e;
      ghb += amp * e * (2.0 / w2) * st;
    } else {
      float r = sqrt(c2 + 1e-6);
      float K = uBumpS[i].y;
      float ph = K * r - uBumpS[i].z;
      float cw = cos(ph), sw = sin(ph);
      hb += amp * e * cw;
      ghb += amp * e * ((2.0 / w2) * cw * st + sw * K * st / r);
    }
  }
  float bk = 1.0 - 0.9 * mask;
  h += bk * hb;
  gh += bk * ghb - 0.9 * hb * gmask;

  G = gh;
  return h;
}

// Normal of the displaced sphere r(d) = 1 + h(d): n = (1 + h) d - tangential gradient.
vec3 surfaceNormal(vec3 d, float h, vec3 G) {
  return normalize((1.0 + h) * d - (G - dot(G, d) * d));
}

// ---- the studio the water reflects and refracts ----
// Fixed and unanimated (supplement 4). The visible backdrop is separate.
//
// One map makes it easy to place light where the calm reference has it:
//   ball image   where a calm water ball shows light arriving along d by
//                refraction. The ball inverts what is behind it; a ray through
//                image radius b leaves turned 2 (asin b - asin(b / 1.333))
//                from straight back, and tanh(2 angle) inverts that to within
//                0.01R. The caustic streaks are drawn in this space.
// It is only a way of describing directions: the distant light is one fixed
// function of direction, so every refraction, reflection and bead sees the
// same studio, and a moving surface bends it as real water would. The white
// light cards are near, real rectangles (studioCards).

const vec3 NAVY = vec3(0.00100, 0.00604, 0.01228);   // #03121D in linear light
const vec3 WHITE = vec3(1.0, 0.985, 0.96);
const vec3 CAUSTIC = vec3(0.30, 0.78, 1.0);   // streak cores
const vec3 CGLOW = vec3(0.0, 0.30, 0.55);      // their soft glow (no red: the water stays clear teal)
const vec3 EDGE = vec3(0.026, 0.215, 0.36);    // the cyan surround at the very rim
const vec3 PALE = vec3(0.55, 0.85, 1.0);

// One wavy caustic ribbon in the ball image: y = y0 + slope x + curve x^2 +
// two waves, fading in and out at its ends. It swells and thins along its
// length and now and then splits into two strands, with a bright core and a
// soft glow. Returns (core, glow).
//   a  y0, slope, curve, width      b  amplitude, wavenumber, phase, second amplitude      r  x start, x end
vec2 caustic(vec2 p, vec4 a, vec4 b, vec2 r) {
  float x = p.x;
  float k2 = 2.3 * b.y, f2 = 1.7 * b.z;
  float y = a.x + (a.y + a.z * x) * x + b.x * sin(b.y * x + b.z) + b.w * sin(k2 * x + f2);
  float dy = a.y + 2.0 * a.z * x + b.x * b.y * cos(b.y * x + b.z) + b.w * k2 * cos(k2 * x + f2);
  float dist = (p.y - y) * inversesqrt(1.0 + dy * dy);
  float w = a.w * (0.65 + 0.35 * (1.0 + sin(1.9 * b.y * x + 2.2 * b.z + 0.7)));
  float sep = 0.03 * max(0.0, sin(0.8 * b.y * x + 3.1 * b.z));
  float split = smoothstep(0.0, 0.012, sep);
  float we = max(w, 0.7 * uPxR);
  float q1 = (dist - 0.4 * sep) / we, q2 = (dist + 0.6 * sep) / we;
  float core = (w / we) * ((1.0 - 0.3 * split) * exp(-q1 * q1) + 0.55 * split * exp(-q2 * q2));
  float glow = 0.22 * exp(-dist * dist / (9.0 * w * w));
  float ends = smoothstep(r.x, r.x + 0.14, x) * (1.0 - smoothstep(r.y - 0.14, r.y, x));
  float knots = 0.62 + 0.38 * sin(4.7 * b.y * x + 2.9 * b.z + 1.3);
  return vec2(core * knots, glow) * ends;
}

// A caustic running round the inside of the rim (the thick glassy wall of a
// real water ball): radius r0 wandering by two waves, broken into stretches.
// Integer wavenumbers keep it seamless round the circle.
vec2 rimCaustic(vec2 p, float r0, float amp, float k, float ph, float w) {
  float rad = length(p);
  float phi = atan(p.y, p.x);
  float rr = r0 + amp * sin(k * phi + ph) + 0.5 * amp * sin((2.0 * k + 1.0) * phi + 1.7 * ph);
  float dist = rad - rr;
  float we = max(w, 0.7 * uPxR);
  float q = dist / we;
  float seg = smoothstep(-0.3, 0.7, sin((k + 2.0) * phi + 2.3 * ph));
  return vec2((w / we) * exp(-q * q), 0.25 * exp(-dist * dist / (9.0 * w * w))) * seg;
}

// A light card in the studio: a soft-edged rounded window (flat top, order-4
// falloff) at a real position, facing the water. Because it is near, the ray
// reflected off the front and the ray refracted out of the back (parallel,
// but well apart) do not both reach it, as in a real studio.
//   c  centre      n  the direction it faces (toward the water)      u  its long axis
//   hs half sizes along u and n x u
float card(vec3 q, vec3 d, vec3 c, vec3 n, vec3 u, vec2 hs) {
  float dn = dot(d, n);
  if (dn > -1e-3) return 0.0;
  float t = dot(c - q, n) / dn;
  if (t <= 0.0) return 0.0;
  vec3 x = q + t * d - c;
  vec2 k = vec2(dot(x, u), dot(x, cross(n, u))) / hs;
  float e = dot(k, k);
  return exp(-e * e);                       // a rounded window with a soft edge
}

// The cards, placed so the calm water shows them where the reference has its
// window highlights: the long window across the top, one upper left, a small
// one on the left, and the restrained cool side light on the right.
vec3 studioCards(vec3 q, vec3 d) {
  vec3 c = vec3(0.0);
  // placed by solving for the reference highlights (2.5R out along each reflected ray)
  c += WHITE * 16.0 * card(q, d, vec3(0.473, 3.152, -0.184), vec3(-0.141, -0.941, 0.309), vec3(0.987, -0.157, -0.026), vec2(1.14, 0.384));
  c += WHITE * 13.0 * card(q, d, vec3(-2.272, 1.844, -0.990), vec3(0.633, -0.514, 0.579), vec3(0.632, 0.775, -0.003), vec2(0.447, 0.424));
  c += WHITE * 14.0 * card(q, d, vec3(-2.903, 0.717, -0.850), vec3(0.821, -0.203, 0.533), vec3(0.236, 0.972, 0.006), vec2(0.37, 0.344));
  c += PALE * 3.0 * card(q, d, vec3(2.639, 0.0, -1.457), vec3(-0.684, 0.0, 0.730), vec3(0.0, 1.0, 0.0), vec2(0.508, 0.221));
  return c;
}

vec3 envStudio(vec3 d) {
  float ang = acos(clamp(-d.z, -1.0, 1.0));          // angle from straight behind
  vec2 az = d.xy / (length(d.xy) + 1e-6);            // azimuth round "behind"
  // Deep teal straight behind (the middle of the water), brightening to cyan
  // toward the sides (its rim), dim in front. Measured from the calm
  // reference through the ball map: middle (1, 43, 62), rim (40, 123, 156).
  vec3 c = mix(vec3(0.0003, 0.022, 0.044), vec3(0.004, 0.065, 0.14), smoothstep(0.3, 0.75, ang));
  c = mix(c, vec3(0.018, 0.19, 0.36), smoothstep(0.65, 1.2, ang));
  c = mix(c, vec3(0.002, 0.018, 0.034), smoothstep(1.6, 2.1, ang));
  c *= 1.0 + 0.15 * az.x;                            // the left of the ball a little brighter

  // Caustic streaks, mostly above and below the logo, clear of the artwork.
  if (ang < 1.3) {
    vec2 p = -tanh(2.0 * ang) * az;
    vec2 s = vec2(0.0);
    s += 1.00 * caustic(p, vec4(0.62, -0.03, -0.22, 0.012), vec4(0.045, 5.5, 0.3, 0.018), vec2(-0.80, 0.78));
    s += 0.70 * caustic(p, vec4(0.50, 0.05, -0.15, 0.010), vec4(0.040, 4.2, 2.0, 0.015), vec2(-0.62, 0.66));
    s += 0.50 * caustic(p, vec4(0.86, 0.00, -0.30, 0.008), vec4(0.025, 6.0, 4.4, 0.010), vec2(-0.45, 0.45));
    s += 0.90 * caustic(p, vec4(0.06, -0.14, 0.00, 0.013), vec4(0.040, 7.0, 1.0, 0.012), vec2(-1.00, -0.40));
    s += 0.85 * caustic(p, vec4(-0.10, 0.08, 0.00, 0.012), vec4(0.050, 6.5, 2.5, 0.015), vec2(0.30, 1.00));
    s += 1.00 * caustic(p, vec4(-0.64, 0.03, 0.28, 0.012), vec4(0.045, 5.0, 0.9, 0.020), vec2(-0.80, 0.82));
    s += 0.85 * caustic(p, vec4(-0.76, -0.02, 0.24, 0.011), vec4(0.040, 6.3, 2.8, 0.015), vec2(-0.68, 0.72));
    s += 0.75 * caustic(p, vec4(-0.88, 0.02, 0.20, 0.010), vec4(0.030, 7.4, 4.1, 0.012), vec2(-0.50, 0.56));
    s += 0.60 * caustic(p, vec4(-0.62, -0.45, 0.00, 0.010), vec4(0.030, 8.0, 5.2, 0.010), vec2(-0.95, -0.45));
    s += 0.60 * caustic(p, vec4(0.22, 0.15, 0.00, 0.010), vec4(0.030, 7.0, 3.6, 0.010), vec2(0.52, 0.98));
    // the glassy wall just inside the rim
    s += 0.70 * rimCaustic(p, 0.905, 0.012, 3.0, 1.0, 0.006);
    s += 0.90 * rimCaustic(p, 0.945, 0.010, 5.0, 2.6, 0.005);
    s += 0.60 * rimCaustic(p, 0.975, 0.006, 4.0, 4.1, 0.004);
    float art = (1.0 - smoothstep(0.40, 0.52, abs(p.x))) * (1.0 - smoothstep(0.42, 0.54, abs(p.y)));
    s *= (1.0 - 0.75 * art) * (1.0 - smoothstep(1.1, 1.3, ang));
    c += CAUSTIC * s.x + CGLOW * s.y;
  }

  return c;
}

vec3 checker(vec2 p) {
  vec2 k = floor(p * 4.0);
  float a = mod(k.x + k.y, 2.0);
  return mix(vec3(0.02, 0.05, 0.09), vec3(0.55, 0.62, 0.70), a);
}

// Light arriving along direction d from a point q (q only matters for the
// checkerboard wall, which is a plane at z = -3).
vec3 envAt(vec3 q, vec3 d) {
  if (uCheck == 1) {
    if (d.z < -1e-3) {
      float t = (-3.0 - q.z) / d.z;
      return checker((q + t * d).xy);
    }
    return vec3(0.02, 0.05, 0.09);
  }
  return envStudio(d) + studioCards(q, d);
}

float schlick(float cosT, float f0) {
  float x = clamp(1.0 - cosT, 0.0, 1.0);
  float x2 = x * x;
  return f0 + (1.0 - f0) * x2 * x2 * x;
}

// Water highlights roll off above the knee; values below it are untouched.
uniform float uKnee;
vec3 softClip(vec3 c) {
  vec3 over = max(c - uKnee, 0.0);
  float room = 1.0 - uKnee;
  return min(c, vec3(uKnee)) + room * (1.0 - exp(-over / room));
}
vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
`;

/** Camera uniforms: a rotation (identity unless inspecting) and the orthographic half span. */
const CAMERA = /* glsl */ `
uniform mat3 uView;     // world -> view rotation
uniform vec2 uHalf;     // half view span in R (x, y)
uniform vec3 uRd;       // world direction the camera looks along
vec4 project(vec3 p) {
  vec3 v = uView * p;
  return vec4(v.x / uHalf.x, v.y / uHalf.y, -v.z * 0.5, 1.0);
}
`;

export const BG_VS = /* glsl */ `#version 300 es
precision highp float;
out vec2 vNdc;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  vNdc = p;
  gl_Position = vec4(p, 1.0, 1.0);
}
`;

export const BG_FS = /* glsl */ `#version 300 es
${COMMON}
${CAMERA}
in vec2 vNdc;
out vec4 outColor;
uniform vec3 uBackdrop;   // linear
uniform vec3 uHalo;       // linear glow just outside the rim (zero: none)
uniform int uHaloOnly;    // 1: transparent canvas, the glow alone
void main() {
  vec2 xy = vNdc * uHalf;                    // view-space position in R
  // A restrained glow round the water, fading over about 0.15R.
  float r = max(length(xy) - 1.0, 0.0);
  vec3 halo = uHalo * (0.75 * exp(-r / 0.05) + 0.25 * exp(-r / 0.15));
  if (uHaloOnly == 1) {
    // Premultiplied: over a dark page this shows the same glow.
    vec3 g = toSrgb(halo);
    float a = clamp(2.0 * max(g.g, g.b), 0.0, 0.45);
    outColor = vec4(min(g, vec3(a)), a);
    return;
  }
  vec3 c;
  if (uCheck == 1) {
    // the wall behind, seen along the camera ray
    vec3 o = transpose(uView) * vec3(xy, 5.0);
    float t = (-3.0 - o.z) / uRd.z;
    c = checker((o + t * uRd).xy);
  } else {
    float r2 = dot(xy, xy) / 2.56;           // 1 at the frame edge
    c = uBackdrop * (1.18 - 0.42 * r2) + halo;   // quiet vignette
  }
  outColor = vec4(toSrgb(c), 1.0);
}
`;

export const BODY_VS = /* glsl */ `#version 300 es
${COMMON}
${CAMERA}
layout(location = 0) in vec3 aDir;
out vec3 vPos;
out vec3 vDir;
void main() {
  vec3 G; float crest;
  float h = waterField(aDir, uAmp.z, vec3(1.0, 0.0, 0.0), G, crest);
  vec3 p = aDir * (1.0 + h);
  vPos = p;
  vDir = aDir;
  gl_Position = project(p);
}
`;

export const BODY_FS = /* glsl */ `#version 300 es
${COMMON}
${CAMERA}
in vec3 vPos;
in vec3 vDir;
out vec4 outColor;

uniform float uIor;
uniform float uF0;
uniform vec3 uSigma;          // absorption per R (from the attenuation colour and distance)
uniform vec3 uFineFade;       // fine octave filter for this pixel size
uniform int uBackNormals;     // 1: displaced normals at the exit point too
uniform sampler2D uLogo;      // the exact artwork, premultiplied in sRGB, mipmapped
uniform vec4 uLogoRect;       // world centre x, y and half width, half height of the artwork
uniform vec4 uLogoUV;         // its texture rectangle u0, v0, u1, v1 (no clamping beyond it)
uniform vec2 uLogoGrad;       // texture footprint of one pixel, for steady filtering
uniform float uLogoZ;
uniform float uLogoLight;
uniform float uLogoSlope;
uniform float uFoam;
uniform float uWhite;
uniform float uAer;
uniform float uNearLod;       // mip level that blurs the artwork's alpha over about 0.07R
uniform float uTurbid;        // how much the churned Thinking water dims its transmitted image

// One family of white-water strands: lines one spacing apart, at least a
// pixel wide (same energy when widened). When they come closer than a few
// pixels they blend into their average brightness, so the band keeps its
// light without a moire.
float strand(float x, float pxu) {
  float dist = abs(fract(x + 0.5) - 0.5);
  float lw = 0.14;
  float we = max(lw, 0.6 * pxu);
  float q = dist / we;
  float line = (lw / we) * exp(-q * q);
  return mix(lw * 1.7725, line, smoothstep(2.5, 4.5, 1.0 / pxu));
}

// White-water strands inside the streams: level lines of the helix itself,
// so they run exactly along each stream and stream with it (their spacings
// divide the pitch, so they close up across the helix's seam). A second and
// third family are bent by the medium folds, so they braid across the
// first; the fine layer breaks them into long dashes. hel and its slope hs
// come from waterField, px is one pixel (R).
float flowStrands(float hel, float nm, float nf, float hs, float px) {
  float p1 = uHelix.x / 16.0, p2 = uHelix.x / 32.0, p3 = uHelix.x / 64.0;
  float s = strand(hel / p1, px * hs / p1);
  s += 0.8 * strand((hel + 0.025 * nm + 0.007) / p2, px * (hs + 0.15) / p2);
  s += 0.3 * strand((hel + 0.05 * nm - 0.002 + 0.006 * nf) / p3, px * (hs + 0.5) / p3);
  return s * smoothstep(-0.35, 0.3, nf);
}

// How near a point on the logo plane is to the artwork's own strokes (0..1):
// its alpha blurred by the mip chain. The white water keeps clear of the
// letters this way, without a window round the whole lockup.
float logoNear(vec2 xy) {
  vec2 rel = (xy - uLogoRect.xy) / uLogoRect.zw;
  vec2 o = max(abs(rel) - 1.0, 0.0);
  float box = 1.0 - smoothstep(0.0, 0.12, max(o.x, o.y));
  if (box <= 0.0) return 0.0;
  vec2 uv = vec2(mix(uLogoUV.x, uLogoUV.z, rel.x * 0.5 + 0.5), mix(uLogoUV.y, uLogoUV.w, 0.5 - rel.y * 0.5));
  return box * smoothstep(0.01, 0.15, textureLod(uLogo, uv, uNearLod).a);
}

// The far side of the water along ray o + t r, from inside: a sphere of the
// local radius, refined once with the field at the first estimate.
float exitT(vec3 o, vec3 r, float rad) {
  float b = dot(o, r);
  float c = dot(o, o) - rad * rad;
  float disc = b * b - c;
  if (disc < 0.0) return max(0.0, -2.0 * b);
  return max(0.0, -b + sqrt(disc));
}

vec4 sampleLogo(vec2 xy, out bool inside) {
  vec2 rel = (xy - uLogoRect.xy) / uLogoRect.zw;      // -1..1 inside the artwork
  inside = abs(rel.x) <= 1.0 && abs(rel.y) <= 1.0;
  if (!inside) return vec4(0.0);
  vec2 uv = vec2(mix(uLogoUV.x, uLogoUV.z, rel.x * 0.5 + 0.5), mix(uLogoUV.y, uLogoUV.w, 0.5 - rel.y * 0.5));
  vec4 t = textureGrad(uLogo, uv, vec2(uLogoGrad.x, 0.0), vec2(0.0, uLogoGrad.y));
  if (t.a <= 0.0) return vec4(0.0);
  // stored premultiplied in sRGB: undo, decode, premultiply in linear
  vec3 srgb = clamp(t.rgb / t.a, 0.0, 1.0);
  vec3 lin = mix(srgb / 12.92, pow((srgb + 0.055) / 1.055, vec3(2.4)), step(0.04045, srgb));
  return vec4(lin * t.a, t.a);
}

void main() {
  vec3 rd = uRd;
  vec3 d = normalize(vDir);
  vec3 G; float crest;
  float h = waterField(d, uMix.z, uFineFade, G, crest);
  float aer = gBand;                      // read before the back surface overwrites them
  float core = gCore;
  float fil = gFilament;
  float str = core * flowStrands(gHel, gNM, gNF, gHs, uPxR / max(d.z, 0.25));
  vec3 N = surfaceNormal(d, h, G);
  float facing = dot(N, rd);
  if (facing > -0.02) N = normalize(N - (facing + 0.02) * rd);   // keep it facing the camera
  vec3 P = vPos;

  // Front surface: reflection and refraction into the water.
  float cosi = -dot(rd, N);
  float F = schlick(cosi, uF0);
  vec3 refl = envAt(P, reflect(rd, N));
  vec3 T1 = refract(rd, N, 1.0 / uIor);

  // Far side of the water.
  float tx = exitT(P, T1, 1.0);
  vec3 Q = P + tx * T1;
  vec3 dB = normalize(Q);
  vec3 GB; float crestB;
  float hB = waterField(dB, uAmp.z, vec3(uBackNormals == 1 ? 1.0 : 0.0, 0.0, 0.0), GB, crestB);
  tx = exitT(P, T1, 1.0 + hB);
  Q = P + tx * T1;
  dB = normalize(Q);
  vec3 NB = uBackNormals == 1 ? surfaceNormal(dB, hB, GB) : dB;
  if (dot(NB, T1) < 0.02) NB = normalize(NB + (0.02 - dot(NB, T1)) * T1);

  // The logo plane, partway through the liquid.
  vec4 logo = vec4(0.0);
  float tl = -1.0;
  float near = 0.0;
  if (T1.z < -1e-4 && P.z > uLogoZ) {
    tl = (uLogoZ - P.z) / T1.z;
    if (tl < tx) {
      bool inside;
      vec3 hp = P + tl * T1;
      near = logoNear(hp.xy);
      logo = sampleLogo(hp.xy, inside);
      float lit = uLogoLight * (1.0 + uLogoSlope * hp.y);
      logo.rgb *= lit * exp(-uSigma * tl);
    }
  }

  // Out through the back, or a total internal reflection and one more pass.
  vec3 T2 = refract(T1, -NB, uIor);
  vec3 trans;
  float path = tx;
  if (dot(T2, T2) < 1e-6) {
    vec3 R1 = reflect(T1, -NB);
    float t2 = exitT(Q, R1, 1.0 + hB);
    vec3 Q2 = Q + t2 * R1;
    vec3 N2 = normalize(Q2);
    vec3 T3 = refract(R1, -N2, uIor);
    path += t2;
    trans = dot(T3, T3) < 1e-6 ? envAt(Q2, R1) * 0.6 : envAt(Q2, T3) * (1.0 - schlick(dot(T3, N2), uF0));
  } else {
    float Fb = schlick(dot(T2, NB), uF0);
    trans = envAt(Q, T2) * (1.0 - Fb);
    // one internal reflection, the faint inner ring of a real water ball
    if (uBackNormals == 1 && Fb > 0.03) {
      vec3 R1 = reflect(T1, -NB);
      float t2 = exitT(Q, R1, 1.0 + hB);
      vec3 Q2 = Q + t2 * R1;
      vec3 T3 = refract(R1, -normalize(Q2), uIor);
      if (dot(T3, T3) > 1e-6) trans += Fb * envAt(Q2, T3) * exp(-uSigma * t2);
    }
  }
  trans *= exp(-uSigma * path);
  // Churned Thinking water is turbid: bubbles scatter light out of the
  // transmitted image, most on the raised bands, so the deep water between
  // the streams reads darker. The white water below returns that light where
  // the streams are. (An approximation; listed in the usage note.)
  // (red goes first: the churned path through the water is longer)
  trans *= max(vec3(0.0), 1.0 - uTurbid * (0.55 + 0.45 * aer) * vec3(1.4, 1.0, 0.85));
  // Right beside the artwork's strokes, bright light refracted through the
  // ball (a studio card seen through a tilted back surface) read as a smear
  // of the letter itself; there it is rolled off softly, the deep blue kept.
  trans = mix(trans, trans / (1.0 + 2.5 * trans), near);

  // Aerated water at the crests: a little whiter where the lips are.
  float foam = uFoam * smoothstep(0.25, 0.9, crest);
  vec3 foamCol = vec3(0.30, 0.72, 1.0) * foam;
  // White water (Thinking): the aerated streams along the current, their
  // strands, and the capillary crease network catching light the mirror
  // normals cannot carry (finer than a pixel). Intensity first, colour from
  // it: faint white water stays a deep cyan-blue and only the densest
  // strands turn near white. Clear of the artwork's strokes; seen edge-on at
  // the rim the aerated layer is longer along the view, so it thickens.
  float edgeOn = 1.0 + 1.6 * pow(1.0 - clamp(d.z, 0.0, 1.0), 3.0);
  // only the crease lines themselves: their faint, dense remainder would lift the deep blue
  float filC = fil * smoothstep(0.08, 0.35, fil);
  float W = (uWhite * (1.9 * filC + 2.6 * str) + uAer * 0.6 * core * core) * (1.0 - near) * edgeOn;
  vec3 whiteCol = W * mix(vec3(0.02, 0.36, 1.0), vec3(0.58, 0.85, 1.0), smoothstep(0.4, 1.4, W));

  vec3 water = (1.0 - F) * (1.0 - logo.a) * trans + F * refl + foamCol + (1.0 - logo.a) * whiteCol;
  // Edge light: the outermost sliver of the rim takes the cyan surround. (A
  // real ball's grazing reflection is darker there; this follows the
  // reference keyframes and is listed among the approximations.)
  float graze = smoothstep(0.80, 0.93, 1.0 - cosi) * smoothstep(0.6, 0.85, 1.0 + dot(rd, d));
  water = mix(water, EDGE, 0.85 * graze);
  vec3 logoTerm = (1.0 - F) * logo.rgb;
  // Screen the water over the exact logo so the artwork's colours stay
  // exact where the water adds nothing, and highlights never clip harshly.
  vec3 col = 1.0 - (1.0 - logoTerm) * (1.0 - softClip(water));
  outColor = vec4(toSrgb(col), 1.0);
}
`;


/** What a bead sees: the studio, and the lit water body itself. */
const BEAD_ENV = /* glsl */ `
// A bead beside the churning body sees its light: rays from the bead that
// meet the sphere return the body's own glow (beads fly only while Thinking).
// This gives the readable curved rims and crescents of real drops next to lit
// water; the studio alone left them dark dots on the navy.
uniform vec3 uBodyGlow;
vec3 beadEnv(vec3 c, vec3 dir) {
  vec3 e = envAt(c, dir);
  float b = dot(c, dir);
  float cc = dot(c, c) - 1.0;
  float disc = b * b - cc;
  if (cc <= 0.0 || b >= 0.0 || disc <= 0.0) return e;
  // soft at the body's edge, as seen from the bead
  return mix(e, uBodyGlow, smoothstep(0.0, 0.12, disc));
}
`;

/** Beads, necks and wisps: impostor spheres of water. */
export const SPRITE_VS = /* glsl */ `#version 300 es
${COMMON}
${CAMERA}
${BEAD_ENV}
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aS0;   // xyz anchor direction on the sphere, w offset along the surface normal (R)
layout(location = 2) in vec4 aS1;   // x radius (R), y alpha, z offset along the flow (R), w flags (1: wisp, scaled by crest)
uniform float uPxPerR;              // device pixels per R
uniform float uMinPx;               // minimum drawn radius in device pixels
uniform float uFrontAlpha;
uniform float uIor;
uniform float uF0;
out vec2 vUv;
out float vDrawPx;
out float vAlpha;
out float vDepth;
out float vRview;
out vec3 vAvg;
out float vSmall;
out vec3 vCentre;

vec3 beadShade(vec3 n, vec3 rd, vec3 centre) {
  float F = schlick(-dot(rd, n), uF0);
  vec3 refl = beadEnv(centre, reflect(rd, n));
  vec3 T1 = refract(rd, n, 1.0 / uIor);
  vec3 e = n + T1 * (-2.0 * dot(n, T1));        // chord through a unit ball
  vec3 T2 = refract(T1, -normalize(e), uIor);
  vec3 trans = dot(T2, T2) < 1e-6 ? vec3(0.0) : beadEnv(centre, T2);
  return F * refl + (1.0 - F) * trans;
}

void main() {
  vec3 A = normalize(aS0.xyz);
  vec3 G; float crest;
  float h = waterField(A, uAmp.z, vec3(1.0, 0.0, 0.0), G, crest);
  vec3 N = surfaceNormal(A, h, G);
  bool wisp = aS1.w > 0.5;
  float grow = wisp ? mix(0.55, 1.0, smoothstep(0.05, 0.5, crest)) : 1.0;
  vec3 T = normalize(cross(uAxis, A) + 1e-6);
  vec3 C = A * (1.0 + h) + N * (aS0.w * grow) + T * (aS1.z * grow);
  float r = aS1.x * (wisp ? mix(0.35, 1.0, grow) : 1.0);

  float rpx = r * uPxPerR;
  float drawR = max(r, uMinPx / uPxPerR);
  float energy = clamp((rpx * rpx) / (uMinPx * uMinPx), 0.0, 1.0);
  float margin = 1.25 / uPxPerR;
  vec3 cv = uView * C;
  vec2 corner = aCorner * (drawR + margin);
  gl_Position = vec4((cv.xy + corner) / uHalf, -cv.z * 0.5, 1.0);
  vUv = aCorner * (drawR + margin) / drawR;
  vDrawPx = drawR * uPxPerR;
  vCentre = C;
  vDepth = cv.z;
  vRview = drawR;

  // In front of the body: lighter, so the water behind it shows.
  float inside = 1.0 - smoothstep(0.92, 1.04, length(cv.xy));
  float front = step(0.0, cv.z) * inside;
  vAlpha = aS1.y * energy * mix(1.0, uFrontAlpha, front);

  // Small beads: the average look of the whole bead, so a one-pixel bead
  // is a steady wet glint rather than whichever sample its centre hits.
  vSmall = 1.0 - smoothstep(1.4, 3.0, rpx);
  vAvg = vec3(0.0);
  if (vSmall > 0.0) {
    vec3 rdv = uRd;
    mat3 inv = transpose(uView);
    vec3 acc = beadShade(inv * vec3(0.0, 0.0, 1.0), rdv, C) * 1.0;
    float wsum = 1.0;
    for (int i = 0; i < 6; i++) {
      float a = float(i) * 1.0472;
      vec2 p1 = 0.58 * vec2(cos(a), sin(a));
      vec2 p2 = 0.93 * vec2(cos(a + 0.5236), sin(a + 0.5236));
      acc += 1.6 * beadShade(inv * vec3(p1, sqrt(1.0 - dot(p1, p1))), rdv, C);
      acc += 2.2 * beadShade(inv * vec3(p2, sqrt(1.0 - dot(p2, p2))), rdv, C);
      wsum += 3.8;
    }
    vAvg = acc / wsum;
  }
}
`;

export const SPRITE_FS = /* glsl */ `#version 300 es
${COMMON}
${CAMERA}
${BEAD_ENV}
in vec2 vUv;
in float vDrawPx;
in float vAlpha;
in float vDepth;
in float vRview;
in vec3 vAvg;
in float vSmall;
in vec3 vCentre;
uniform float uIor;
uniform float uF0;
out vec4 outColor;

vec3 beadShadeF(vec3 n, vec3 rd, vec3 centre) {
  float F = schlick(-dot(rd, n), uF0);
  vec3 refl = beadEnv(centre, reflect(rd, n));
  vec3 T1 = refract(rd, n, 1.0 / uIor);
  vec3 e = n + T1 * (-2.0 * dot(n, T1));
  vec3 T2 = refract(T1, -normalize(e), uIor);
  vec3 trans = dot(T2, T2) < 1e-6 ? vec3(0.0) : beadEnv(centre, T2);
  return F * refl + (1.0 - F) * trans;
}

void main() {
  float r = length(vUv);
  float aa = 1.0 / max(vDrawPx, 0.5);
  float cov = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, r);
  if (cov <= 0.002 || vAlpha <= 0.0) discard;
  vec2 uv = vUv / max(r, 1.0);
  float nz = sqrt(max(0.0, 1.0 - dot(uv, uv)));
  mat3 inv = transpose(uView);
  vec3 n = inv * vec3(uv, nz);
  vec3 col = vSmall < 1.0 ? beadShadeF(n, uRd, vCentre) : vec3(0.0);
  col = mix(col, vAvg, vSmall);
  // Size-aware detail. A bead's rim and its glints of the studio cards are
  // far finer than a pixel at interface sizes, so the exact optics alone left
  // the spray as dark dots. Each bead keeps a rim at least about a pixel wide,
  // lit by the water beside it, and steady key-light glints where the cards
  // reflect (top, upper left), as resolved points rather than whichever
  // sample they happen to hit. (An approximation; listed in the usage note.)
  float px = 1.0 / max(vDrawPx, 0.5);                 // one pixel, in bead radii
  float rw = max(0.14, 1.1 * px);
  float q = (r - (1.0 - 0.7 * rw)) / (0.6 * rw);
  float ring = exp(-q * q);
  float gw = max(0.16, 0.9 * px);
  vec2 g1 = (uv - vec2(0.1, 0.62)) / gw;
  vec2 g2 = (uv - vec2(-0.55, 0.42)) / (0.85 * gw);
  float glint = exp(-dot(g1, g1)) + 0.6 * exp(-dot(g2, g2));
  col += uBodyGlow * 1.5 * ring + vec3(0.72, 0.9, 1.0) * 0.85 * glint * step(0.001, uBodyGlow.b);
  float a = cov * vAlpha;
  // depth of the bead's own front surface
  float z = vDepth + vRview * nz;
  gl_FragDepth = clamp(0.5 * (-z * 0.5) + 0.5, 0.0, 1.0);
  outColor = vec4(toSrgb(softClip(col)) * a, a);
}
`;
