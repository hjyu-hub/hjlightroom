'use strict';
/* ---------- GPU 보정 엔진 (WebGL2) ----------
 * 톤·색 연산(로그 휘도 기반 밝은/어두운 영역, 가이드 필터 베이스, OkLab 색상 혼합·색 보정,
 * 라이트룸 내보내기에 맞춰 적합된 대비·검정 계열 곡선, 비네팅·그레인 등)의 수식과 상수는
 * LightCraft (https://github.com/storytold/lightcraft) 의 crates/pipeline 을 WebGL 로 옮긴 것이다.
 *   Copyright (c) 2026 ArtCraft Team and the LightCraft contributors — MIT License
 *   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
 *   associated documentation files (the "Software"), to deal in the Software without restriction,
 *   including without limitation the rights to use, copy, modify, merge, publish, distribute,
 *   sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
 *   furnished to do so, subject to the following conditions: The above copyright notice and this
 *   permission notice shall be included in all copies or substantial portions of the Software.
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
 * 이 파일은 그 포팅본이며 원본에서 수정되었다(렌즈 블러·마스크 합성·GPU 패스 구성은 별도 구현). */
const HUES = ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'];
const MIXER_HUES = [0, 30, 60, 120, 180, 225, 270, 315];
const MASK_KEYS = ['exposure', 'temp', 'tint', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'texture', 'clarity', 'dehaze', 'saturation', 'hue'];

/* ----- 색 공간 수학 (행 우선 3×3) ----- */
const M3 = {
  mul: (a, b) => a.map((r, i) => [0, 1, 2].map(j => a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j])),
  app: (m, v) => m.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]),
  inv(m) {
    const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2];
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
    return [[A / det, (c * h - b * i) / det, (b * f - c * e) / det], [B / det, (a * i - c * g) / det, (c * d - a * f) / det], [C / det, (b * g - a * h) / det, (a * e - b * d) / det]];
  },
  diag: (x, y, z) => [[x, 0, 0], [0, y, 0], [0, 0, z]],
  gl: m => new Float32Array([m[0][0], m[1][0], m[2][0], m[0][1], m[1][1], m[2][1], m[0][2], m[1][2], m[2][2]]),
};
const xyz = ([x, y]) => [x / y, 1, (1 - x - y) / y];
function rgbXyz(p, w) {
  const P = [0, 1, 2].map(r => p.map(q => xyz(q)[r])), s = M3.app(M3.inv(P), xyz(w));
  return P.map(r => r.map((v, j) => v * s[j]));
}
const D65 = [0.3127, 0.3290], D50 = [0.3457, 0.3585];
const BRAD = [[0.8951, 0.2664, -0.1614], [-0.7502, 1.7135, 0.0367], [0.0389, -0.0685, 1.0296]];
function bradford(src, dst) { const s = M3.app(BRAD, xyz(src)), d = M3.app(BRAD, xyz(dst)); return M3.mul(M3.mul(M3.inv(BRAD), M3.diag(d[0] / s[0], d[1] / s[1], d[2] / s[2])), BRAD); }
const X_SRGB = rgbXyz([[0.64, 0.33], [0.30, 0.60], [0.15, 0.06]], D65);
const X_2020 = rgbXyz([[0.708, 0.292], [0.170, 0.797], [0.131, 0.046]], D65);
const X_PRO = rgbXyz([[0.7347, 0.2653], [0.1596, 0.8404], [0.0366, 0.0001]], D50);
const S2R = M3.mul(M3.inv(X_2020), X_SRGB), R2S = M3.inv(S2R);
const TO_PRO = M3.mul(M3.inv(X_PRO), M3.mul(bradford(D65, D50), X_2020)), FROM_PRO = M3.inv(TO_PRO);
const TO_LMS = M3.mul([[0.8189330101, 0.3618667424, -0.1288597137], [0.0329845436, 0.9293118715, 0.0361456387], [0.0482003018, 0.2643662691, 0.6338517070]], X_2020), FROM_LMS = M3.inv(TO_LMS);
const TO_LAB = [[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]], FROM_LAB = M3.inv(TO_LAB);
const oklab = c => M3.app(TO_LAB, M3.app(TO_LMS, c).map(Math.cbrt));
const unoklab = l => M3.app(FROM_LMS, M3.app(FROM_LAB, l).map(v => v * v * v));
const srgbDec = e => (e <= 0.04045 ? e / 12.92 : Math.pow((e + 0.055) / 1.055, 2.4));
function hsv2rgbJS(h, s, v) { const f = n => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)]; }
function okHueOfSrgbHue(deg) { const lab = oklab(M3.app(S2R, hsv2rgbJS((((deg / 360) % 1) + 1) % 1, 1, 1).map(srgbDec))); return Math.atan2(lab[2], lab[1]); }
const BAND_H = MIXER_HUES.map(okHueOfSrgbHue), SKIN_H = okHueOfSrgbHue(25);

/* 색온도·색조 (상대 눈금: 6500K/0 = 촬영 당시) → 선형 Rec.2020 행렬 */
function kimXy(t) {
  t = Math.min(25000, Math.max(1667, t)); const t2 = t * t, t3 = t2 * t;
  const x = t <= 4000 ? -0.2661239e9 / t3 - 0.2343589e6 / t2 + 0.8776956e3 / t + 0.179910 : -3.0258469e9 / t3 + 2.1070379e6 / t2 + 0.2226347e3 / t + 0.240390;
  const x2 = x * x, x3 = x2 * x;
  const y = t <= 2222 ? -1.1063814 * x3 - 1.34811020 * x2 + 2.18555832 * x - 0.20219683 : t <= 4000 ? -0.9549476 * x3 - 1.37418593 * x2 + 2.09137015 * x - 0.16748867 : 3.0817580 * x3 - 5.87338670 * x2 + 3.75112997 * x - 0.37001483;
  return [x, y];
}
const xy2uv = ([x, y]) => { const d = -2 * x + 12 * y + 3; return [4 * x / d, 6 * y / d]; };
function locusUv(t) {
  t = Math.max(1000, t); if (t >= 1667 && t <= 25000) return xy2uv(kimXy(t));
  const [a, b] = t < 1667 ? [1667, 1717] : [24500, 25000], ua = xy2uv(kimXy(a)), ub = xy2uv(kimXy(b)), s = (1e6 / t - 1e6 / a) / (1e6 / b - 1e6 / a);
  return [ua[0] + (ub[0] - ua[0]) * s, ua[1] + (ub[1] - ua[1]) * s];
}
function tempTintXy(t, tint) {
  const m = 1e6 / t, p0 = locusUv(1e6 / (m + 1)), p1 = locusUv(1e6 / Math.max(1, m - 1)), du = p1[0] - p0[0], dv = p1[1] - p0[1], l = Math.max(1e-12, Math.hypot(du, dv));
  let nx = -dv / l, ny = du / l; if (ny < 0) { nx = -nx; ny = -ny; }
  const [u, v] = locusUv(t), duv = tint / 3000, uu = u + nx * duv, vv = v + ny * duv, d = 2 * uu - 8 * vv + 4;
  return [3 * uu / d, 2 * vv / d];
}
function wbMatrix(temp, tint) {
  if (!temp && !tint) return null;
  const wb = src => M3.mul(M3.inv(X_2020), M3.mul(bradford(src, D65), X_2020));
  const k = 1e6 / (1e6 / 6500 - Math.max(-100, Math.min(100, temp || 0)) * 0.8);
  const m = M3.mul(wb(tempTintXy(k, tint || 0)), M3.inv(wb(tempTintXy(6500, 0)))), g = M3.app(m, [1, 1, 1]), y = g[0] * 0.2627 + g[1] * 0.6780 + g[2] * 0.0593;
  return m.map(r => r.map(v => v / y));
}
function calMatrix(a) {
  const hue = [a.RedHue || 0, a.GreenHue || 0, a.BlueHue || 0], sat = [a.RedSaturation || 0, a.GreenSaturation || 0, a.BlueSaturation || 0];
  if (!hue.some(x => x) && !sat.some(x => x)) return null;
  const p = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) {
    const e = [0, 0, 0]; e[i] = 1; const lab = oklab(e), ch = Math.hypot(lab[1], lab[2]) * (1 + sat[i] / 100 * 0.6), h = Math.atan2(lab[2], lab[1]) + hue[i] / 100 * 0.5;
    const q = unoklab([lab[0], ch * Math.cos(h), ch * Math.sin(h)]); for (let r = 0; r < 3; r++) p[r][i] = q[r];
  }
  const k = M3.app(M3.inv(p), [1, 1, 1]);
  return p.map(r => r.map((v, c) => v * k[c]));
}

