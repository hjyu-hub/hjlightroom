'use strict';
/* ---------- 부분 보정(마스크) · 핀치 확대/이동 ---------- */
const MASK_MAX = 4, MASK_RES = 640;
const MASK_NAMES = { linear: '선형', radial: '원형', brush: '브러시', face: '얼굴' };
const maskCache = new Map();
let maskSeq = 0, brushCursor = null, suppressTapUntil = 0;
const defMaskAdj = () => Object.fromEntries(MASK_KEYS.map(k => [k, 0]));
const sm01 = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

/* 화면(출력 프레임 0..1) ↔ 원본 사진(0..1) 좌표 */
function outToSrc(u, v) {
  const g = state.geo, c = getCrop(), t = -g.angle * Math.PI / 180;
  let x = c.cx + (u - 0.5) * c.w, y = c.cy + (v - 0.5) * c.h;
  [x, y] = [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t)];
  for (let i = 0; i < g.rot90; i++) [x, y] = [y, -x];
  if (g.flipH) x = -x;
  return [x / source.canvas.width + 0.5, y / source.canvas.height + 0.5];
}
function srcToOut(sx, sy) {
  const g = state.geo, c = getCrop(), t = g.angle * Math.PI / 180;
  let x = (sx - 0.5) * source.canvas.width, y = (sy - 0.5) * source.canvas.height;
  if (g.flipH) x = -x;
  for (let i = 0; i < g.rot90; i++) [x, y] = [-y, x];
  [x, y] = [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t)];
  return [(x - c.cx) / c.w + 0.5, (y - c.cy) / c.h + 0.5];
}
const srcLong = () => Math.max(source.canvas.width, source.canvas.height);
function evToOut(e) { const r = els.gl.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; }
function outToStage(u, v) { const r = els.gl.getBoundingClientRect(), s = els.stage.getBoundingClientRect(); return [r.left - s.left + u * r.width, r.top - s.top + v * r.height]; }

/* 마스크를 원본 좌표계의 회색 캔버스로 그린다 */
function maskSize() { const k = MASK_RES / srcLong(); return [Math.max(2, Math.round(source.canvas.width * k)), Math.max(2, Math.round(source.canvas.height * k))]; }
function drawDabs(x, st, from) {
  const [w, h] = [x.canvas.width, x.canvas.height], R = Math.max(1, st.r * MASK_RES), hard = R * (1 - clamp(st.feather / 100, 0, 0.98)), step = Math.max(1, R * 0.25);
  x.globalCompositeOperation = st.erase ? 'destination-out' : 'source-over'; x.globalAlpha = clamp(st.flow / 100, 0.05, 1) * 0.6;
  const dab = (px, py) => { const g = x.createRadialGradient(px, py, hard, px, py, R); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.beginPath(); x.arc(px, py, R, 0, 7); x.fill(); };
  const P = st.pts;
  if (from === 0 && P.length) dab(P[0][0] * w, P[0][1] * h);
  for (let i = Math.max(1, from); i < P.length; i++) {
    const ax = P[i - 1][0] * w, ay = P[i - 1][1] * h, bx = P[i][0] * w, by = P[i][1] * h, n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 1; k <= n; k++) dab(ax + (bx - ax) * k / n, ay + (by - ay) * k / n);
  }
  x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
}
function maskKey(m) { return m.type === 'seg' ? 's' + m.cls + (m.invert ? 1 : 0) + (source.seg ? 1 : 0) : m.type === 'face' ? 'f' + JSON.stringify(m.faces) : m.type === 'brush' ? 'b' + m.strokes.length + ':' + m.strokes.reduce((s, t) => s + t.pts.length, 0) : JSON.stringify([m.a, m.b, m.c, m.rx, m.ry, m.feather, m.invert]); }
function maskEntry(m) {
  let e = maskCache.get(m.id);
  if (!e) { e = { src: null, key: '', baked: null, bkey: '', ver: 0 }; maskCache.set(m.id, e); }
  const [w, h] = maskSize(), key = maskKey(m) + '|' + w + 'x' + h;
  if (!e.src || e.src.width !== w || e.src.height !== h) { e.src = mk(w, h); e.key = ''; }
  if (e.key !== key) {
    const x = e.src.getContext('2d'); x.clearRect(0, 0, w, h);
    if (m.type === 'brush') m.strokes.forEach(st => drawDabs(x, st, 0));
    else if (m.type === 'face') faceAlpha(m, x, w, h);
    else if (m.type === 'seg') segAlpha(m, x, w, h);
    else {
      const im = x.createImageData(w, h), d = im.data, L = MASK_RES;
      const ax = m.type === 'linear' ? m.a[0] * w : m.c[0] * w, ay = m.type === 'linear' ? m.a[1] * h : m.c[1] * h;
      const dx = m.type === 'linear' ? m.b[0] * w - ax : 0, dy = m.type === 'linear' ? m.b[1] * h - ay : 0, len2 = Math.max(1e-9, dx * dx + dy * dy);
      const rx = Math.max(1e-3, (m.rx || 0) * L), ry = Math.max(1e-3, (m.ry || 0) * L), f = Math.max(0.01, clamp((m.feather ?? 50) / 100, 0, 1));
      for (let y = 0, i = 0; y < h; y++) for (let xx = 0; xx < w; xx++, i += 4) {
        let a;
        if (m.type === 'linear') a = 1 - sm01(((xx + 0.5 - ax) * dx + (y + 0.5 - ay) * dy) / len2);
        else { const r = Math.hypot((xx + 0.5 - ax) / rx, (y + 0.5 - ay) / ry); a = 1 - sm01((r - (1 - f)) / f); if (m.invert) a = 1 - a; }
        d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.round(a * 255);
      }
      x.putImageData(im, 0, 0);
    }
    e.key = key; e.bkey = '';
  }
  return e;
}
function bakeMask(e) {
  const bkey = e.key + '|' + JSON.stringify(state.geo);
  if (e.bkey === bkey && e.baked) return;
  const b = bake(e.src, MASK_RES, false, source.canvas), o = mk(b.width, b.height), x = o.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, o.width, o.height); x.drawImage(b, 0, 0);
  e.baked = o; e.bkey = bkey; e.ver = ++maskSeq;
}
function maskLayers() {
  if (!source) return [];
  return state.masks.slice(0, MASK_MAX).map(m => { const e = maskEntry(m); bakeMask(e); return { canvas: e.baked, ver: e.ver, adj: m.adj }; });
}

