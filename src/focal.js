'use strict';
/* ---------- 해상도 한도 · EXIF 화각 · 화각 기준 자르기 ---------- */
const IS_IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent));
const MAX_AREA = IS_IOS ? 16.0e6 : 60e6; /* iOS 사파리는 캔버스 한 장 약 1,677만 화소가 한도 */
function capScale(w, h) { return Math.min(1, Math.sqrt(MAX_AREA / (w * h)), Math.min(MAXSRC, renderer.maxTex) / Math.max(w, h)); }
async function decodeCapped(blob) {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }), w = bmp.width, h = bmp.height, s = capScale(w, h), c = mk(w * s, h * s), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, c.width, c.height); if (bmp.close) bmp.close(); return { c, w, h };
}
/* JPEG·HEIC 안의 Exif에서 35mm 환산 초점거리·기종을 읽는다 */
function parseTiff(dv) {
  const bo = dv.getUint16(0), le = bo === 0x4949; if (!le && bo !== 0x4d4d) return null;
  const g16 = o => dv.getUint16(o, le), g32 = o => dv.getUint32(o, le), out = {};
  const str = (o, n) => { let s = ''; for (let k = 0; k < n; k++) { const c = dv.getUint8(o + k); if (!c) break; s += String.fromCharCode(c); } return s.trim(); };
  const ifd = (off, fn) => { const n = g16(off); for (let k = 0; k < n && k < 400; k++) { const e = off + 2 + k * 12; fn(g16(e), g32(e + 4), e + 8); } };
  let ex = 0;
  ifd(g32(4), (tag, cnt, vo) => { if (tag === 0x8769) ex = g32(vo); else if (tag === 0x010f || tag === 0x0110) out[tag === 0x010f ? 'make' : 'model'] = str(cnt > 4 ? g32(vo) : vo, Math.min(cnt, 64)); });
  if (ex) ifd(ex, (tag, cnt, vo) => { if (tag === 0xa405) out.f35 = g16(vo); else if (tag === 0x920a) { const o = g32(vo); out.f = g32(o) / (g32(o + 4) || 1); } });
  return out;
}
async function readExif(file) {
  try {
    const parts = [await file.slice(0, 524288).arrayBuffer()];
    if (file.size > 524288) parts.push(await file.slice(Math.max(524288, file.size - 262144)).arrayBuffer());
    for (const buf of parts) {
      const u = new Uint8Array(buf);
      for (let i = 0; i + 16 < u.length; i++) if (u[i] === 0x45 && u[i + 1] === 0x78 && u[i + 2] === 0x69 && u[i + 3] === 0x66 && u[i + 4] === 0 && u[i + 5] === 0) {
        try { const r = parseTiff(new DataView(buf, i + 6)); if (r) return r; } catch (e) { }
      }
    }
  } catch (e) { }
  return null;
}
async function patchRec(f) { const s = source; if (!s || !s.id || s.sample) return; const rec = await libTx('readonly', st => st.get(s.id)); if (!rec) return; Object.assign(rec, f); await libTx('readwrite', st => st.put(rec)); }
const FOCALS = [28, 35, 40, 50, 75], SRC_FOCALS = [13, 24, 26, 28, 35, 48, 77, 120];
function curFocal() { const fs = source && source.focal; if (!fs) return 0; const [W, H] = oriented(), c = getCrop(); return fs * Math.hypot(W, H) / Math.hypot(c.w, c.h); }
function focalText() { const c = getCrop(); return `원본 ${source.focal}mm${source.camera ? ' · ' + source.camera : ''} → 지금 약 ${Math.round(curFocal())}mm · ${(c.w * c.h / 1e6).toFixed(1)}MP`; }
function focalRow() {
  const fs = source && source.focal;
  if (!fs || state.focalEdit) return `<div class="row focal"><span class="focal-cur">${fs ? '원본 화각 고르기' : '원본 화각 정보 없음'}</span>${SRC_FOCALS.map(f => `<button class="chip" data-act="setSrcFocal" data-f="${f}" aria-pressed="${f === fs}">${f}mm</button>`).join('')}</div><p class="note">찍은 렌즈의 화각을 고르면 화각 버튼으로 자를 수 있습니다. 아이폰 기본 카메라는 24mm(14 Pro 이후) 또는 26mm입니다.</p>`;
  const cur = curFocal();
  return `<div class="row focal"><span class="focal-cur" id="focalInfo">${focalText()}</span><button class="chip link" data-act="editSrcFocal">변경</button></div><div class="row focal">${FOCALS.map(f => `<button class="chip" data-act="focal" data-f="${f}" aria-pressed="${Math.abs(cur - f) < 0.6}"${f < fs - 0.5 ? ' disabled' : ''}>${f}mm</button>`).join('')}</div>${FOCALS.some(f => f < fs - 0.5) ? '<p class="note">원본보다 넓은 화각은 확장 탭의 AI 확장으로 만들 수 있습니다.</p>' : ''}`;
}
function setFocal(ft) {
  const fs = source.focal; if (!fs || ft < fs - 0.5) return;
  const [W, H] = oriented(), c = getCrop(), r = state.cropRatio || c.w / c.h, D = Math.hypot(W, H) * fs / ft, w = D * r / Math.sqrt(1 + r * r), h = w / r;
  let best = null;
  for (let i = 0; i <= 20 && !best; i++) { const t = i / 20, cand = { cx: c.cx * (1 - t), cy: c.cy * (1 - t), w, h }; if (cropValid(cand)) best = cand; }
  state.geo.crop = best || maxRectAt(0, 0, r, w) || state.geo.crop;
  normalizeCrop(); commit(); renderPanel(); requestRender();
}
function resNote() {
  const o = source && source.orig; if (!o || (o.w <= source.canvas.width + 1 && o.h <= source.canvas.height + 1)) return '';
  return `<br><span style="font-family:var(--font-ui)">원본 ${o.w} × ${o.h}px · ${IS_IOS ? '아이폰·아이패드 브라우저는 사진 한 장에 약 1,600만 화소까지만 처리할 수 있어 줄여서 편집·저장합니다.' : '이 기기에서 처리할 수 있는 크기로 줄여서 편집·저장합니다.'}</span>`;
}
Object.assign(ACTIONS, {
  focal(t) { setFocal(+t.dataset.f); },
  setSrcFocal(t) { source.focal = +t.dataset.f; state.focalEdit = false; patchRec({ focal: source.focal }); renderPanel(); },
  editSrcFocal() { state.focalEdit = !state.focalEdit; renderPanel(); },
});