/* ----- 대비·검정 계열: 라이트룸 내보내기에 적합된 점별 연산자 (LightCraft light_v3) ----- */
const LV_KNOTS = [0, 0.02, 0.05, 0.09, 0.14, 0.2, 0.28, 0.38, 0.5, 0.65, 0.82, 1];
const LV_CONTRAST = { signed: true, mix: false, p: [9.797174393178826e-18, -0.017053489024880908, -0.04260284838408044, -0.07195939270312468, -0.09738651081071477, -0.1088504066519633, -0.10140378035603768, -0.06947815571389163, -0.007856500339789655, 0.08463087858854193, 0.1098534938016389, 0.30583740028604467, -0.05850866310699469, -0.07854274245013221, -0.09074476735486797, -0.0906596002773617, -0.08429179542961336, -0.07428102082426319, -0.05004459522573259, -0.00906946010144, 0.056653920573147026, 0.09818533983265328, 0.3070552562874873, 0.10657448975892592, -0.13962415708911588, 0.37724097657204825] };
const LV_BLACKS = { signed: false, mix: true, p: [0.0016748697345088984, 0.032126630862752484, 0.07188512588294256, 0.09530584096821723, 0.12925288090794965, 0.12680972925019743, 0.10913227308994669, 0.10024857312175768, 0.0835198499581404, 0.05136152009684992, 0.02045048232256003, 0.00011845423640374467, 0.2706623236742467, 0.42355931120492346, 0.37893058797626605, 0.22045052169596244, 0.20955478047682013, 0.2107908996685734, 0.16685612159796198, 0.13055496600268582, 0.08667135921560576, 0.03499725744978859, 14.344979966519135, 0.1199976090379452, 6.829791928600096, 0.5956122696562978, 0.6007994346537187, 22.053184691621333] };
function lightOp(fit, amount) {
  const a = Math.max(-100, Math.min(100, amount || 0)); if (!a) return null;
  const p = fit.p, dp = p.slice(0, 11).concat(0), dn = p.slice(11, 22).concat(0); if (fit.signed) { dp[0] = 0; dn[0] = 0; }
  const law = (lt, lq) => { const tau = Math.min(1e3, Math.max(1e-3, Math.exp(lt))), t = Math.abs(a) / 100; return Math.pow((1 - Math.exp(-t / tau)) / (1 - Math.exp(-1 / tau)), Math.exp(lq)); };
  const interp = (v, d) => { for (let i = 1; i < 12; i++) if (v <= LV_KNOTS[i]) return d[i - 1] + (v - LV_KNOTS[i - 1]) / (LV_KNOTS[i] - LV_KNOTS[i - 1]) * (d[i] - d[i - 1]); return d[11]; };
  const s = a > 0 ? law(p[22], p[23]) : law(p[24], p[25]), lut = new Float32Array(1024); let top = 0;
  for (let i = 0; i < 1024; i++) { const v = i / 1023; top = Math.max(top, a > 0 ? v + s * interp(v, dp) : Math.max(0, v - s * interp(v, dn))); lut[i] = srgbDec(top); }
  const w = fit.mix ? 1 / (1 + Math.exp(-(a > 0 ? p[26] : p[27]))) : 1;
  return { lut, w: w > 0.9999 ? 1 : w };
}

/* ----- 곡선 → LUT ----- */
function splineLUT(pts) {
  const out = new Float32Array(256), p = pts.slice().sort((a, b) => a[0] - b[0]), n = p.length;
  if (n < 2) { for (let i = 0; i < 256; i++) out[i] = i / 255; return out; }
  const d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / Math.max(1e-6, p[i + 1][0] - p[i][0]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  let k = 0;
  for (let x = 0; x < 256; x++) {
    let y;
    if (x <= p[0][0]) y = p[0][1]; else if (x >= p[n - 1][0]) y = p[n - 1][1];
    else {
      while (k < n - 2 && x > p[k + 1][0]) k++;
      const h = p[k + 1][0] - p[k][0], t = (x - p[k][0]) / h, t2 = t * t, t3 = t2 * t;
      y = (2 * t3 - 3 * t2 + 1) * p[k][1] + (t3 - 2 * t2 + t) * h * m[k] + (-2 * t3 + 3 * t2) * p[k + 1][1] + (t3 - t2) * h * m[k + 1];
    }
    out[x] = Math.min(1, Math.max(0, y / 255));
  }
  return out;
}
function isLinearCurve(c) { return !c || (c.length === 2 && c[0][0] === 0 && c[0][1] === 0 && c[1][0] === 255 && c[1][1] === 255); }
function buildLUT(a) {
  const amt = [a.ParametricShadows || 0, a.ParametricDarks || 0, a.ParametricLights || 0, a.ParametricHighlights || 0], hasParam = amt.some(x => x);
  const curves = [a.ToneCurvePV2012, a.ToneCurvePV2012Red, a.ToneCurvePV2012Green, a.ToneCurvePV2012Blue];
  if (curves.every(isLinearCurve) && !hasParam) return null;
  const N = 1024, par = new Float32Array(N);
  const s0 = Math.min(1, Math.max(0, (a.ParametricShadowSplit ?? 25) / 100)), s1 = Math.min(1, Math.max(s0, (a.ParametricMidtoneSplit ?? 50) / 100)), s2 = Math.min(1, Math.max(s1, (a.ParametricHighlightSplit ?? 75) / 100));
  const reg = [[0, s0], [s0, s1], [s1, s2], [s2, 1]]; let prev = 0;
  for (let i = 0; i < N; i++) {
    const x = i / (N - 1); let d = 0;
    for (let r = 0; r < 4; r++) { if (!amt[r]) continue; const half = (reg[r][1] - reg[r][0]) * 0.75 + 0.05, t = Math.max(-1, Math.min(1, (x - (reg[r][0] + reg[r][1]) / 2) / half)); d += amt[r] / 100 * 0.22 * (0.5 + 0.5 * Math.cos(t * Math.PI)); }
    prev = Math.max(prev, Math.min(1, Math.max(0, x + d * 4 * x * (1 - x)))); par[i] = prev;
  }
  const luts = curves.map(c => splineLUT(c || [[0, 0], [255, 255]]));
  const samp = (lut, x) => { const f = Math.min(255, Math.max(0, x * 255)), i = Math.floor(f), j = Math.min(255, i + 1); return lut[i] + (lut[j] - lut[i]) * (f - i); };
  const data = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) { const y = samp(luts[0], par[i]); for (let c = 0; c < 3; c++) data[i * 4 + c] = samp(luts[c + 1], y); data[i * 4 + 3] = 1; }
  return data;
}