/* 얼굴 피부 영역: 얼굴 타원 안에서 피부색과 비슷한 곳만 (눈·입술·머리카락은 덜 선택) */
function faceAlpha(m, x, w, h) {
  const t = mk(w, h), tx = t.getContext('2d', { willReadFrequently: true }); tx.imageSmoothingQuality = 'high'; tx.drawImage(source.canvas, 0, 0, w, h);
  const px = tx.getImageData(0, 0, w, h).data, out = new Float32Array(w * h);
  const ycc = i => { const r = px[i], g = px[i + 1], b = px[i + 2]; return [0.299 * r + 0.587 * g + 0.114 * b, 128 - 0.169 * r - 0.331 * g + 0.5 * b, 128 + 0.5 * r - 0.419 * g - 0.081 * b]; };
  for (const f of m.faces) {
    const cx = f.x * w, cy = f.y * h, rw = f.w * w, rh = f.h * h, cb = [], cr = [];
    for (let y = Math.round(cy - rh * 0.1); y <= cy + rh * 0.2; y++) for (let xx = Math.round(cx - rw * 0.25); xx <= cx + rw * 0.25; xx++) if (xx >= 0 && y >= 0 && xx < w && y < h) { const v = ycc((y * w + xx) * 4); cb.push(v[1]); cr.push(v[2]); }
    if (!cb.length) continue; cb.sort((a, b) => a - b); cr.sort((a, b) => a - b);
    const mb = cb[cb.length >> 1], mr = cr[cr.length >> 1];
    for (let y = Math.max(0, Math.floor(cy - rh * 0.8)); y < Math.min(h, cy + rh * 0.8); y++) for (let xx = Math.max(0, Math.floor(cx - rw * 0.75)); xx < Math.min(w, cx + rw * 0.75); xx++) {
      const e = 1 - sm01((Math.hypot((xx - cx) / (rw * 0.64), (y - cy + rh * 0.03) / (rh * 0.74)) - 0.72) / 0.28); if (e <= 0) continue;
      const v = ycc((y * w + xx) * 4), a = e * (1 - sm01((Math.hypot(v[1] - mb, v[2] - mr) - 9) / 16)) * sm01((v[0] - 40) / 45);
      if (a > out[y * w + xx]) out[y * w + xx] = a;
    }
  }
  const im = x.createImageData(w, h); for (let i = 0; i < w * h; i++) { im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = 255; im.data[i * 4 + 3] = Math.round(out[i] * 255); }
  x.putImageData(im, 0, 0);
  const sm = mk(w / 3, h / 3), sx = sm.getContext('2d'); sx.imageSmoothingQuality = 'high'; sx.drawImage(x.canvas, 0, 0, sm.width, sm.height);
  x.clearRect(0, 0, w, h); x.imageSmoothingQuality = 'high'; x.drawImage(sm, 0, 0, w, h);
}
function setSkin(m, v) { m.skin = v; m.adj.texture = -Math.round(v * 0.9); m.adj.clarity = -Math.round(v * 0.35); }
/* 얼굴 크기 변형 목록 (화면 프레임 좌표) */
function warpList() {
  if (!source) return [];
  const c = getCrop(), out = [], asp = c.w / c.h;
  for (const m of state.masks) if (m.type === 'face' && m.size) for (const f of m.faces) {
    const [u, v] = srcToOut(f.x, f.y), odd = state.geo.rot90 % 2, fw = (odd ? f.h * source.canvas.height : f.w * source.canvas.width) / c.w, fh = (odd ? f.w * source.canvas.width : f.h * source.canvas.height) / c.h;
    if (out.length < 4) out.push({ u, v, r: 1.5 * Math.max(fw * asp, fh), k: -m.size / 100 * 0.45 });
  }
  return out;
}
async function addFaceMask() {
  if (!AI.manifest || !AI.manifest.face || typeof aiFaces !== 'function') return toast('이 화면에서는 얼굴 인식을 쓸 수 없습니다', 3600);
  let faces = [];
  try { faces = await aiFaces(source.canvas); } catch (e) { console.warn(e); busy(false); return toast('얼굴 인식에 실패했습니다. 브러시로 직접 칠해 보정할 수 있습니다.', 4000); }
  busy(false);
  if (!faces.length) return toast('사진에서 얼굴을 찾지 못했습니다. 브러시로 직접 칠해 보정할 수 있습니다.', 4000);
  const m = { id: 'm' + Date.now().toString(36) + (maskSeq++), type: 'face', adj: defMaskAdj(), faces, skin: 0, size: 0 };
  setSkin(m, 40);
  state.masks.push(m); state.maskSel = state.masks.length - 1; state.maskOverlay = false;
  commit(); renderPanel(); requestRender(); toast(`얼굴 ${faces.length}개를 찾아 피부 보정을 적용했습니다`, 3200, { undo: true });
}
function addMask(type) {
  if (state.masks.length >= MASK_MAX) return toast(`마스크는 ${MASK_MAX}개까지 만들 수 있습니다`);
  state.segPick = false;
  if (type === 'face') return addFaceMask();
  const c = getCrop(), k = Math.max(c.w, c.h) / srcLong(), m = { id: 'm' + Date.now().toString(36) + (maskSeq++), type, adj: defMaskAdj() };
  if (type === 'linear') { m.a = outToSrc(0.5, 0.3); m.b = outToSrc(0.5, 0.7); }
  else if (type === 'radial') { m.c = outToSrc(0.5, 0.5); m.rx = 0.28 * k; m.ry = 0.28 * k; m.feather = 50; m.invert = false; }
  else m.strokes = [];
  state.masks.push(m); state.maskSel = state.masks.length - 1; state.maskOverlay = true;
  commit(); renderPanel(); requestRender();
  toast(type === 'brush' ? '사진 위를 문질러 보정할 곳을 칠하세요' : '점을 끌어 영역을 맞춘 뒤 아래 값을 조절하세요');
}
const selMask = () => state.masks[state.maskSel] || null;
function syncFaceSliders() { for (const [id, b] of Object.entries(binds)) { const inp = $(`input[data-b="${id}"]`, els.panel), out = $(`[data-r="${id}"]`, els.panel); if (inp && document.activeElement !== inp && +inp.value !== b.get()) { inp.value = b.get(); inp.dispatchEvent(new Event('rsync')); if (out) { out.textContent = slText(b, b.get()); out.classList.toggle('set', b.get() !== b.def); } } } }
const MASK_SL = [['exposure', '노출', -4, 4, 0.05], ['contrast', '대비', -100, 100], ['highlights', '밝은 영역', -100, 100], ['shadows', '어두운 영역', -100, 100], ['whites', '흰색 계열', -100, 100], ['blacks', '검정 계열', -100, 100],
  ['temp', '색온도', -100, 100], ['tint', '색조', -100, 100], ['saturation', '채도', -100, 100], ['hue', '색상', -100, 100], ['texture', '텍스처', -100, 100], ['clarity', '부분 대비', -100, 100], ['dehaze', '디헤이즈', -100, 100]];