/* ---------- 촬영 정보(Exif) 옮겨 담기: 원본에서 TIFF 블록을 꺼내 저장 JPG의 APP1로 넣는다 ----------
   JPEG는 APP1 길이를 그대로, HEIC 등은 IFD를 따라가 끝을 계산한다. 넣을 때 회전=1(이미 반영), 크기=저장 크기,
   색 공간=sRGB로 고치고, 보정 전 모습인 미리보기 썸네일(IFD1)은 연결을 끊는다 */
const EXIF_SZ = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
function tiffExtent(dv) {
  const le = dv.getUint16(0) === 0x4949, g16 = o => dv.getUint16(o, le), g32 = o => dv.getUint32(o, le), seen = new Set();
  let end = 8;
  const walk = off => {
    if (!off || seen.has(off) || off + 2 > dv.byteLength || seen.size > 8) return; seen.add(off);
    const n = Math.min(g16(off), 400); end = Math.max(end, off + 6 + n * 12);
    for (let k = 0; k < n; k++) {
      const e = off + 2 + k * 12, tag = g16(e), sz = (EXIF_SZ[g16(e + 2)] || 1) * g32(e + 4);
      if (sz > 4) end = Math.max(end, g32(e + 8) + sz);
      if (tag === 0x8769 || tag === 0x8825 || tag === 0xA005) walk(g32(e + 8));
    }
  };
  walk(g32(4));
  return end;
}
async function extractExif(file) {
  try {
    if (!file || !file.slice) return null;
    const parts = [await file.slice(0, 524288).arrayBuffer()];
    if (file.size > 524288) parts.push(await file.slice(Math.max(524288, file.size - 262144)).arrayBuffer());
    for (const buf of parts) {
      const u = new Uint8Array(buf);
      for (let i = 4; i + 16 < u.length; i++) {
        if (!(u[i] === 0x45 && u[i + 1] === 0x78 && u[i + 2] === 0x69 && u[i + 3] === 0x66 && u[i + 4] === 0 && u[i + 5] === 0)) continue;
        const t0 = i + 6, bo = (u[t0] << 8) | u[t0 + 1]; if (bo !== 0x4949 && bo !== 0x4d4d) continue;
        let len = 0;
        if (u[i - 4] === 0xFF && u[i - 3] === 0xE1) len = ((u[i - 2] << 8) | u[i - 1]) - 8;
        else { try { len = tiffExtent(new DataView(buf, t0)); } catch (e) { len = 0; } }
        if (len > 8 && t0 + len <= u.length && len <= 65000) return u.slice(t0, t0 + len);
      }
    }
  } catch (e) { }
  return null;
}
function fixExif(t, w, h) {
  const dv = new DataView(t.buffer, t.byteOffset, t.byteLength), le = dv.getUint16(0) === 0x4949;
  const g16 = o => dv.getUint16(o, le), g32 = o => dv.getUint32(o, le), s16 = (o, v) => dv.setUint16(o, v, le), s32 = (o, v) => dv.setUint32(o, v, le);
  const num = (type, e, v) => { if (type === 3) s16(e + 8, v); else if (type === 4) s32(e + 8, v); };
  const ifd = (off, fn) => { if (!off || off + 2 > dv.byteLength) return 0; const n = g16(off); for (let k = 0; k < n; k++) { const e = off + 2 + k * 12; if (e + 12 <= dv.byteLength) fn(g16(e), g16(e + 2), e); } return off + 2 + n * 12; };
  let ex = 0;
  const next = ifd(g32(4), (tag, type, e) => { if (tag === 0x0112) s16(e + 8, 1); else if (tag === 0x8769) ex = g32(e + 8); else if (tag === 0x0100) num(type, e, w); else if (tag === 0x0101) num(type, e, h); });
  if (next && next + 4 <= dv.byteLength) s32(next, 0);
  ifd(ex, (tag, type, e) => { if (tag === 0xA002) num(type, e, w); else if (tag === 0xA003) num(type, e, h); else if (tag === 0xA001) s16(e + 8, 1); });
}
async function withExif(blob, tiff, w, h) {
  try {
    const t = tiff.slice(); fixExif(t, w, h);
    const j = new Uint8Array(await blob.arrayBuffer()); if (j[0] !== 0xFF || j[1] !== 0xD8 || t.length + 8 > 65535) return blob;
    const p = j[2] === 0xFF && j[3] === 0xE0 ? 4 + ((j[4] << 8) | j[5]) : 2, L = t.length + 8, seg = new Uint8Array(10 + t.length);
    seg.set([0xFF, 0xE1, L >> 8, L & 255, 0x45, 0x78, 0x69, 0x66, 0, 0]); seg.set(t, 10);
    return new Blob([j.subarray(0, 2), seg, j.subarray(p)], { type: 'image/jpeg' });
  } catch (e) { return blob; }
}
