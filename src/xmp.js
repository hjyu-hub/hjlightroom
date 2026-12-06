'use strict';
/* ---------- 보정값 정의 · XMP 읽기/쓰기 · ZIP ---------- */
const LIN = () => [[0, 0], [255, 255]];
function defAdj() {
  const a = {
    Exposure2012: 0, Contrast2012: 0, Highlights2012: 0, Shadows2012: 0, Whites2012: 0, Blacks2012: 0,
    ToneCurvePV2012: LIN(), ToneCurvePV2012Red: LIN(), ToneCurvePV2012Green: LIN(), ToneCurvePV2012Blue: LIN(),
    ParametricShadows: 0, ParametricDarks: 0, ParametricLights: 0, ParametricHighlights: 0,
    ParametricShadowSplit: 25, ParametricMidtoneSplit: 50, ParametricHighlightSplit: 75,
    IncrementalTemperature: 0, IncrementalTint: 0, Vibrance: 0, Saturation: 0,
    SplitToningShadowHue: 0, SplitToningShadowSaturation: 0, SplitToningHighlightHue: 0, SplitToningHighlightSaturation: 0, SplitToningBalance: 0,
    ColorGradeMidtoneHue: 0, ColorGradeMidtoneSat: 0, ColorGradeShadowLum: 0, ColorGradeMidtoneLum: 0, ColorGradeHighlightLum: 0,
    ColorGradeBlending: 50, ColorGradeGlobalHue: 0, ColorGradeGlobalSat: 0, ColorGradeGlobalLum: 0,
    ConvertToGrayscale: false,
    ShadowTint: 0, RedHue: 0, RedSaturation: 0, GreenHue: 0, GreenSaturation: 0, BlueHue: 0, BlueSaturation: 0,
    Texture: 0, Clarity2012: 0, Dehaze: 0,
    PostCropVignetteAmount: 0, PostCropVignetteMidpoint: 50, PostCropVignetteFeather: 50, PostCropVignetteRoundness: 0,
    GrainAmount: 0, GrainSize: 25, GrainFrequency: 50,
    Sharpness: 0, SharpenRadius: 1, SharpenDetail: 25, SharpenEdgeMasking: 0, LuminanceSmoothing: 0, ColorNoiseReduction: 0, PostCropVignetteHighlightContrast: 0,
  };
  for (const h of HUES) { a['HueAdjustment' + h] = 0; a['SaturationAdjustment' + h] = 0; a['LuminanceAdjustment' + h] = 0; a['GrayMixer' + h] = 0; }
  return a;
}
const DEF = defAdj();
const CURVE_KEYS = ['ToneCurvePV2012', 'ToneCurvePV2012Red', 'ToneCurvePV2012Green', 'ToneCurvePV2012Blue'];
const GROUPS = {
  light: ['Exposure2012', 'Contrast2012', 'Highlights2012', 'Shadows2012', 'Whites2012', 'Blacks2012'],
  curve: [...CURVE_KEYS, 'ParametricShadows', 'ParametricDarks', 'ParametricLights', 'ParametricHighlights', 'ParametricShadowSplit', 'ParametricMidtoneSplit', 'ParametricHighlightSplit'],
  color: ['IncrementalTemperature', 'IncrementalTint', 'Vibrance', 'Saturation', 'ConvertToGrayscale',
    ...HUES.flatMap(h => ['HueAdjustment' + h, 'SaturationAdjustment' + h, 'LuminanceAdjustment' + h, 'GrayMixer' + h]),
    'SplitToningShadowHue', 'SplitToningShadowSaturation', 'SplitToningHighlightHue', 'SplitToningHighlightSaturation', 'SplitToningBalance',
    'ColorGradeMidtoneHue', 'ColorGradeMidtoneSat', 'ColorGradeShadowLum', 'ColorGradeMidtoneLum', 'ColorGradeHighlightLum', 'ColorGradeBlending',
    'ColorGradeGlobalHue', 'ColorGradeGlobalSat', 'ColorGradeGlobalLum',
    'ShadowTint', 'RedHue', 'RedSaturation', 'GreenHue', 'GreenSaturation', 'BlueHue', 'BlueSaturation'],
  effects: ['Texture', 'Clarity2012', 'Dehaze', 'PostCropVignetteAmount', 'PostCropVignetteMidpoint', 'PostCropVignetteFeather', 'PostCropVignetteRoundness', 'PostCropVignetteHighlightContrast', 'GrainAmount', 'GrainSize', 'GrainFrequency'],
  detail: ['Sharpness', 'SharpenRadius', 'SharpenDetail', 'SharpenEdgeMasking', 'LuminanceSmoothing', 'ColorNoiseReduction'],
};
const GROUP_NAMES = { light: '라이트', curve: '곡선', color: '컬러', effects: '효과', detail: '디테일' };
const LEGACY = { Exposure: 'Exposure2012', Contrast: 'Contrast2012', Highlights: 'Highlights2012', Shadows: 'Shadows2012', Whites: 'Whites2012', Blacks: 'Blacks2012', Clarity: 'Clarity2012', ToneCurve: 'ToneCurvePV2012', ToneCurveRed: 'ToneCurvePV2012Red', ToneCurveGreen: 'ToneCurvePV2012Green', ToneCurveBlue: 'ToneCurvePV2012Blue' };
const NESTED = ['Look', 'MaskGroupBasedCorrections', 'GradientBasedCorrections', 'CircularGradientBasedCorrections', 'PaintBasedCorrections', 'RetouchAreas', 'RetouchInfo', 'RangeMaskMapInfo', 'PointColors', 'LensBlur'];