function panelMask() {
  const m = selMask(), cnt = {};
  let h = `<div class="p-head">${state.masks.map((x, i) => { const nm = x.type === 'seg' ? SEG_LABELS[x.cls] : MASK_NAMES[x.type]; cnt[nm] = (cnt[nm] || 0) + 1; return chip(nm + ' ' + cnt[nm], `data-msel="${i}"`, i === state.maskSel); }).join('')}`;
  if (state.masks.length < MASK_MAX) h += Object.entries(MASK_NAMES).filter(([k]) => k !== 'face' || (AI.manifest && AI.manifest.face)).map(([k, v]) => `<button class="chip act" data-madd="${k}">+ ${v}</button>`).join('') + (AI.manifest && AI.manifest.seg ? `<button class="chip act" data-act="segPick" aria-pressed="${!!state.segPick}">+ AI 영역</button>` : '');
  h += `<span class="grow"></span>${m ? '<button class="chip link" data-act="delMask">삭제</button>' : ''}</div><div class="p-body">`;
  if (state.segPick) return h + `<p class="note">AI가 사진에서 고른 영역을 찾아 그 부분만 따로 보정합니다. 처음 한 번 모델(약 4MB)을 내려받습니다.</p><div class="row" style="padding-top:8px">${Object.entries(SEG_LABELS).map(([k, v]) => `<button class="btn" data-act="segAdd" data-cls="${k}">${v}</button>`).join('')}</div></div>`;
  if (!m) return h + `<p class="note">사진의 일부만 따로 보정합니다. <b>선형</b>은 하늘이나 바닥처럼 한쪽에서 서서히, <b>원형</b>은 인물이나 한 지점 주변, <b>브러시</b>는 손으로 칠한 곳에 적용됩니다. <b>얼굴</b>은 AI가 얼굴을 찾아 피부를 매끄럽게 하고 얼굴 크기를 조절합니다.</p></div>`;
  h += `<div class="row" style="padding:2px 0 4px">${sw('영역 표시', 'maskOverlay', state.maskOverlay)}${m.type === 'radial' ? sw('바깥쪽에 적용', 'maskInvert', m.invert) : ''}${m.type === 'seg' ? sw('반대로 적용', 'maskInvert', m.invert) : ''}${m.type === 'brush' ? sw('지우개', 'brushErase', state.brush.erase) + '<button class="chip" data-act="brushClear">모두 지우기</button>' : ''}<span style="flex:1"></span><button class="chip link" data-act="maskReset">값 초기화</button></div>`;
  const ms = (label, min, max, get, set, def) => slider({ label, min, max, def, get, set, sub: 1 });
  if (m.type === 'face') h += slider({ label: '피부 보정', min: 0, max: 100, def: 40, get: () => selMask().skin, set: v => { setSkin(selMask(), v); }, after: syncFaceSliders }) + slider({ label: '얼굴 크기', min: -50, max: 50, def: 0, get: () => selMask().size, set: v => { selMask().size = v; } });
  if (m.type === 'radial') h += ms('페더', 0, 100, () => selMask().feather, v => { selMask().feather = v; }, 50);
  if (m.type === 'brush') h += ms('크기', 2, 60, () => state.brush.size, v => { state.brush.size = v; }, 14) + ms('페더', 0, 100, () => state.brush.feather, v => { state.brush.feather = v; }, 60) + ms('흐름', 5, 100, () => state.brush.flow, v => { state.brush.flow = v; }, 70);
  h += MASK_SL.map(([k, label, min, max, step]) => slider({ label, min, max, step: step || 1, def: 0, get: () => selMask().adj[k], set: v => { selMask().adj[k] = v; if (v) state.maskOverlay = false; } })).join('');
  return h + `</div>`;
}
Object.assign(ACTIONS, {
  delMask() { const m = selMask(); if (!m) return; maskCache.delete(m.id); state.masks.splice(state.maskSel, 1); state.maskSel = Math.min(state.maskSel, state.masks.length - 1); commit(); renderPanel(); requestRender(); },
  maskOverlay() { state.maskOverlay = !state.maskOverlay; renderPanel(); requestRender(); },
  maskInvert() { const m = selMask(); m.invert = !m.invert; commit(); renderPanel(); requestRender(); },
  maskReset() { selMask().adj = defMaskAdj(); state.maskOverlay = true; commit(); renderPanel(); requestRender(); },
  brushErase() { state.brush.erase = !state.brush.erase; renderPanel(); },
  brushClear() { selMask().strokes = []; state.maskOverlay = true; commit(); renderPanel(); requestRender(); },
});