/* ----- 셰이더 ----- */
const GLSL_COMMON = `#version 300 es
precision highp float;
precision highp sampler3D;
const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
const vec3 LW2 = vec3(0.2627, 0.6780, 0.0593);
float luma(vec3 c){ return dot(c, LW); }
float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 s2l(vec3 c){ c = max(c, 0.); return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 l2s(vec3 c){ c = max(c, 0.); return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - 0.055, step(0.0031308, c)); }
`;
const VS = `#version 300 es
in vec2 aPos; out vec2 vUv;
void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0., 1.); }`;

const FS_GAUSS = GLSL_COMMON + `
in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uStep, uStep2;
vec4 tap(float k){ vec4 a = texture(uTex, vUv + uStep * k), b = texture(uTex, vUv + uStep2 * k); return vec4(a.rg, b.ba); }
void main(){
  vec4 a = tap(0.) * 0.2042;
  a += (tap(1.) + tap(-1.)) * 0.1802; a += (tap(2.) + tap(-2.)) * 0.1238;
  a += (tap(3.) + tap(-3.)) * 0.0663; a += (tap(4.) + tap(-4.)) * 0.0276;
  o = a;
}`;
/* 사진 → 절반 해상도 평면: 로그 휘도, 그 제곱, 다크 채널 */
const FS_PLANE = GLSL_COMMON + `
in vec2 vUv; out vec4 o; uniform sampler2D uPre; uniform vec2 uPx; uniform mat3 uS2R, uWB; uniform float uF;
void main(){
  vec3 acc = vec3(0.);
  for(int i = 0; i < 4; i++){
    vec2 d = vec2(i % 2 == 0 ? -0.5 : 0.5, i < 2 ? -0.5 : 0.5) * uPx;
    vec3 c = max(uWB * (uS2R * s2l(texture(uPre, vUv + d).rgb)), 0.);
    float l = log2(max(dot(c, LW2), 1e-7) / 0.18);
    acc += vec3(l, l * l, min(c.r, min(c.g, c.b)));
  }
  acc *= 0.25;
  o = vec4(uF > 0.5 ? acc.x : (acc.x + 14.) / 24., acc.y, acc.z, 1.);
}`;
const FS_DOWN = GLSL_COMMON + `
in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx;
void main(){ o = 0.25 * (texture(uTex, vUv + uPx * vec2(-1., -1.)) + texture(uTex, vUv + uPx * vec2(1., -1.)) + texture(uTex, vUv + uPx * vec2(-1., 1.)) + texture(uTex, vUv + uPx)); }`;
/* 가이드 필터 계수 (a, b): 베이스(rg)와 부분 대비(ba) */
const FS_COEF = GLSL_COMMON + `
in vec2 vUv; out vec4 o; uniform sampler2D uMb, uMc; uniform float uF;
vec2 ab(vec4 m, float eps){
  if(uF < 0.5) return vec2(0., m.r);
  float var = max(m.g - m.r * m.r, 0.), a = var / (var + eps);
  return vec2(a, m.r - a * m.r);
}
void main(){ o = vec4(ab(texture(uMb, vUv), 0.35), ab(texture(uMc, vUv), 0.8)); }`;

/* 얼굴 크기: 얼굴 중심으로 당기거나 미는 국소 변형 */
const FS_WARP = GLSL_COMMON + `
in vec2 vUv; out vec4 o; uniform sampler2D uSrc; uniform vec4 uFace[4]; uniform int uN; uniform float uAspect;
void main(){
  vec2 uv = vUv;
  for(int i = 0; i < uN; i++){
    vec2 c = uFace[i].xy; float r = length((uv - c) * vec2(uAspect, 1.)) / uFace[i].z;
    if(r < 1.){ float f = 1. - r * r; uv = c + (uv - c) * (1. + uFace[i].w * f * f); }
  }
  o = texture(uSrc, uv);
}`;
const FS_LENS = GLSL_COMMON + `
in vec2 vUv; out vec4 o;
uniform sampler2D uSrc, uDepth;
uniform vec2 uPx, uPt, uDir;
uniform float uMaxR, uFocus, uRange, uBoost, uAspect;
uniform int uBMode, uN;
float dAt(vec2 uv){
  if(uBMode == 0) return texture(uDepth, uv).r;
  vec2 q = (uv - uPt) * vec2(uAspect, 1.);
  if(uBMode == 1) return 1. - clamp(length(q) * 1.25, 0., 1.);
  return 1. - clamp(abs(dot(q, uDir)) * 1.7, 0., 1.);
}
float coc(float d){ float x = abs(d - uFocus); return clamp((x - uRange) / max(0.45 - uRange * 0.5, 0.05), 0., 1.) * uMaxR; }
void main(){
  vec3 c0 = texture(uSrc, vUv).rgb;
  float d0 = dAt(vUv), r0 = coc(d0);
  if(uMaxR < 0.5){ o = vec4(c0, 1.); return; }
  float ang = hash(gl_FragCoord.xy) * 6.2831853;
  vec3 acc = c0; float tot = 1.; float fn = float(uN);
  for(int i = 0; i < uN; i++){
    float fi = float(i) + 0.5, r = sqrt(fi / fn) * uMaxR, a = fi * 2.39996323 + ang;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * r * uPx;
    vec3 sc = texture(uSrc, uv).rgb;
    float sd = dAt(uv), sr = coc(sd);
    if(sd < d0) sr = clamp(sr, 0., r0 * 2.);
    float m = smoothstep(r - 0.5, r + 0.5, sr);
    float hl = max(luma(sc) - 0.62, 0.) * 2.6, w = 1. + uBoost * hl * hl * 10.;
    acc += mix(acc / tot, sc, m) * w; tot += w;
  }
  o = vec4(acc / tot, 1.);
}`;