function xmlDecode(s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&'); }
function xmlEncode(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

/* XMP 프리셋 텍스트 → {name, group, values, notes} (프리셋이 아니면 null) */
function parseXMP(text, fallbackName) {
  if (!/crs:|camera-raw-settings/.test(text)) return null;
  const notes = [];
  let name = '', group = '';
  const nm = text.match(/<crs:Name>\s*<rdf:Alt>\s*<rdf:li[^>]*>([^<]*)<\/rdf:li>/);
  if (nm) name = xmlDecode(nm[1].trim());
  const gm = text.match(/<crs:Group>\s*<rdf:Alt>\s*<rdf:li[^>]*>([^<]*)<\/rdf:li>/);
  if (gm) group = xmlDecode(gm[1].trim());
  let look = '';
  const lm = text.match(/<crs:Look[\s>][\s\S]*?crs:Name="([^"]*)"/) || text.match(/<crs:Look>[\s\S]*?<crs:Name>([^<]*)</);
  if (lm) look = xmlDecode(lm[1]);
  let body = text;
  for (const t of NESTED) {
    const re = new RegExp('<crs:' + t + '[\\s>][\\s\\S]*?<\\/crs:' + t + '>', 'g');
    if (re.test(body)) { if (/Corrections/.test(t)) notes.push('마스크'); body = body.replace(re, ''); }
  }
  const raw = {}, curves = {};
  for (const m of body.matchAll(/crs:([A-Za-z0-9_]+)\s*=\s*"([^"]*)"/g)) raw[m[1]] = m[2];
  for (const m of body.matchAll(/<crs:([A-Za-z0-9_]+)>([^<]*)<\/crs:\1>/g)) if (!(m[1] in raw)) raw[m[1]] = m[2].trim();
  for (const m of body.matchAll(/<crs:(ToneCurve[A-Za-z0-9]*)>\s*<rdf:Seq>([\s\S]*?)<\/rdf:Seq>/g)) {
    const pts = [...m[2].matchAll(/<rdf:li>\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*<\/rdf:li>/g)].map(p => [Math.round(+p[1]), Math.round(+p[2])]);
    if (pts.length >= 2) curves[m[1]] = pts;
  }
  const values = {};
  const put = (k, v) => {
    if (!(k in DEF)) return;
    if (typeof DEF[k] === 'boolean') values[k] = /^true$/i.test(v);
    else if (typeof DEF[k] === 'number') { const f = parseFloat(v); if (isFinite(f)) values[k] = f; }
  };
  for (const [k, v] of Object.entries(raw)) { if (k in DEF) put(k, v); }
  for (const [k, v] of Object.entries(raw)) { const nk = LEGACY[k]; if (nk && !(nk in values) && !(nk in raw)) put(nk, v); }
  for (const [k, v] of Object.entries(curves)) { const nk = k in DEF ? k : LEGACY[k]; if (nk && CURVE_KEYS.includes(nk) && (k in DEF || !(nk in curves))) values[nk] = v; }
  /* RAW 기준 절대 색온도는 근사값으로 환산 */
  if (!('IncrementalTemperature' in values) && raw.Temperature && /custom/i.test(raw.WhiteBalance || 'Custom')) {
    const T = parseFloat(raw.Temperature);
    if (T > 1500 && T < 50000) { values.IncrementalTemperature = Math.round(Math.max(-100, Math.min(100, 110 * Math.log2(T / 5500)))); notes.push('색온도 근사'); }
    const ti = parseFloat(raw.Tint);
    if (isFinite(ti) && !('IncrementalTint' in values)) values.IncrementalTint = Math.round(Math.max(-100, Math.min(100, (ti - 10) * 0.7)));
  }
  if (/monochrome|b&w|black\s*&\s*white|흑백/i.test(look) || /B&W|Black & White/i.test(raw.Treatment || '')) values.ConvertToGrayscale = true;
  else if (look && !/^Adobe (Color|Standard)$/i.test(look)) notes.push('프로파일 “' + look + '”');
  if (!Object.keys(values).length && !name) return null;
  return { name: name || fallbackName || '이름 없는 프리셋', group, values, notes };
}

function uuid() { return 'xxxxxxxxxxxx4xxxyxxxxxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }).toUpperCase(); }
function fmtSigned(k, v) {
  if (k === 'Exposure2012') return (v >= 0 ? '+' : '') + v.toFixed(2);
  const unsigned = /^(Parametric.*Split|SplitToning.*(Hue|Saturation)|ColorGrade(MidtoneHue|MidtoneSat|GlobalHue|GlobalSat|Blending)|PostCropVignette(Midpoint|Feather)|Grain|Sharpness|LuminanceSmoothing|ColorNoiseReduction)/.test(k);
  const r = Math.round(v);
  return unsigned ? String(r) : (r > 0 ? '+' + r : String(r));
}
function toXMP(preset) {
  const v = preset.values, attrs = [], elems = [];
  for (const k of Object.keys(v)) {
    if (CURVE_KEYS.includes(k)) {
      elems.push(`   <crs:${k}>\n    <rdf:Seq>\n${v[k].map(p => `     <rdf:li>${Math.round(p[0])}, ${Math.round(p[1])}</rdf:li>`).join('\n')}\n    </rdf:Seq>\n   </crs:${k}>`);
    } else if (typeof v[k] === 'boolean') attrs.push(`crs:${k}="${v[k] ? 'True' : 'False'}"`);
    else attrs.push(`crs:${k}="${fmtSigned(k, v[k])}"`);
  }
  if ('IncrementalTemperature' in v || 'IncrementalTint' in v) attrs.push('crs:WhiteBalance="Custom"');
  if (CURVE_KEYS.some(k => k in v)) attrs.push('crs:ToneCurveName2012="Custom"');
  const alt = (tag, s) => `   <crs:${tag}>\n    <rdf:Alt>\n     <rdf:li xml:lang="x-default">${xmlEncode(s)}</rdf:li>\n    </rdf:Alt>\n   </crs:${tag}>`;
  return `<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Hyeonsangso 1.0">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"
   crs:PresetType="Normal"
   crs:Cluster=""
   crs:UUID="${uuid()}"
   crs:SupportsAmount="False"
   crs:SupportsColor="True"
   crs:SupportsMonochrome="True"
   crs:SupportsHighDynamicRange="True"
   crs:SupportsNormalDynamicRange="True"
   crs:SupportsSceneReferred="True"
   crs:SupportsOutputReferred="True"
   crs:RequiresRGBTables="False"
   crs:CameraModelRestriction=""
   crs:Copyright=""
   crs:ContactInfo=""
   crs:Version="15.0"
   crs:ProcessVersion="11.0"
   ${attrs.join('\n   ')}
   crs:HasSettings="True">
${alt('Name', preset.name)}
${alt('ShortName', '')}
${alt('SortName', '')}
${alt('Group', preset.group || '')}
${alt('Description', '')}
${elems.join('\n')}
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
`;
}

/* ----- ZIP (저장: 무압축 쓰기 / 읽기: deflate 지원) ----- */
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zipStore(files) {
  const enc = new TextEncoder(), chunks = [], central = []; let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, 0, true); h.setUint16(12, 0x21, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    chunks.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, 0, true); c.setUint16(14, 0x21, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + data.length;
  }
  const csize = central.reduce((s, x) => s + x.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
  return new Blob([...chunks, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
}
async function unzipTexts(buf, filter) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf), out = [];
  let e = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) return out;
  const count = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
  const dec = new TextDecoder();
  for (let i = 0; i < count && p + 46 <= u8.length; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csz = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    if (!filter(name) || name.endsWith('/')) continue;
    const ds = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
    const comp = u8.subarray(ds, ds + csz);
    try {
      let data;
      if (method === 0) data = comp;
      else if (method === 8 && typeof DecompressionStream !== 'undefined') data = new Uint8Array(await new Response(new Blob([comp]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      else continue;
      out.push({ name, text: dec.decode(data) });
    } catch (err) { /* 손상된 항목은 건너뜀 */ }
  }
  return out;
}

/* ----- 기본 제공 프리셋 (이 앱에서 만든 값) ----- */
const BUILTIN = [
  { id: 'b-warmfilm', name: '따뜻한 필름', values: { Exposure2012: 0.1, Contrast2012: 12, Highlights2012: -35, Shadows2012: 28, Blacks2012: 14, IncrementalTemperature: 14, IncrementalTint: 4, Vibrance: 12, Saturation: -8, ToneCurvePV2012: [[0, 22], [64, 68], [128, 132], [192, 198], [255, 244]], SplitToningShadowHue: 40, SplitToningShadowSaturation: 18, SplitToningHighlightHue: 48, SplitToningHighlightSaturation: 14, GrainAmount: 22, PostCropVignetteAmount: -14 } },
  { id: 'b-coolmatte', name: '서늘한 매트', values: { Contrast2012: -10, Highlights2012: -30, Shadows2012: 35, Whites2012: -12, IncrementalTemperature: -12, Vibrance: -6, Saturation: -14, ToneCurvePV2012: [[0, 30], [70, 72], [128, 128], [200, 204], [255, 240]], SplitToningShadowHue: 215, SplitToningShadowSaturation: 16, Clarity2012: -8 } },
  { id: 'b-tealorange', name: '청록과 주황', values: { Contrast2012: 18, Highlights2012: -25, Shadows2012: 15, Vibrance: 20, HueAdjustmentAqua: -18, HueAdjustmentBlue: -30, SaturationAdjustmentBlue: -10, SaturationAdjustmentOrange: 18, HueAdjustmentYellow: -25, SaturationAdjustmentGreen: -35, HueAdjustmentGreen: -30, SplitToningShadowHue: 195, SplitToningShadowSaturation: 22, SplitToningHighlightHue: 35, SplitToningHighlightSaturation: 16, Clarity2012: 10 } },
  { id: 'b-clean', name: '맑고 선명하게', values: { Exposure2012: 0.15, Contrast2012: 14, Highlights2012: -40, Shadows2012: 30, Whites2012: 18, Blacks2012: -12, Vibrance: 22, Texture: 14, Clarity2012: 12, Dehaze: 8, Sharpness: 45 } },
  { id: 'b-bw', name: '흑백 콘트라스트', values: { ConvertToGrayscale: true, Contrast2012: 32, Highlights2012: -20, Shadows2012: 10, Whites2012: 20, Blacks2012: -24, Clarity2012: 18, GrayMixerBlue: -30, GrayMixerOrange: 15, GrainAmount: 30, GrainSize: 30, PostCropVignetteAmount: -18 } },
  { id: 'b-fade', name: '빛바랜 사진', values: { Exposure2012: 0.2, Contrast2012: -18, Highlights2012: -20, Shadows2012: 20, Saturation: -22, IncrementalTemperature: 8, ToneCurvePV2012: [[0, 40], [80, 86], [160, 164], [255, 232]], ToneCurvePV2012Blue: [[0, 14], [255, 240]], SplitToningHighlightHue: 55, SplitToningHighlightSaturation: 20, GrainAmount: 35, GrainSize: 40 } },
];