/* 마스크 손잡이 */
function maskHandles(m) {
  if (m.type === 'linear') return [{ k: 'a', p: m.a }, { k: 'b', p: m.b }];
  if (m.type === 'radial') { const sx = MASK_RES ? srcLong() / source.canvas.width : 1, sy = srcLong() / source.canvas.height; return [{ k: 'c', p: m.c }, { k: 'rx', p: [m.c[0] + m.rx * sx, m.c[1]] }, { k: 'ry', p: [m.c[0], m.c[1] + m.ry * sy] }]; }
  return [];
}
function drawMaskOverlay() {
  const ov = els.ov, r = els.stage.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1), pw = Math.round(r.width * dpr), ph = Math.round(r.height * dpr);
  if (ov.width !== pw || ov.height !== ph) { ov.width = pw; ov.height = ph; }
  const x = ov.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, r.width, r.height);
  const m = selMask(); if (!m) return;
  const P = (sx, sy) => outToStage(...srcToOut(sx, sy));
  x.lineWidth = 1.5; x.strokeStyle = 'rgba(255,255,255,.9)'; x.setLineDash([5, 4]);
  if (m.type === 'linear') {
    const dx = m.b[0] - m.a[0], dy = m.b[1] - m.a[1], asp = source.canvas.width / source.canvas.height, nx = -dy / asp, ny = dx * asp;
    x.beginPath(); for (const q of [m.a, m.b]) { x.moveTo(...P(q[0] - nx * 3, q[1] - ny * 3)); x.lineTo(...P(q[0] + nx * 3, q[1] + ny * 3)); } x.stroke();
    x.setLineDash([]); x.beginPath(); x.moveTo(...P(...m.a)); x.lineTo(...P(...m.b)); x.stroke();
  } else if (m.type === 'radial') {
    const sx = srcLong() / source.canvas.width, sy = srcLong() / source.canvas.height;
    x.beginPath(); for (let i = 0; i <= 64; i++) { const t = i / 64 * Math.PI * 2, q = P(m.c[0] + Math.cos(t) * m.rx * sx, m.c[1] + Math.sin(t) * m.ry * sy); i ? x.lineTo(...q) : x.moveTo(...q); } x.stroke();
  }
  x.setLineDash([]);
  for (const hd of maskHandles(m)) { const q = P(...hd.p); x.beginPath(); x.arc(q[0], q[1], hd.k === 'a' || hd.k === 'c' ? 9 : 7, 0, 7); x.fillStyle = hd.k === 'a' || hd.k === 'c' ? '#f0a63c' : '#fff'; x.fill(); x.lineWidth = 2; x.strokeStyle = 'rgba(0,0,0,.55)'; x.stroke(); }
  if (brushCursor) { x.beginPath(); x.arc(brushCursor[0], brushCursor[1], brushCursor[2], 0, 7); x.lineWidth = 1.5; x.strokeStyle = '#fff'; x.stroke(); }
}