const FS_MAIN = GLSL_COMMON + `
in vec2 vUv; out vec4 o;
uniform sampler2D uPre, uT, uG, uMb, uCurve, uLight, uM0, uM1, uM2, uM3, uDepth;
uniform vec2 uPx, uLongN; uniform float uSr, uF;
uniform int uMode, uMaskN, uOverlay;
uniform mat3 uS2R, uWB, uCal, uToPro, uFromPro, uToLms, uFromLms, uToLab, uFromLab, uR2S;
uniform float uCalOn, uShadowTint, uEv, uHi, uSh, uWh, uCla, uTex, uDeh, uAir;
uniform float uConOn, uBlkOn, uBlkW, uVib, uSat, uMixOn, uBW, uSkin;
uniform float uBandH[8], uGray[8], uMaskAdj[52];
uniform vec3 uMix[8], uWheel[4], uVig2;
uniform float uGOn, uGBlend, uGBal, uSharp, uSharpLim, uSharpMask, uNR, uNRC, uLutOn;
uniform sampler3D uL3; uniform float uL3On, uL3Amt, uL3N;
uniform sampler2D uOrig; uniform float uSplit;
uniform vec4 uVig, uGrain;
const float PI = 3.14159265, TAU = 6.2831853;
const vec3 PROY = vec3(0.2880402, 0.7118741, 0.0000857);
const vec3 TAPS[8] = vec3[8](vec3(1.,0.,2.), vec3(-1.,0.,2.), vec3(0.,1.,2.), vec3(0.,-1.,2.), vec3(1.,1.,1.), vec3(-1.,-1.,1.), vec3(1.,-1.,1.), vec3(-1.,1.,1.));

float Y(vec3 c){ return dot(c, LW2); }
float logL(vec3 c){ return log2(max(Y(c), 1e-7) / 0.18); }
vec3 lin2020(vec2 uv){ return max(uWB * (uS2R * s2l(texture(uPre, uv).rgb)), 0.); }
float dec(float v){ return uF > 0.5 ? v : v * 24. - 14.; }
float wrapA(float a){ return mod(a + PI, TAU) - PI; }
vec3 cbrt3(vec3 v){ return sign(v) * pow(abs(v), vec3(1. / 3.)); }

float tone(float y){
  float t = y;
  if(uEv > 0.){ float a = mix(1., 0.55, clamp(uEv / 2., 0., 1.)), k = max(1. - a, 1e-3); if(t > a) t = a + k * tanh((t - a) / k); }
  if(uWh != 0.){
    float p = pow(max(t, 0.), 1. / 2.2);
    if(p <= 1.) p += uWh * 0.12 * smoothstep(0.45, 1., p) * (1. - p * 0.5); else p += uWh * 0.06;
    t = pow(max(p, 0.), 2.2);
    if(t > 0.95){ float d = min(t - 0.95, 0.1); t = 0.95 + d - d * d / 0.2; }
  }
  return clamp(t, 0., 1.);
}
float lop(float x, float row){
  if(x > 1.) return x;
  if(x < 0.) return texture(uLight, vec2(0.5 / 1024., row)).r + x;
  float e = x <= 0.0031308 ? x * 12.92 : 1.055 * pow(x, 1. / 2.4) - 0.055;
  return texture(uLight, vec2((e * 1023. + 0.5) / 1024., row)).r;
}
void bands(float h, out vec3 hsl, out float gray){
  hsl = vec3(0.); gray = 0.;
  for(int i = 0; i < 8; i++){
    int j = i == 7 ? 0 : i + 1;
    float span = mod(wrapA(uBandH[j] - uBandH[i]), TAU), d = mod(wrapA(h - uBandH[i]), TAU);
    if(d <= span){
      float s = 0.5 - 0.5 * cos(d / span * PI);
      hsl = uMix[i] * (1. - s) + uMix[j] * s; gray = uGray[i] * (1. - s) + uGray[j] * s;
      return;
    }
  }
}
float gh(int i, int j, uint seed){
  uint v = (uint(i) * 0x8da6b343u) ^ (uint(j) * 0xd8163841u) ^ (seed * 0xcb1ab31fu);
  v ^= v >> 13; v *= 0x5bd1e995u; v ^= v >> 15;
  return float(v & 0xffffu) / 32768. - 1.;
}
float gnoise(vec2 p, uint seed){
  vec2 f0 = floor(p), f = p - f0; ivec2 q = ivec2(f0); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(gh(q.x, q.y, seed), gh(q.x + 1, q.y, seed), u.x), mix(gh(q.x, q.y + 1, seed), gh(q.x + 1, q.y + 1, seed), u.x), u.y);
}

void main(){
  vec3 e0 = texture(uPre, vUv).rgb;
  if(vUv.x < uSplit){ o = vec4(texture(uOrig, vUv).rgb, 1.); return; }
  if(uMode == 1){ o = vec4(e0, 1.); return; }
  if(uMode == 2){ o = vec4(vec3(texture(uDepth, vUv).r), 1.); return; }
  vec3 raw = max(uWB * (uS2R * s2l(e0)), 0.);
  float logl = logL(raw);

  /* 마스크별 부분 보정 합 */
  float al[4]; al[0] = uMaskN > 0 ? texture(uM0, vUv).r : 0.; al[1] = uMaskN > 1 ? texture(uM1, vUv).r : 0.;
  al[2] = uMaskN > 2 ? texture(uM2, vUv).r : 0.; al[3] = uMaskN > 3 ? texture(uM3, vUv).r : 0.;
  float L[13];
  for(int k = 0; k < 13; k++){ L[k] = 0.; for(int i = 0; i < uMaskN; i++) L[k] += al[i] * uMaskAdj[i * 13 + k]; }

  /* 이웃 3×3: 선명하게·노이즈 감소 */
  float mean = logl, var = 0.; vec3 chb = vec3(0.);
  if(uSharp != 0. || uNR > 0. || uNRC > 0.){
    vec2 s = uPx * uSr; float sum = logl * 4., sq = logl * logl * 4.; chb = raw / max(Y(raw), 1e-6) * 4.;
    for(int i = 0; i < 8; i++){
      vec3 q = lin2020(vUv + TAPS[i].xy * s * (uNRC > 0. ? 1. + 2. * uNRC : 1.)); float l = logL(q), w = TAPS[i].z;
      sum += w * l; sq += w * l * l; chb += w * q / max(Y(q), 1e-6);
    }
    mean = sum / 16.; var = max(sq / 16. - mean * mean, 0.); chb /= 16.;
  }

  float gain = exp2(uEv), air = uAir * gain;
  vec3 col = raw * gain;
  if(uNRC > 0.){ float y = Y(col); vec3 c0 = col / max(y, 1e-6); col = max((c0 + (chb - c0) * uNRC) * y, 0.); }
  float delta = 0.;
  if(uNR > 0.){ float a = var / (var + 0.002 + uNR * uNR * 0.25); delta += (1. - a) * (mean - logl) * sqrt(uNR); }

  float deh = uDeh + L[10];
  if(deh != 0. && uAir > 0.){
    float veil = clamp(min(texture(uMb, vUv).b / uAir, min(col.r, min(col.g, col.b)) / air), 0., 1.);
    if(deh > 0.){ float t = max(1. - 0.95 * min(deh, 1.) * veil, 0.12); col = max((col - air * (1. - t)) / t, 0.); }
    else col += (air * 0.9 - col) * (min(-deh, 1.) * 0.7 * (0.35 + 0.65 * veil));
  }
  if(L[0] != 0.) col *= exp2(L[0]);
  if(L[1] != 0. || L[2] != 0.){ float yb = Y(col); col *= vec3(1. + 0.3 * L[1], 1. - 0.22 * L[2], max(1. - 0.3 * L[1], 0.)); col *= yb / max(Y(col), 1e-9); }

  /* 로그 휘도에서의 부분 톤 */
  float l0 = logl + uEv, l1 = (deh != 0. || L[0] != 0.) ? logL(col) : l0;
  vec4 G = texture(uG, vUv);
  float base = G.r * logl + dec(G.g) + uEv + (l1 - l0);
  float hl = uHi + L[4], sh = uSh + L[5];
  if(hl != 0. || sh != 0.){ float sw = 1. - smoothstep(-4.8, 0.3, base); delta += sh * 1.7 * sw * sqrt(sw) + hl * 1.7 * smoothstep(-1., 2.8, base); }
  if(L[6] != 0.) delta += L[6] * 0.8 * smoothstep(0.5, 3., l1);
  if(L[7] != 0.) delta += L[7] * 0.8 * (1. - smoothstep(-6., -1.5, l1));
  if(L[3] != 0.) delta += L[3] * 0.14 * clamp(l1, -6., 4.);
  float cla = uCla + L[9];
  if(cla != 0.){ float det = clamp(logl - (G.b * logl + dec(G.a)), -2.5, 2.5), q = base / 3.2; delta += cla * 0.85 * det * (0.35 + 0.65 * exp(-q * q)); }
  float tex = uTex + L[8];
  if(tex != 0.){ float det = logl - dec(texture(uT, vUv).r); delta += tex * 1.1 * clamp(det, -1., 1.) * (1. - 0.6 * smoothstep(0.4, 1.6, abs(det))); }
  if(uSharp != 0.){
    float det = (logl - mean) * 1.33, m = uSharpMask > 0. ? smoothstep(uSharpMask * 0.1, uSharpMask * 0.1 + 0.06, abs(det)) : 1.;
    delta += uSharp * 7. * m * det / (1. + abs(det) / uSharpLim);
  }
  if(delta != 0.) col *= exp2(delta);

  /* 캘리브레이션 */
  if(uCalOn > 0.5) col = max(uCal * col, 0.);
  if(uShadowTint != 0.){
    float y0 = Y(col), w = 1. - smoothstep(-5., -0.5, log2(max(y0, 1e-7) / 0.18));
    col.g *= max(1. - 0.3 * uShadowTint * w, 0.); col *= y0 / max(Y(col), 1e-9);
  }

  /* 휘도 톤 맵 + 하이라이트 탈색 */
  float yl = Y(col), ot = tone(yl);
  vec3 d = yl > 1e-9 ? col * (ot / yl) : vec3(0.);
  float mx = max(d.r, max(d.g, d.b));
  if(mx > 1.) d += (ot - d) * clamp((mx - 1.) / max(mx - ot, 1e-6), 0., 1.);

  /* 대비·검정 계열 (ProPhoto, sRGB 전달 곡선) */
  if(uConOn > 0.5 || uBlkOn > 0.5){
    vec3 p = uToPro * d;
    if(uConOn > 0.5) p = vec3(lop(p.r, 0.25), lop(p.g, 0.25), lop(p.b, 0.25));
    if(uBlkOn > 0.5){
      vec3 a = vec3(lop(p.r, 0.75), lop(p.g, 0.75), lop(p.b, 0.75));
      if(uBlkW < 1.){ float y = dot(PROY, p); vec3 b = (y <= 1e-6 || y > 1.) ? p : p * (lop(y, 0.75) / y); a = mix(b, a, uBlkW); }
      p = a;
    }
    d = uFromPro * p;
  }

  /* 색 (OkLCh) */
  float st = uSat + L[11];
  if(L[12] != 0. || uVib != 0. || st != 0. || uMixOn > 0.5 || uBW > 0.5 || uGOn > 0.5){
    vec3 lab = uToLab * cbrt3(uToLms * d);
    float l = lab.x, c = length(lab.yz), h = atan(lab.z, lab.y);
    vec3 bm; float bg;
    if(uMixOn > 0.5){ bands(h, bm, bg); float cw = min(c / 0.12, 1.); h += bm.x * cw; c *= max(1. + bm.y, 0.); l += bm.z * cw * sqrt(max(l, 0.05)); }
    if(uVib != 0.){
      float low = 1. - clamp(c / 0.22, 0., 1.), q = wrapA(h - uSkin) / 0.35;
      c *= max(1. + uVib * low * low * (uVib > 0. ? 1. - 0.6 * exp(-q * q) : 1.) * 1.2, 0.);
    }
    if(st != 0.) c *= max(1. + st, 0.);
    h += L[12] * 0.6;
    if(uBW > 0.5){ bands(h, bm, bg); l = max(l + bg * min(c / 0.2, 1.) * 0.25, 0.); c = 0.; }
    lab = vec3(l, c * cos(h), c * sin(h));
    if(uGOn > 0.5){
      float m = 0.5 - uGBal * 0.25, wd = 0.15 + uGBlend * 0.5;
      float ws = 1. - smoothstep(m - wd, m + wd * 0.25, lab.x), wh = smoothstep(m - wd * 0.25, m + wd, lab.x), wm = max(1. - ws - wh, 0.);
      vec3 g = uWheel[0] * ws + uWheel[1] * wm + uWheel[2] * wh + uWheel[3];
      lab += vec3(g.z, g.x, g.y);
    }
    vec3 lms = uFromLab * lab; d = uFromLms * (lms * lms * lms);
  }

  /* 비네팅 */
  if(uVig.x != 0.){
    vec2 q = vUv * 2. - 1.; float asp = uVig2.z, sx = 1. + (asp - 1.) * uVig.w, sy = 1. + (1. / asp - 1.) * uVig.w, ms = max(sx, sy);
    float ax = abs(q.x * max(sx, 1.) / ms), ay = abs(q.y * max(sy, 1.) / ms);
    float t = smoothstep(uVig.y, uVig.y + uVig.z, pow(pow(ax, uVig2.x) + pow(ay, uVig2.x), 1. / uVig2.x));
    if(t > 0.){
      if(uVig.x < 0.){ float f = 1. + uVig.x * t; f += (1. - f) * uVig2.y * smoothstep(0.4, 1., clamp(Y(d), 0., 1.)); d *= f; }
      else d += (1. - d) * uVig.x * t * 0.85;
    }
  }

  /* sRGB 색역으로: 휘도 쪽으로 탈색 */
  vec3 r = uR2S * d; float yy = clamp(dot(LW, r), 0., 1.), gt = 1.;
  for(int i = 0; i < 3; i++){ float c = r[i]; if(c < 0.) gt = min(gt, yy / max(yy - c, 1e-9)); else if(c > 1.) gt = min(gt, (1. - yy) / max(c - yy, 1e-9)); }
  if(gt < 1.) r = yy + (r - yy) * gt;
  vec3 e = l2s(clamp(r, 0., 1.));
  if(uLutOn > 0.5) e = vec3(texture(uCurve, vec2((e.r * 1023. + .5) / 1024., .5)).r, texture(uCurve, vec2((e.g * 1023. + .5) / 1024., .5)).g, texture(uCurve, vec2((e.b * 1023. + .5) / 1024., .5)).b);

  if(uL3On > 0.5){ vec3 q = texture(uL3, clamp(e, 0., 1.) * ((uL3N - 1.) / uL3N) + 0.5 / uL3N).rgb; e += (clamp(q, 0., 1.) - e) * uL3Amt; }
  if(uGrain.x > 0.){
    vec2 g = vec2(vUv.x * uLongN.x, (1. - vUv.y) * uLongN.y) * uGrain.y;
    float v = gnoise(g, 1u) * (1. - uGrain.z * 0.5) + gnoise(g * 2.3, 1u ^ 0x55u) * uGrain.z * 0.7, lum = clamp(luma(e), 0., 1.);
    e += uGrain.x * v * (0.35 + 2.6 * lum * (1. - lum));
  }
  if(uOverlay >= 0) e = mix(e, vec3(0.96, 0.22, 0.2), al[uOverlay] * 0.55);
  o = vec4(clamp(e, 0., 1.), 1.);
}`;