/* ----- 스테이지 제스처: 핀치 확대, 이동, 마스크 조작 ----- */
function zoomAt(z, px, py) {
  const r = els.stage.getBoundingClientRect(), cx = r.width / 2 + view.x, cy = r.height / 2 + view.y, nz = clamp(z, 1, 8), k = nz / view.z;
  view.x = px - (px - cx) * k - r.width / 2; view.y = py - (py - cy) * k - r.height / 2; view.z = nz;
  if (nz === 1) { view.x = view.y = 0; }
  layoutStage(); requestRender(); settleZoom();
}
let zoomT = 0;
function settleZoom() {
  clearTimeout(zoomT);
  zoomT = setTimeout(() => {
    const want = view.z >= 1.6 && Math.max(getCrop().w, getCrop().h) > PREV * 1.15;
    if (want !== view.hires && (want || view.z < 1.3)) { view.hires = want; rebake(); }
  }, 350);
}
(() => {
  const pts = new Map(); let mode = null, st = null, lastTap = { t: 0, x: 0, y: 0 };
  const sp = e => { const r = els.stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const zoomable = () => state.tab !== 'crop' && state.tab !== 'expand';
  const brushR = () => state.brush.size / 100 * 0.5 * Math.max(getCrop().w, getCrop().h) / srcLong() / view.z;
  function endStroke(discard) {
    const m = selMask(); if (!m || !st || !st.stroke) return;
    if (discard) { m.strokes.pop(); maskCache.delete(m.id); } else commit();
    brushCursor = null; requestRender();
  }
  els.stage.addEventListener('pointerdown', e => {
    if (!zoomable() || !source || e.target.closest('#busy,#viewUi')) return;
    pts.set(e.pointerId, sp(e));
    if (pts.size === 2) {
      if (mode === 'brush') endStroke(st.stroke.pts.length < 6);
      const [a, b] = [...pts.values()]; mode = 'pinch'; suppressTapUntil = Date.now() + 400;
      st = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z: view.z, mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2 };
      return;
    }
    if (pts.size > 2) return;
    const p = sp(e), m = state.tab === 'mask' ? selMask() : null; mode = 'pan'; st = { p, x: view.x, y: view.y, moved: false };
    if (m) {
      for (const hd of maskHandles(m)) { const q = outToStage(...srcToOut(...hd.p)); if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 26) { mode = 'handle'; st = { k: hd.k, m }; break; } }
      if (mode === 'pan' && m.type === 'brush' && e.target === els.gl) {
        const s = outToSrc(...evToOut(e)), stroke = { pts: [s], r: brushR(), feather: state.brush.feather, flow: state.brush.flow, erase: state.brush.erase };
        m.strokes.push(stroke); mode = 'brush'; st = { stroke, m };
        const en = maskEntry(m); requestRender();
      }
    }
    try { els.stage.setPointerCapture(e.pointerId); } catch (err) { }
  });
  els.stage.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    const p = sp(e); pts.set(e.pointerId, p);
    if (mode === 'pinch' && pts.size >= 2) {
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      view.x += mx - st.mx; view.y += my - st.my; st.mx = mx; st.my = my;
      zoomAt(st.z * d / st.d, mx, my);
    } else if (mode === 'pan') {
      if (Math.hypot(p[0] - st.p[0], p[1] - st.p[1]) > 10) st.moved = true;
      if (view.z > 1 && st.moved) { view.x = st.x + p[0] - st.p[0]; view.y = st.y + p[1] - st.p[1]; suppressTapUntil = Date.now() + 300; layoutStage(); requestRender(); }
    } else if (mode === 'handle') {
      const m = st.m, s = outToSrc(...evToOut(e)), L = srcLong();
      if (st.k === 'a' || st.k === 'b') {
        if (st.k === 'a') { const dx = s[0] - m.a[0], dy = s[1] - m.a[1]; m.b = [m.b[0] + dx, m.b[1] + dy]; }
        m[st.k] = s;
      } else if (st.k === 'c') m.c = s;
      else if (st.k === 'rx') m.rx = Math.max(0.01, Math.abs(s[0] - m.c[0]) * source.canvas.width / L);
      else m.ry = Math.max(0.01, Math.abs(s[1] - m.c[1]) * source.canvas.height / L);
      state.maskOverlay = true; requestRender();
    } else if (mode === 'brush') {
      const m = st.m, s = outToSrc(...evToOut(e)), P = st.stroke.pts, last = P[P.length - 1];
      if (Math.hypot((s[0] - last[0]) * source.canvas.width, (s[1] - last[1]) * source.canvas.height) > st.stroke.r * srcLong() * 0.2) {
        P.push([+s[0].toFixed(4), +s[1].toFixed(4)]);
        const en = maskCache.get(m.id);
        if (en && en.src) { drawDabs(en.src.getContext('2d'), st.stroke, P.length - 1); en.key = maskKey(m) + '|' + en.src.width + 'x' + en.src.height; en.bkey = ''; }
      }
      const gr = els.gl.getBoundingClientRect();
      brushCursor = [p[0], p[1], st.stroke.r * srcLong() / Math.max(getCrop().w, getCrop().h) * Math.max(gr.width, gr.height)];
      requestRender();
    }
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return;
    const p = pts.get(e.pointerId); pts.delete(e.pointerId);
    if (mode === 'pinch') { if (pts.size < 2) { mode = pts.size ? 'idle' : null; suppressTapUntil = Date.now() + 400; } return; }
    if (mode === 'handle') { commit(); syncPanelSoft(); }
    else if (mode === 'brush') endStroke(false);
    else if (mode === 'pan' && !st.moved && e.type === 'pointerup') {
      const now = Date.now();
      if (now - lastTap.t < 320 && Math.hypot(p[0] - lastTap.x, p[1] - lastTap.y) < 30 && state.tab !== 'blur') { zoomAt(view.z > 1.05 ? 1 : 2.5, p[0], p[1]); lastTap.t = 0; suppressTapUntil = now + 300; }
      else { lastTap = { t: now, x: p[0], y: p[1] }; if (state.tab === 'blur' && e.target !== els.busy && now >= suppressTapUntil) { const gr = els.gl.getBoundingClientRect(); if (e.clientX >= gr.left && e.clientX <= gr.right && e.clientY >= gr.top && e.clientY <= gr.bottom) blurTap(e); } }
    }
    if (!pts.size) mode = null;
  };
  els.stage.addEventListener('pointerup', up); els.stage.addEventListener('pointercancel', up);
  els.stage.addEventListener('wheel', e => { if (!zoomable() || !source) return; e.preventDefault(); const p = sp(e); zoomAt(view.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), p[0], p[1]); }, { passive: false });
})();