function createRenderer(canvas) {
  let gl = null, progs = {}, tex = {}, tg = {}, vao = null, floatOK = false;
  let base = null, depth = null, baseDirty = true, preKey = '', planeKey = '', lutKey = '', lightKey = '', lutOn = 0, bw = 0, bh = 0, air = -1, maskVer = [];
  let conOp = null, blkOp = null, l3Key = '';
  const R = { ok: false, maxTex: 4096, lostHandler: null };

  function compile(type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function program(fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VS)); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'aPos'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    return { p, loc: n => (n in u ? u[n] : (u[n] = gl.getUniformLocation(p, n))) };
  }
  function mkTex() {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  function mk3() {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_3D, t);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, p, gl.CLAMP_TO_EDGE);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, 1, 1, 1, 0, gl.RGB, gl.FLOAT, new Float32Array(3));
    return t;
  }
  function target(name, w, h, fl) {
    let t = tg[name];
    if (!t) t = tg[name] = { tex: mkTex(), fbo: gl.createFramebuffer(), w: 0, h: 0 };
    if (t.w !== w || t.h !== h) {
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      if (fl && floatOK) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
      t.w = w; t.h = h;
    }
    return t;
  }
  function freeTarget(name) { const t = tg[name]; if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); delete tg[name]; } }
  function bind(unit, t) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }
  function quad() { gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, 3); }

  function init() {
    gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
    if (!gl) return false;
    R.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    progs = { gauss: program(FS_GAUSS), plane: program(FS_PLANE), down: program(FS_DOWN), coef: program(FS_COEF), warp: program(FS_WARP), lens: program(FS_LENS), main: program(FS_MAIN) };
    tex = { src: mkTex(), depth: mkTex(), lut: mkTex(), light: mkTex(), mask: [mkTex(), mkTex(), mkTex(), mkTex()], l3: mk3() }; tg = {};
    vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    floatOK = false;
    if (gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')) {
      floatOK = true; target('probe', 2, 2, true);
      floatOK = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; freeTarget('probe');
    }
    bind(0, tex.light); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 1024, 2, 0, gl.RGBA, gl.FLOAT, new Float32Array(1024 * 2 * 4));
    baseDirty = true; preKey = planeKey = lutKey = lightKey = l3Key = ''; maskVer = [];
    R.ok = true; R.float = floatOK;
    return true;
  }

  function uploadCanvas(t, c) {
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    bind(0, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }
  function uploadBase() {
    uploadCanvas(tex.src, base); if (depth) uploadCanvas(tex.depth, depth);
    bw = base.width; bh = base.height; baseDirty = false; preKey = ''; air = -1;
  }
  /* 에어라이트: 흐린 다크 채널의 99.5 백분위 (CPU, 작은 사본에서) */
  function airlight() {
    if (air >= 0) return air;
    const k = 144 / Math.max(base.width, base.height), w = Math.max(2, Math.round(base.width * k)), h = Math.max(2, Math.round(base.height * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(base, 0, 0, w, h);
    const px = x.getImageData(0, 0, w, h).data, dk = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) { const v = M3.app(S2R, [srgbDec(px[i * 4] / 255), srgbDec(px[i * 4 + 1] / 255), srgbDec(px[i * 4 + 2] / 255)]); dk[i] = Math.min(v[0], v[1], v[2]); }
    const bl = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) { let s = 0, n = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const X = xx + i, Yy = y + j; if (X >= 0 && Yy >= 0 && X < w && Yy < h) { s += dk[Yy * w + X]; n++; } } bl[y * w + xx] = s / n; }
    bl.sort(); air = Math.max(1e-4, bl[Math.min(bl.length - 1, Math.floor(bl.length * 0.995))]);
    return air;
  }

  function gauss(srcTex, name, w, h, s1, s2) {
    const tmp = target(name + 'T', w, h, true), dst = target(name, w, h, true), g = progs.gauss, a = Math.max(0.5, s1 / 2), b = Math.max(0.5, (s2 || s1) / 2);
    gl.useProgram(g.p); gl.uniform1i(g.loc('uTex'), 0); gl.viewport(0, 0, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, tmp.fbo); bind(0, srcTex); gl.uniform2f(g.loc('uStep'), a / w, 0); gl.uniform2f(g.loc('uStep2'), b / w, 0); quad();
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo); bind(0, tmp.tex); gl.uniform2f(g.loc('uStep'), 0, a / h); gl.uniform2f(g.loc('uStep2'), 0, b / h); quad();
    return dst;
  }

  function buildPre(blur, hq, warp) {
    const long = Math.max(bw, bh);
    let from = tex.src;
    if (warp && warp.length) {
      const t = target('warp', bw, bh), p = progs.warp, f = new Float32Array(16);
      warp.slice(0, 4).forEach((w, i) => f.set([w.u, 1 - w.v, w.r, w.k], i * 4));
      gl.useProgram(p.p); bind(0, tex.src); gl.uniform1i(p.loc('uSrc'), 0); gl.uniform4fv(p.loc('uFace'), f); gl.uniform1i(p.loc('uN'), Math.min(4, warp.length)); gl.uniform1f(p.loc('uAspect'), bw / bh);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.viewport(0, 0, bw, bh); quad(); from = t.tex;
    } else freeTarget('warp');
    let pre = from;
    if (blur && blur.on && blur.amount > 0 && (blur.mode !== 'ai' || depth)) {
      const t = target('pre', bw, bh), p = progs.lens;
      gl.useProgram(p.p); bind(0, from); bind(1, tex.depth);
      gl.uniform1i(p.loc('uSrc'), 0); gl.uniform1i(p.loc('uDepth'), 1);
      gl.uniform2f(p.loc('uPx'), 1 / bw, 1 / bh);
      gl.uniform1f(p.loc('uMaxR'), blur.amount / 100 * 0.024 * long);
      gl.uniform1f(p.loc('uFocus'), blur.mode === 'ai' ? blur.focus : 1);
      gl.uniform1f(p.loc('uRange'), blur.range / 100 * 0.5); gl.uniform1f(p.loc('uBoost'), blur.boost / 100); gl.uniform1f(p.loc('uAspect'), bw / bh);
      gl.uniform1i(p.loc('uBMode'), blur.mode === 'ai' ? 0 : blur.mode === 'radial' ? 1 : 2); gl.uniform1i(p.loc('uN'), hq ? 150 : 56);
      gl.uniform2f(p.loc('uPt'), blur.px, 1 - blur.py);
      const ar = (blur.angle || 0) * Math.PI / 180; gl.uniform2f(p.loc('uDir'), Math.sin(ar), Math.cos(ar));
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.viewport(0, 0, bw, bh);
      if (hq) { gl.enable(gl.SCISSOR_TEST); const n = 12, sh = Math.ceil(bh / n); for (let i = 0; i < n; i++) { gl.scissor(0, i * sh, bw, sh); quad(); gl.flush(); } gl.disable(gl.SCISSOR_TEST); }
      else quad();
      pre = t.tex;
    } else freeTarget('pre');
    tex.pre = pre; planeKey = '';
  }

  /* 로그 휘도 평면들: 텍스처 흐림(T), 가이드 필터 계수(G), 다크 채널(Mb.b) */
  function buildPlanes(wbGL) {
    const long = Math.max(bw, bh), hw = Math.max(2, Math.round(bw / 2)), hh = Math.max(2, Math.round(bh / 2)), ew = Math.max(2, Math.round(bw / 8)), eh = Math.max(2, Math.round(bh / 8));
    const H = target('H', hw, hh, true), pl = progs.plane;
    gl.useProgram(pl.p); bind(0, tex.pre); gl.uniform1i(pl.loc('uPre'), 0); gl.uniform2f(pl.loc('uPx'), 1 / bw, 1 / bh);
    gl.uniformMatrix3fv(pl.loc('uS2R'), false, M3.gl(S2R)); gl.uniformMatrix3fv(pl.loc('uWB'), false, wbGL); gl.uniform1f(pl.loc('uF'), floatOK ? 1 : 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, H.fbo); gl.viewport(0, 0, hw, hh); quad();
    gauss(H.tex, 'T', hw, hh, Math.max(0.6, 0.0018 * long) / 2);
    const E = target('E', ew, eh, true), dn = progs.down;
    gl.useProgram(dn.p); bind(0, H.tex); gl.uniform1i(dn.loc('uTex'), 0); gl.uniform2f(dn.loc('uPx'), 1 / hw, 1 / hh);
    gl.bindFramebuffer(gl.FRAMEBUFFER, E.fbo); gl.viewport(0, 0, ew, eh); quad();
    const sb = Math.max(1, 0.015 * long) / 8, sc = Math.max(1, 0.012 * long) / 8;
    const Mb = gauss(E.tex, 'Mb', ew, eh, sb), Mc = gauss(E.tex, 'Mc', ew, eh, sc);
    const C = target('C', ew, eh, true), cf = progs.coef;
    gl.useProgram(cf.p); bind(0, Mb.tex); bind(1, Mc.tex); gl.uniform1i(cf.loc('uMb'), 0); gl.uniform1i(cf.loc('uMc'), 1); gl.uniform1f(cf.loc('uF'), floatOK ? 1 : 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, C.fbo); gl.viewport(0, 0, ew, eh); quad();
    gauss(C.tex, 'G', ew, eh, sb, sc);
  }

  function setLUT(a) {
    const key = JSON.stringify([a.ToneCurvePV2012, a.ToneCurvePV2012Red, a.ToneCurvePV2012Green, a.ToneCurvePV2012Blue, a.ParametricShadows, a.ParametricDarks, a.ParametricLights, a.ParametricHighlights, a.ParametricShadowSplit, a.ParametricMidtoneSplit, a.ParametricHighlightSplit]);
    if (key !== lutKey) {
      lutKey = key; const data = buildLUT(a); lutOn = data ? 1 : 0;
      if (data) { bind(0, tex.lut); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 1024, 1, 0, gl.RGBA, gl.FLOAT, data); }
    }
    const lk = (a.Contrast2012 || 0) + '|' + (a.Blacks2012 || 0);
    if (lk !== lightKey) {
      lightKey = lk; conOp = lightOp(LV_CONTRAST, a.Contrast2012); blkOp = lightOp(LV_BLACKS, a.Blacks2012);
      const data = new Float32Array(1024 * 2 * 4);
      for (let i = 0; i < 1024; i++) { data[i * 4] = conOp ? conOp.lut[i] : 0; data[(1024 + i) * 4] = blkOp ? blkOp.lut[i] : 0; }
      bind(0, tex.light); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 1024, 2, 0, gl.RGBA, gl.FLOAT, data);
    }
  }
  function wheel(h, s, l) { const hh = okHueOfSrgbHue(h || 0), k = (s || 0) / 100 * 0.09; return [k * Math.cos(hh), k * Math.sin(hh), (l || 0) / 100 * 0.12]; }

  /* opts: {adj, blur, mode, viewport:[w,h], hq, noFrame, masks:[{canvas, ver, adj}], overlay, srcLong} */
  R.draw = function (opts) {
    if (!R.ok || !base || gl.isContextLost()) return false;
    const a = opts.adj, n = k => (a[k] || 0) / 100, long = Math.max(base.width, base.height);
    if (baseDirty) uploadBase();
    const bk = JSON.stringify([opts.blur || null, opts.warp || null]) + (opts.hq ? 'H' : '') + (depth ? 'D' : '');
    if (bk !== preKey) { buildPre(opts.blur, opts.hq, opts.warp); preKey = bk; }
    const wb = wbMatrix(a.IncrementalTemperature, a.IncrementalTint), wbGL = M3.gl(wb || M3.diag(1, 1, 1)), pk = Array.from(wbGL).join(',');
    if (pk !== planeKey) { buildPlanes(wbGL); planeKey = pk; }
    setLUT(a);
    const masks = (opts.masks || []).slice(0, 4);
    masks.forEach((m, i) => { if (maskVer[i] !== m.ver) { uploadCanvas(tex.mask[i], m.canvas); maskVer[i] = m.ver; } });
    const mAdj = new Float32Array(52); let needAir = !!a.Dehaze;
    masks.forEach((m, i) => MASK_KEYS.forEach((k, j) => { const v = m.adj[k] || 0; mAdj[i * 13 + j] = k === 'exposure' ? v : v / 100; if (k === 'dehaze' && v) needAir = true; }));

    const m = progs.main; gl.useProgram(m.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, opts.viewport ? opts.viewport[0] : canvas.width, opts.viewport ? opts.viewport[1] : canvas.height);
    [tex.pre, tg.T.tex, tg.G.tex, tg.Mb.tex, tex.lut, tex.light, tex.mask[0], tex.mask[1], tex.mask[2], tex.mask[3], tex.depth].forEach((t, i) => bind(i, t));
    ['uPre', 'uT', 'uG', 'uMb', 'uCurve', 'uLight', 'uM0', 'uM1', 'uM2', 'uM3', 'uDepth'].forEach((nm, i) => gl.uniform1i(m.loc(nm), i));
    const u1 = (nm, v) => gl.uniform1f(m.loc(nm), v), um = (nm, M) => gl.uniformMatrix3fv(m.loc(nm), false, M3.gl(M));
    gl.uniform2f(m.loc('uPx'), 1 / bw, 1 / bh); gl.uniform2f(m.loc('uLongN'), bw / long, bh / long);
    const sig = Math.min(2.2, Math.max(0.5, (a.SharpenRadius || 1) * long / Math.max(long, opts.srcLong || long)));
    u1('uSr', sig / 0.7 > 1.6 ? 1.6 : Math.max(0.75, sig / 0.7)); u1('uF', floatOK ? 1 : 0);
    gl.uniform1i(m.loc('uMode'), opts.mode || 0); gl.uniform1i(m.loc('uMaskN'), masks.length); gl.uniform1i(m.loc('uOverlay'), opts.overlay != null && opts.overlay < masks.length ? opts.overlay : -1);
    gl.uniform1fv(m.loc('uMaskAdj'), mAdj);
    um('uS2R', S2R); gl.uniformMatrix3fv(m.loc('uWB'), false, wbGL); um('uToPro', TO_PRO); um('uFromPro', FROM_PRO); um('uToLms', TO_LMS); um('uFromLms', FROM_LMS); um('uToLab', TO_LAB); um('uFromLab', FROM_LAB); um('uR2S', R2S);
    const cal = calMatrix(a); um('uCal', cal || M3.diag(1, 1, 1)); u1('uCalOn', cal ? 1 : 0); u1('uShadowTint', n('ShadowTint'));
    u1('uEv', a.Exposure2012 || 0); u1('uHi', n('Highlights2012')); u1('uSh', n('Shadows2012')); u1('uWh', n('Whites2012'));
    u1('uCla', n('Clarity2012')); u1('uTex', n('Texture')); u1('uDeh', n('Dehaze')); u1('uAir', needAir ? airlight() : 0);
    u1('uConOn', conOp ? 1 : 0); u1('uBlkOn', blkOp ? 1 : 0); u1('uBlkW', blkOp ? blkOp.w : 1);
    u1('uVib', n('Vibrance')); u1('uSat', n('Saturation')); u1('uSkin', SKIN_H);
    const mix = new Float32Array(24), gray = new Float32Array(8); let mixOn = 0;
    HUES.forEach((h, i) => {
      mix[i * 3] = n('HueAdjustment' + h) * 0.5; mix[i * 3 + 1] = n('SaturationAdjustment' + h); mix[i * 3 + 2] = n('LuminanceAdjustment' + h) * 0.18;
      if (mix[i * 3] || mix[i * 3 + 1] || mix[i * 3 + 2]) mixOn = 1; gray[i] = n('GrayMixer' + h);
    });
    gl.uniform3fv(m.loc('uMix'), mix); gl.uniform1fv(m.loc('uGray'), gray); gl.uniform1fv(m.loc('uBandH'), new Float32Array(BAND_H));
    u1('uMixOn', a.ConvertToGrayscale ? 0 : mixOn); u1('uBW', a.ConvertToGrayscale ? 1 : 0);
    const wh = [wheel(a.SplitToningShadowHue, a.SplitToningShadowSaturation, a.ColorGradeShadowLum), wheel(a.ColorGradeMidtoneHue, a.ColorGradeMidtoneSat, a.ColorGradeMidtoneLum),
      wheel(a.SplitToningHighlightHue, a.SplitToningHighlightSaturation, a.ColorGradeHighlightLum), wheel(a.ColorGradeGlobalHue, a.ColorGradeGlobalSat, a.ColorGradeGlobalLum)];
    gl.uniform3fv(m.loc('uWheel'), new Float32Array(wh.flat())); u1('uGOn', wh.flat().some(x => x) ? 1 : 0);
    u1('uGBlend', (a.ColorGradeBlending ?? 50) / 100); u1('uGBal', n('SplitToningBalance'));
    const vr = n('PostCropVignetteRoundness');
    gl.uniform4f(m.loc('uVig'), opts.noFrame ? 0 : n('PostCropVignetteAmount'), 0.15 + (a.PostCropVignetteMidpoint ?? 50) / 100 * 0.95, 0.05 + (a.PostCropVignetteFeather ?? 50) / 100 * 1.1, Math.min(1, Math.max(0, (vr + 1) / 2)));
    gl.uniform3f(m.loc('uVig2'), vr >= 0 ? 2 : 2 + (-vr) * 6, (a.PostCropVignetteHighlightContrast || 0) / 100, bw / bh);
    const cell = Math.max(0.6, (0.0006 + (a.GrainSize ?? 25) / 100 * 0.0024) * long);
    gl.uniform4f(m.loc('uGrain'), n('GrainAmount') * 0.13, long / cell, (a.GrainFrequency ?? 50) / 100, 0);
    u1('uSharp', (a.Sharpness || 0) / 150); u1('uSharpLim', 0.03 * Math.pow(50, Math.min(1, Math.max(0, (a.SharpenDetail ?? 25) / 100)))); u1('uSharpMask', n('SharpenEdgeMasking'));
    u1('uNR', n('LuminanceSmoothing')); u1('uNRC', n('ColorNoiseReduction')); u1('uLutOn', lutOn);
    const L3 = opts.lut;
    gl.activeTexture(gl.TEXTURE0 + 11); gl.bindTexture(gl.TEXTURE_3D, tex.l3);
    if (L3 && L3.id !== l3Key) { gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, L3.size, L3.size, L3.size, 0, gl.RGB, gl.FLOAT, L3.data); l3Key = L3.id; }
    gl.uniform1i(m.loc('uL3'), 11); u1('uL3On', L3 ? 1 : 0); u1('uL3Amt', L3 ? L3.amount : 0); u1('uL3N', L3 ? L3.size : 2);
    gl.activeTexture(gl.TEXTURE0 + 12); gl.bindTexture(gl.TEXTURE_2D, tex.src); gl.uniform1i(m.loc('uOrig'), 12); u1('uSplit', opts.split ?? -1);
    quad();
    return true;
  };

  R.setBase = function (img, dep) { base = img; depth = dep || null; baseDirty = true; };
  R.size = () => [bw, bh];
  R.init = init;
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); R.ok = false; });
  canvas.addEventListener('webglcontextrestored', () => { try { init(); if (R.lostHandler) R.lostHandler(); } catch (err) { console.error(err); } });
  return R;
}