/* AI 영역 마스크: 저해상도 확률 지도를 사진 결에 맞춰 다듬는다 (가이드 필터) */
const SEG_LABELS = { sky: '하늘', person: '인물', plant: '나무·풀', water: '물' };
function boxF(a, w, h, r) {
  const W = w + 1, S = new Float64Array(W * (h + 1)), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += a[y * w + x]; S[(y + 1) * W + x + 1] = S[y * W + x + 1] + row; } }
  for (let y = 0; y < h; y++) { const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1); for (let x = 0; x < w; x++) { const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1); o[y * w + x] = (S[y1 * W + x1] - S[y0 * W + x1] - S[y1 * W + x0] + S[y0 * W + x0]) / ((y1 - y0) * (x1 - x0)); } }
  return o;
}
function guidedF(I, p, w, h, r, eps) {
  const n = w * h, II = new Float32Array(n), Ip = new Float32Array(n);
  for (let i = 0; i < n; i++) { II[i] = I[i] * I[i]; Ip[i] = I[i] * p[i]; }
  const mI = boxF(I, w, h, r), mp = boxF(p, w, h, r), cII = boxF(II, w, h, r), cIp = boxF(Ip, w, h, r), a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) { a[i] = (cIp[i] - mI[i] * mp[i]) / (cII[i] - mI[i] * mI[i] + eps); b[i] = mp[i] - a[i] * mI[i]; }
  const ma = boxF(a, w, h, r), mb = boxF(b, w, h, r), q = new Float32Array(n);
  for (let i = 0; i < n; i++) q[i] = ma[i] * I[i] + mb[i];
  return q;
}
function segAlpha(m, x, w, h) {
  const sg = source.seg; if (!sg) { ensureSeg(); return; }
  const pr = sg.c[m.cls]; if (!pr) return;
  const t = mk(w, h).getContext('2d', { willReadFrequently: true }); t.drawImage(source.canvas, 0, 0, w, h);
  const d = t.getImageData(0, 0, w, h).data, n = w * h, I = new Float32Array(n), p = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const fy = clamp((y + 0.5) / h * sg.h - 0.5, 0, sg.h - 1), y0 = Math.floor(fy), y1 = Math.min(sg.h - 1, y0 + 1), ty = fy - y0;
    for (let xx = 0; xx < w; xx++) {
      const fx = clamp((xx + 0.5) / w * sg.w - 0.5, 0, sg.w - 1), x0 = Math.floor(fx), x1 = Math.min(sg.w - 1, x0 + 1), tx = fx - x0, i = y * w + xx;
      p[i] = ((pr[y0 * sg.w + x0] * (1 - tx) + pr[y0 * sg.w + x1] * tx) * (1 - ty) + (pr[y1 * sg.w + x0] * (1 - tx) + pr[y1 * sg.w + x1] * tx) * ty) / 255;
      I[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255;
    }
  }
  const q = guidedF(I, p, w, h, Math.max(4, Math.round(Math.max(w, h) / 80)), 1e-3), im = x.createImageData(w, h);
  for (let i = 0; i < n; i++) { let a = sm01((q[i] - 0.3) / 0.4); if (m.invert) a = 1 - a; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = 255; im.data[i * 4 + 3] = Math.round(a * 255); }
  x.putImageData(im, 0, 0);
}
let segBusy = false;
async function ensureSeg() {
  if (segBusy || !source || source.seg) return;
  if (!AI.manifest || !AI.manifest.seg || typeof aiSeg !== 'function') return;
  segBusy = true; const s = source;
  try { s.seg = await aiSeg(s.canvas); saveSeg(); } catch (e) { console.warn(e); toast('AI 영역 분석에 실패했습니다. 브러시로 직접 칠해 보정할 수 있습니다.', 4000); }
  busy(false); segBusy = false; if (s === source) requestRender();
}
async function addSegMask(cls) {
  if (state.masks.length >= MASK_MAX) return toast(`마스크는 ${MASK_MAX}개까지 만들 수 있습니다`);
  if (!AI.manifest || !AI.manifest.seg) return toast('이 화면에서는 AI 영역 선택을 쓸 수 없습니다', 3600);
  if (!source.seg) { await ensureSeg(); if (!source.seg) return; }
  const pr = source.seg.c[cls]; let hit = 0; for (let i = 0; i < pr.length; i++) if (pr[i] > 128) hit++;
  if (hit < pr.length * 0.003) return toast(`사진에서 ${SEG_LABELS[cls]} 영역을 찾지 못했습니다`, 3200);
  state.masks.push({ id: 'm' + Date.now().toString(36) + (maskSeq++), type: 'seg', cls, invert: false, adj: defMaskAdj() });
  state.maskSel = state.masks.length - 1; state.maskOverlay = true; state.segPick = false;
  commit(); renderPanel(); requestRender(); toast(`${SEG_LABELS[cls]} 영역을 골랐습니다. 아래 값을 조절하세요`, 3000, { undo: true, kind: 'ok' });
}
Object.assign(ACTIONS, {
  segPick() { state.segPick = !state.segPick; renderPanel(); },
  segAdd(t) { addSegMask(t.dataset.cls); },
});

/* 블러 탭에서는 초점 위치를 계속 표시한다(누르면 그 자리로 옮기며 한 번 튀는 효과) */
function focusMark(pulse) {
  const b = state.blur, dot = els.focusDot;
  if (!dot || state.tab !== 'blur' || !base || !b.on || (b.mode === 'ai' && !base.dep)) { if (dot) dot.hidden = true; return; }
  const s = els.stage.getBoundingClientRect(), g = els.gl.getBoundingClientRect();
  dot.style.left = g.left - s.left + b.px * g.width + 'px'; dot.style.top = g.top - s.top + b.py * g.height + 'px'; dot.hidden = false;
  if (pulse) { dot.classList.remove('pulse'); void dot.offsetWidth; dot.classList.add('pulse'); }
}

boot();
