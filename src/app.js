'use strict';
/* ---------- 앱 상태 · 화면 ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nextFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

const els = { app: $('#app'), stage: $('#stage'), gl: $('#gl'), ov: $('#ov'), panel: $('#panel'), tabs: $('#tabs'), sheet: $('#sheet'), sheetBox: $('#sheetBox'), toast: $('#toast'), busy: $('#busy'), busyText: $('#busyText'), busyBar: $('#busyBar'), busyBarWrap: $('#busyBarWrap'), expFrame: $('#expFrame'), focusDot: $('#focusDot'), badge: $('#badge'), srcName: $('#srcName'), undo: $('#btnUndo'), redo: $('#btnRedo') };
let renderer = createRenderer(els.gl);
/* 기기 구분: 휴대폰(짧은 변 600px 미만)은 미리보기 1600px, 태블릿·노트북은 2048px */
const IS_PHONE = Math.min(screen.width, screen.height) < 600;
const PREV = clamp(Math.round(Math.max(screen.width, screen.height) * (window.devicePixelRatio || 1)), 1024, IS_PHONE ? 1600 : 2048);
const MAXSRC = 16384; /* 실제 한도는 focal.js capScale(면적·텍스처) */
const HUE_CSS = ['#e5484d', '#f08c2e', '#e6cf3c', '#4caf50', '#35c2c1', '#3b7de0', '#8a5cd6', '#d14fb5'];
const HUE_KO = ['빨강', '주황', '노랑', '초록', '청록', '파랑', '보라', '자홍'];

const defGeo = () => ({ rot90: 0, flipH: false, angle: 0, crop: null });
const defBlur = () => ({ on: false, mode: 'radial', amount: 50, focus: 0.8, range: 10, boost: 20, px: 0.5, py: 0.5, angle: 0 });
const state = {
  adj: defAdj(), geo: defGeo(), blur: defBlur(), expand: { l: 0, r: 0, t: 0, b: 0 },
  tab: 'preset', sub: { light: 'basic', color: 'basic' }, hslBand: 1, gradeZone: 'sh', curveCh: 0,
  presetId: '', presetCtx: null, compare: false, showDepth: false, cropRatio: null, cropRatioKey: 'free',
  exportSize: 0, exportFmt: 'jpg',
  masks: [], maskSel: -1, maskOverlay: true, brush: { size: 14, feather: 60, flow: 70, erase: false },
};
const view = { z: 1, x: 0, y: 0, hires: false };
let source = null, base = null, depthProbe = null, binds = {}, rafId = 0, thumbsDirty = true, straightenRef = null, cropView = null;
const AI = { manifest: null };

/* ----- 알림 ----- */
/* busy()·toast()는 ux.js (Lucian #083·#435) */

/* ----- 샘플 사진 (코드로 그린 풍경 + 깊이) ----- */
function drawSample(D) {
  const W = 1500, H = 1000, c = mk(W, H), x = c.getContext('2d'), hor = 612;
  const gray = v => `rgb(${v},${v},${v})`;
  if (D) { x.fillStyle = gray(0); x.fillRect(0, 0, W, H); }
  else {
    let g = x.createLinearGradient(0, 0, 0, hor);
    g.addColorStop(0, '#27466b'); g.addColorStop(0.45, '#6583a3'); g.addColorStop(0.8, '#e3ab8c'); g.addColorStop(1, '#f7cc93');
    x.fillStyle = g; x.fillRect(0, 0, W, hor + 4);
    g = x.createRadialGradient(1040, 566, 8, 1040, 566, 430);
    g.addColorStop(0, 'rgba(255,240,200,.98)'); g.addColorStop(0.1, 'rgba(255,216,150,.6)'); g.addColorStop(1, 'rgba(255,200,140,0)');
    x.fillStyle = g; x.fillRect(0, 0, W, hor + 4);
    x.fillStyle = 'rgba(255,226,206,.32)';
    [[260, 170, 230, 24], [430, 204, 160, 16], [980, 128, 280, 22], [1230, 236, 190, 18], [650, 300, 210, 14], [120, 330, 170, 12]].forEach(([cx, cy, rx, ry]) => { x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, 0, 7); x.fill(); });
  }
  const ridge = (baseY, amp, seed, fill) => {
    x.beginPath(); x.moveTo(0, H);
    for (let i = 0; i <= W; i += 5) { const t = i / W; x.lineTo(i, baseY - amp * (0.55 * Math.sin(t * 5.1 + seed) + 0.3 * Math.sin(t * 12.7 + seed * 2.3) + 0.15 * Math.sin(t * 31 + seed * 4.1))); }
    x.lineTo(W, H); x.closePath(); x.fillStyle = fill; x.fill();
  };
  ridge(528, 74, 1.3, D ? gray(30) : '#9296b6'); ridge(566, 60, 4.1, D ? gray(58) : '#7483a6'); ridge(600, 46, 7.7, D ? gray(88) : '#506988');
  let g = x.createLinearGradient(0, hor, 0, H);
  if (D) { g.addColorStop(0, gray(110)); g.addColorStop(1, gray(228)); }
  else { g.addColorStop(0, '#d0a68a'); g.addColorStop(0.35, '#7d8ea0'); g.addColorStop(1, '#21384b'); }
  x.fillStyle = g; x.fillRect(0, hor, W, H - hor);
  if (!D) {
    for (let i = 0; i < 46; i++) {
      const y = hor + 6 + i * i * 0.18 + i * 3, w = 26 + i * 5 + 30 * Math.sin(i * 1.7);
      x.fillStyle = `rgba(255,228,176,${0.5 - i * 0.008})`; x.fillRect(1040 - w / 2 + 12 * Math.sin(i * 2.3), y, w, 2 + i * 0.12);
    }
  }
  /* 배와 사람 */
  const bd = D ? gray(188) : '#1a2730';
  x.fillStyle = bd; x.beginPath(); x.moveTo(560, 772); x.quadraticCurveTo(650, 806, 752, 772); x.lineTo(736, 792); x.quadraticCurveTo(650, 812, 578, 792); x.closePath(); x.fill();
  x.beginPath(); x.arc(668, 728, 11, 0, 7); x.fill(); x.fillRect(659, 738, 18, 38);
  x.strokeStyle = bd; x.lineWidth = 3; x.beginPath(); x.moveTo(676, 746); x.lineTo(726, 716); x.stroke();
  /* 앞쪽 둔덕과 갈대 */
  const fg = D ? gray(246) : '#0f1b20';
  x.fillStyle = fg; x.beginPath(); x.moveTo(0, 800); x.bezierCurveTo(160, 790, 330, 880, 560, H); x.lineTo(0, H); x.closePath(); x.fill();
  x.strokeStyle = fg; x.lineCap = 'round';
  for (let i = 0; i < 64; i++) {
    const bx = 1130 + (i * 37 % 360), by = H + 4, len = 150 + (i * 53 % 190), lean = ((i * 29 % 60) - 30);
    x.lineWidth = 2 + (i % 3); x.beginPath(); x.moveTo(bx, by); x.quadraticCurveTo(bx + lean * 0.3, by - len * 0.6, bx + lean, by - len); x.stroke();
    if (i % 4 === 0) { x.beginPath(); x.ellipse(bx + lean, by - len - 12, 4, 15, lean / 90, 0, 7); x.fillStyle = fg; x.fill(); }
  }
  for (let i = 0; i < 26; i++) {
    const bx = 14 + (i * 41 % 300), by = 830 + (i * 17 % 60), len = 60 + (i * 31 % 90), lean = ((i * 23 % 40) - 14);
    x.lineWidth = 2; x.beginPath(); x.moveTo(bx, by); x.quadraticCurveTo(bx + lean * 0.3, by - len * 0.6, bx + lean, by - len); x.stroke();
  }
  return c;
}

/* ----- 기하(회전·반전·자르기) ----- */
function oriented() { const c = source.canvas; return state.geo.rot90 % 2 ? [c.height, c.width] : [c.width, c.height]; }
function getCrop() { const [W, H] = oriented(); return state.geo.crop || { cx: 0, cy: 0, w: W, h: H }; }
function cropValid(c, ang = state.geo.angle) {
  const [W, H] = oriented(), t = ang * Math.PI / 180, co = Math.cos(t), si = Math.sin(t), e = 0.75;
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const x = c.cx + sx * c.w / 2, y = c.cy + sy * c.h / 2;
    if (Math.abs(x * co + y * si) > W / 2 + e || Math.abs(-x * si + y * co) > H / 2 + e) return false;
  }
  return true;
}
function maxRectAt(cx, cy, ratio, limitW) {
  const [W, H] = oriented(); let lo = 0, hi = limitW || (W + H);
  if (cropValid({ cx, cy, w: hi, h: hi / ratio })) return { cx, cy, w: hi, h: hi / ratio };
  for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; if (cropValid({ cx, cy, w: m, h: m / ratio })) lo = m; else hi = m; }
  return lo > 16 ? { cx, cy, w: lo, h: lo / ratio } : null;
}
function normalizeCrop() {
  const g = state.geo, [W, H] = oriented(), c = g.crop;
  if (c && g.angle === 0 && Math.abs(c.cx) < 1 && Math.abs(c.cy) < 1 && Math.abs(c.w - W) < 2 && Math.abs(c.h - H) < 2) g.crop = null;
}
function bake(src, maxLong, full, dims) {
  const g = state.geo, [OW, OH] = oriented(), d = dims || src;
  const cr = full ? { cx: 0, cy: 0, w: OW, h: OH } : getCrop();
  const ang = full ? 0 : g.angle * Math.PI / 180;
  const s = Math.min(1, maxLong / Math.max(cr.w, cr.h));
  const c = mk(cr.w * s, cr.h * s), x = c.getContext('2d');
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  x.translate(c.width / 2, c.height / 2); x.scale(s, s); x.translate(-cr.cx, -cr.cy); x.rotate(ang); x.rotate(g.rot90 * Math.PI / 2);
  if (g.flipH) x.scale(-1, 1);
  x.drawImage(src, -d.width / 2, -d.height / 2, d.width, d.height);
  return c;
}

/* ----- 렌더 ----- */
function rebake() {
  if (!source) return;
  const cropTab = state.tab === 'crop';
  const img = bake(source.canvas, view.hires && !cropTab ? Math.min(3200, renderer.maxTex) : PREV, cropTab);
  const dep = source.depth && !cropTab ? bake(source.depth, 800, false, source.canvas) : null;
  base = { img, dep };
  depthProbe = dep ? dep.getContext('2d', { willReadFrequently: true }) : null;
  els.gl.width = img.width; els.gl.height = img.height;
  renderer.setBase(img, dep);
  layoutStage(); thumbsDirty = true; requestRender();
}
function mainOpts() {
  const cropTab = state.tab === 'crop';
  return {
    adj: state.adj, blur: cropTab || state.compare ? null : state.blur, noFrame: cropTab,
    masks: cropTab ? [] : maskLayers(), warp: cropTab ? [] : warpList(), lut: lutOpt(), split: CMP.on ? CMP.x : -1, overlay: state.tab === 'mask' && state.maskOverlay && state.maskSel >= 0 ? state.maskSel : null, srcLong: Math.max(getCrop().w, getCrop().h),
    mode: state.compare ? 1 : (state.showDepth && state.tab === 'blur' && base && base.dep && state.blur.mode === 'ai' ? 2 : 0),
  };
}
function requestRender() { if (!rafId) rafId = requestAnimationFrame(render); }
function render() {
  rafId = 0;
  if (!renderer.ok || !source || !base) return;
  if (thumbsDirty && state.tab === 'preset' && !state.compare) drawThumbs();
  renderer.draw(mainOpts());
  if (state.tab === 'crop') drawCrop(); else if (state.tab === 'mask') drawMaskOverlay();
  if (LIB.thumbWanted) captureThumb();
}
function drawThumbs() {
  thumbsDirty = false;
  const [bw, bh] = [els.gl.width, els.gl.height], T = 152, a = bw / bh;
  let vw = Math.round(a >= 1 ? T * a : T), vh = Math.round(a >= 1 ? T : T / a);
  const k = Math.min(1, bw / vw, bh / vh); vw = Math.floor(vw * k); vh = Math.floor(vh * k);
  for (const cv of $$('#strip canvas[data-tpid], #strip canvas[data-tlid]')) {
    const lid = cv.dataset.tlid, p = lid ? null : findPreset(cv.dataset.tpid);
    renderer.draw({ adj: lid ? state.adj : p ? applyValues(defAdj(), p.values, 1) : defAdj(), blur: state.blur, viewport: [vw, vh], lut: lid ? lutOpt({ id: lid, amount: 100 }) : p ? lutOpt() : null });
    const x = cv.getContext('2d'), s = Math.max(T / vw, T / vh);
    x.drawImage(els.gl, 0, els.gl.height - vh, vw, vh, (T - vw * s) / 2, (T - vh * s) / 2, vw * s, vh * s);
  }
}
/* 격자(삼분할 + 옅은 9분할) 켜기/끄기: 상단 격자 아이콘·전체 화면 '격자' 버튼, 상태는 localStorage hss.grid. 사진 위치·확대를 그대로 따라감 */
let gridOn = false; try { gridOn = localStorage.getItem('hss.grid') === '1'; } catch (e) { }
const gridBtns = on => document.querySelectorAll('[data-grid-btn]').forEach(b => b.setAttribute('aria-pressed', on ? 'true' : 'false'));
function setGrid(on) { gridOn = on; try { localStorage.setItem('hss.grid', on ? '1' : '0'); } catch (e) { } gridBtns(on); layoutStage(); }
document.querySelectorAll('[data-grid-btn]').forEach(b => b.onclick = () => setGrid(!gridOn)); gridBtns(gridOn);
/* 진짜 전체 화면(Fullscreen API) — claude.ai 위쪽 줄까지 가림. 아티팩트 틀이 허용할 때만 버튼이 보임
   (iframe에 allow=fullscreen이 없거나 아이폰처럼 미지원이면 fullscreenEnabled=false → 숨김) */
{
  const d = document, e = d.documentElement, b = $('#btnFs'), cur = () => d.fullscreenElement || d.webkitFullscreenElement;
  const no = () => toast('이 화면에서는 전체 화면이 막혀 있어요');
  b.hidden = !(d.fullscreenEnabled || d.webkitFullscreenEnabled);
  b.onclick = () => { try { const r = cur() ? (d.exitFullscreen || d.webkitExitFullscreen).call(d) : (e.requestFullscreen || e.webkitRequestFullscreen).call(e); if (r && r.catch) r.catch(no); } catch (er) { no(); } };
  const sync = () => b.setAttribute('aria-pressed', cur() ? 'true' : 'false');
  d.addEventListener('fullscreenchange', sync); d.addEventListener('webkitfullscreenchange', sync);
}
function layoutStage() {
  if (!base) return;
  const r = els.stage.getBoundingClientRect(), pad = els.app.dataset.view ? 0 : 12, bw = base.img.width, bh = base.img.height;
  let fw = bw, fh = bh, ox = 0, oy = 0;
  const exp = state.tab === 'expand';
  if (exp) { const e = state.expand; fw = bw * (1 + e.l + e.r); fh = bh * (1 + e.t + e.b); ox = bw * e.l; oy = bh * e.t; }
  let s = Math.max(0.01, Math.min((r.width - 2 * pad) / fw, (r.height - 2 * pad) / fh));
  const zoomable = !exp && state.tab !== 'crop';
  if (!zoomable) { view.z = 1; view.x = view.y = 0; }
  const z = view.z, mxo = Math.max(0, (fw * s * z - r.width) / 2 + pad), myo = Math.max(0, (fh * s * z - r.height) / 2 + pad);
  view.x = clamp(view.x, -mxo, mxo); view.y = clamp(view.y, -myo, myo);
  const s0 = s; s = s * z;
  const X = (r.width - fw * s) / 2 + view.x, Y = (r.height - fh * s) / 2 + view.y;
  Object.assign(els.gl.style, { left: X + ox * s + 'px', top: Y + oy * s + 'px', width: bw * s + 'px', height: bh * s + 'px' });
  els.expFrame.hidden = !exp;
  const gd = $('#grid'); gd.hidden = !gridOn || exp || state.tab === 'crop';
  if (!gd.hidden) Object.assign(gd.style, { left: els.gl.style.left, top: els.gl.style.top, width: els.gl.style.width, height: els.gl.style.height });
  if (exp) Object.assign(els.expFrame.style, { left: X - 1 + 'px', top: Y - 1 + 'px', width: fw * s + 2 + 'px', height: fh * s + 2 + 'px' });
  els.gl.classList.toggle('off', state.tab === 'crop');
  els.ov.hidden = state.tab !== 'crop' && state.tab !== 'mask';
  els.ov.classList.toggle('pass', state.tab === 'mask');
  const sr = els.stage.getBoundingClientRect(), ds = document.documentElement.style;
  ds.setProperty('--toast-b', Math.max(14, innerHeight - sr.bottom + 14) + 'px'); ds.setProperty('--toast-x', sr.left + sr.width / 2 + 'px'); ds.setProperty('--toast-w', Math.max(200, Math.min(400, sr.width - 32)) + 'px');
  cmpSync(); focusMark();
}

/* ----- 기록(실행 취소) ----- */
const hist = { stack: [], i: -1 };
function snap() { return { j: JSON.stringify({ adj: state.adj, geo: state.geo, blur: state.blur, presetId: state.presetId, masks: state.masks, lut: state.lut }), src: source }; }
function commit() {
  const s = snap(), cur = hist.stack[hist.i];
  if (cur && cur.j === s.j && cur.src === s.src) return;
  hist.stack.length = hist.i + 1; hist.stack.push(s);
  const srcs = new Set(hist.stack.map(h => h.src));
  while (hist.stack.length > 80 || srcs.size > 3) { const f = hist.stack.shift(); if (!hist.stack.some(h => h.src === f.src)) srcs.delete(f.src); }
  hist.i = hist.stack.length - 1; updUndo(); scheduleSave();
}
function restore(s) {
  const o = JSON.parse(s.j);
  state.adj = o.adj; state.geo = o.geo; state.blur = o.blur; state.presetId = o.presetId; state.presetCtx = null; state.masks = o.masks || []; state.lut = o.lut || null; if (state.maskSel >= state.masks.length) state.maskSel = state.masks.length - 1;
  const changed = source !== s.src; source = s.src; rebake(); renderPanel(); updUndo(); if (changed) saveSource(); else scheduleSave();
}
function updUndo() { els.undo.disabled = hist.i <= 0; els.redo.disabled = hist.i >= hist.stack.length - 1; }
els.undo.onclick = () => { if (hist.i > 0) restore(hist.stack[--hist.i]); };
els.redo.onclick = () => { if (hist.i < hist.stack.length - 1) restore(hist.stack[++hist.i]); };

/* ----- 사진 열기 ----- */
function setSource(src) {
  source = src;
  state.geo = defGeo(); state.blur = defBlur(); state.expand = { l: 0, r: 0, t: 0, b: 0 }; state.adj = defAdj(); state.presetId = ''; state.presetCtx = null;
  state.showDepth = false; state.cropRatio = null; state.cropRatioKey = 'free'; state.masks = []; state.maskSel = -1; state.lut = null; state.focalEdit = false; view.z = 1; view.x = view.y = 0; view.hires = false;
  if (src.depth) state.blur.mode = 'ai';
  els.srcName.textContent = src.name; els.badge.hidden = !src.sample; els.badge.textContent = '샘플 사진 · 내 사진을 열어 보세요';
  hist.stack = []; hist.i = -1;
  rebake(); renderPanel(); commit();
}
async function openFile(file) {
  busy('사진을 여는 중…');
  await nextFrame();
  try {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) {
      bmp = await new Promise((res, rej) => { const im = new Image(), u = URL.createObjectURL(file); im.onload = () => { URL.revokeObjectURL(u); res(im); }; im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('decode')); }; im.src = u; });
    }
    const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
    const s = capScale(w, h);
    const c = mk(w * s, h * s), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, c.width, c.height);
    if (bmp.close) bmp.close();
    const ex = await readExif(file);
    setSource({ canvas: c, depth: null, name: file.name || '사진', sample: false, id: newId(), blob: file, exif: await extractExif(file), orig: { w, h }, focal: (ex && ex.f35) || 0, camera: ex ? (ex.model || ex.make || '') : '' }); saveSource();
    if (s < 1) toast(`원본 ${w}×${h}을 ${c.width}×${c.height}로 줄여서 편집합니다`, 3600);
  } catch (e) { toast('이 파일은 열 수 없습니다. JPG, PNG, HEIC 사진을 선택하세요.', 4000); }
  busy(false);
}
$('#inImg').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) openFile(f); });

/* ----- 프리셋 저장소 ----- */
const store = { own: [], col: null, db: null, uid: '', sync: 'pending' }; /* 동기화 상태·LUT 동기화는 sync.js */
const LS_KEY = 'hss.presets.v1';
function loadLocal() { try { const a = JSON.parse(localStorage.getItem(LS_KEY) || '[]'); if (Array.isArray(a)) store.own = a.filter(p => p && p.id && p.values); } catch (e) { } }
function saveLocal() { try { localStorage.setItem(LS_KEY, JSON.stringify(store.own)); } catch (e) { } }
function docOf(p) { return { kind: 'preset', name: p.name, group: p.group || '', json: JSON.stringify(p.values), created: p.created || Date.now(), order: p.order ?? null }; }
async function initStore() {
  loadLocal();
  /* 아티팩트면 claude 계정 db, 독립 주소(PWA)면 로그인한 Supabase(supa.js) — 둘 다 같은 모양 */
  const RT = window.claude && window.claude.use ? window.claude : SUPA.signedIn() ? SUPA : null;
  if (!RT) { setSync('off'); return; }
  try {
    const [db, user] = await Promise.all([RT.use('db'), RT.use('user')]);
    if (!db || !user) { setSync('off'); return; }
    const uid = await user.id(); if (!uid) { setSync('off'); return; }
    store.col = db.collection('data/users/' + uid); store.db = db; store.uid = uid; setSync('on');
    let first = true;
    store.col.onSnapshot(snapS => {
      LUTSYNC.docs = snapS.docs; LUTSYNC.cache = !!(snapS.metadata && snapS.metadata.fromCache); syncLuts();
      const remote = [];
      for (const d of snapS.docs) { const x = d.data(); if (!x || x.kind !== 'preset') continue; try { remote.push({ id: d.id, name: String(x.name || ''), group: String(x.group || ''), values: JSON.parse(x.json), created: x.created || 0, order: typeof x.order === 'number' ? x.order : undefined }); } catch (e) { } }
      if (first) {
        first = false;
        const ids = new Set(remote.map(p => p.id));
        const pending = store.own.filter(p => p.unsynced && !ids.has(p.id));
        pending.forEach(p => { remote.push(p); store.col.doc(p.id).set(docOf(p)).then(() => { delete p.unsynced; saveLocal(); }).catch(() => { }); });
      }
      remote.sort((a, b) => (a.created || 0) - (b.created || 0));
      store.own = remote; saveLocal();
      if (state.tab === 'preset') renderPanel();
      if (!els.sheet.hidden && els.sheetBox.dataset.kind === 'manage' && document.activeElement.tagName !== 'INPUT') openManage();
    }, () => setSync('off'));
  } catch (e) { setSync('off'); }
}
async function putPreset(p) {
  const i = store.own.findIndex(x => x.id === p.id);
  if (i >= 0) store.own[i] = p; else store.own.push(p);
  if (store.col) { try { await store.col.doc(p.id).set(docOf(p)); } catch (e) { p.unsynced = true; } } else p.unsynced = true;
  saveLocal();
}
async function delPreset(id) {
  store.own = store.own.filter(p => p.id !== id); saveLocal();
  if (store.col) { try { await store.col.doc(id).delete(); } catch (e) { } }
}
const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function findPreset(id) { return id ? (store.own.find(p => p.id === id) || BUILTIN.find(p => p.id === id)) : null; }

const DIRECT = /Hue$|Split$|Midpoint$|Feather$|Roundness$|^GrainSize$|^GrainFrequency$|Blending$/;
const RANGE = {};
function applyValues(adj, values, amount) {
  const out = { ...adj };
  for (const [k, v] of Object.entries(values)) {
    if (!(k in DEF)) continue;
    if (CURVE_KEYS.includes(k)) out[k] = v.map(p => [p[0], clamp(Math.round(p[0] + (p[1] - p[0]) * amount), 0, 255)]);
    else if (typeof DEF[k] === 'boolean') out[k] = amount > 0 ? !!v : adj[k];
    else if (DIRECT.test(k) && !/^(Red|Green|Blue)Hue$|^HueAdjustment/.test(k)) out[k] = v;
    else { const b = adj[k] ?? DEF[k]; let nv = b + (v - b) * amount; const r = RANGE[k]; if (r) nv = clamp(nv, r[0], r[1]); out[k] = k === 'Exposure2012' ? Math.round(nv * 100) / 100 : Math.round(nv); }
  }
  return out;
}
function selectPreset(pid) {
  if (!pid) { state.adj = defAdj(); state.presetId = ''; state.presetCtx = null; state.lut = null; }
  else {
    const p = findPreset(pid); if (!p) return;
    const b = state.presetCtx ? state.presetCtx.base : state.adj;
    state.presetCtx = { base: b, pid, amount: 100 };
    state.adj = applyValues(b, p.values, 1); state.presetId = pid;
  }
  commit(); renderPanel(); requestRender();
}
async function importPresetFiles(files) {
  const found = []; let bad = 0, luts = 0;
  for (const f of files) {
    try {
      if (/\.(cube|txt)$/i.test(f.name)) { if (await addLutText(await f.text(), f.name)) luts++; else bad++; continue; }
      if (/\.zip$/i.test(f.name)) {
        const items = await unzipTexts(await f.arrayBuffer(), n => /\.(xmp|cube)$/i.test(n) && !/__MACOSX/.test(n));
        for (const it of items) { if (/\.cube$/i.test(it.name)) { if (await addLutText(it.text, it.name)) luts++; else bad++; continue; } const p = parseXMP(it.text, it.name.replace(/^.*\//, '').replace(/\.xmp$/i, '')); if (p) found.push(p); else bad++; }
      } else {
        const p = parseXMP(await f.text(), f.name.replace(/\.[^.]+$/, '')); if (p) found.push(p); else bad++;
      }
    } catch (e) { bad++; }
  }
  if (!found.length) { if (luts) { renderPanel(); return toast(`LUT ${luts}개를 가져왔습니다`, 3200); } toast(bad ? '프리셋 XMP 파일이 아닙니다. 라이트룸에서 내보낸 .xmp 또는 .zip을 선택하세요.' : '선택한 파일이 없습니다.', 4200); return; }
  let added = 0, t = Date.now(); const notes = new Set();
  for (const p of found) {
    const j = JSON.stringify(p.values);
    if (store.own.some(o => o.name === p.name && JSON.stringify(o.values) === j)) continue;
    p.notes.forEach(n => notes.add(n.replace(/ “.*/, '')));
    await putPreset({ id: newId(), name: p.name, group: p.group, values: p.values, created: t++ }); added++;
  }
  renderPanel();
  toast(added ? `프리셋 ${added}개를 가져왔습니다` + (notes.size ? ` · ${[...notes].join(', ')}은(는) 반영되지 않습니다` : '') : '이미 가져온 프리셋입니다', 4200);
}
$('#inXmp').addEventListener('change', e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) importPresetFiles(fs); });

/* ----- 슬라이더 ----- */
function fmtVal(v, step) { if (step < 1) return (v > 0 ? '+' : '') + v.toFixed(step < 0.1 ? 2 : 1); return (v > 0 ? '+' : '') + Math.round(v); }
function slider(o) {
  const id = 's' + Object.keys(binds).length;
  const get = o.get || (() => state.adj[o.k]);
  const set = o.set || (v => { state.adj[o.k] = v; state.presetCtx = null; });
  const def = o.def != null ? o.def : (o.k ? DEF[o.k] : 0);
  binds[id] = { get, set, def, step: o.step || 1, after: o.after, unsigned: o.min >= 0, live: o.live };
  const v = get();
  /* 가운데는 눈금자(ruler.js, Lucian #464), 오른쪽은 값 말풍선(누르면 초기화) */
  return `<div class="sl${o.sub ? ' sub' : ''}"><span class="sl-name">${o.dot ? `<i class="dot" style="background:${o.dot}"></i>` : ''}${esc(o.label)}</span>` +
    rulerHTML(id, o, v, o.label) +
    `<output class="ux u464-bb${v !== def ? ' set' : ''}" data-r="${id}" for="${id}" title="눌러서 초기화">${slText(binds[id], v)}</output></div>`;
}
function slText(b, v) { return b.unsigned ? (b.step < 1 ? v.toFixed(1) : String(Math.round(v))) : fmtVal(v, b.step); }
const S = (k, label, min, max, step, extra) => ({ k, label, min, max, step: step || 1, ...extra });
const SL = {
  light: [S('Exposure2012', '노출', -5, 5, 0.05), S('Contrast2012', '대비', -100, 100), S('Highlights2012', '밝은 영역', -100, 100), S('Shadows2012', '어두운 영역', -100, 100), S('Whites2012', '흰색 계열', -100, 100), S('Blacks2012', '검정 계열', -100, 100)],
  color: [S('IncrementalTemperature', '색온도', -100, 100, 1, { trk: 'linear-gradient(90deg,#3f78d8,#bdbdbd,#e8b23a)' }), S('IncrementalTint', '색조', -100, 100, 1, { trk: 'linear-gradient(90deg,#4fae58,#bdbdbd,#c855b8)' }), S('Vibrance', '생동감', -100, 100), S('Saturation', '채도', -100, 100)],
  calib: [S('ShadowTint', '어두운 영역 색조', -100, 100, 1, { trk: 'linear-gradient(90deg,#4fae58,#bdbdbd,#c855b8)' }), S('RedHue', '빨강 색조', -100, 100), S('RedSaturation', '빨강 채도', -100, 100), S('GreenHue', '초록 색조', -100, 100), S('GreenSaturation', '초록 채도', -100, 100), S('BlueHue', '파랑 색조', -100, 100), S('BlueSaturation', '파랑 채도', -100, 100)],
  effects: [S('Texture', '텍스처', -100, 100), S('Clarity2012', '부분 대비', -100, 100), S('Dehaze', '디헤이즈', -100, 100), S('PostCropVignetteAmount', '비네팅', -100, 100), S('PostCropVignetteMidpoint', '중간점', 0, 100, 1, { sub: 1 }), S('PostCropVignetteFeather', '페더', 0, 100, 1, { sub: 1 }), S('PostCropVignetteRoundness', '원형률', -100, 100, 1, { sub: 1 }), S('GrainAmount', '그레인', 0, 100), S('GrainSize', '크기', 0, 100, 1, { sub: 1 }), S('GrainFrequency', '거칠기', 0, 100, 1, { sub: 1 })],
  detail: [S('Sharpness', '선명하게', 0, 150), S('SharpenRadius', '반경', 0.5, 3, 0.1, { sub: 1 }), S('SharpenDetail', '세부', 0, 100, 1, { sub: 1 }), S('SharpenEdgeMasking', '마스크', 0, 100, 1, { sub: 1 }), S('LuminanceSmoothing', '노이즈 감소', 0, 100), S('ColorNoiseReduction', '색상 노이즈 감소', 0, 100)],
  param: [S('ParametricHighlights', '밝은 영역', -100, 100), S('ParametricLights', '밝은 톤', -100, 100), S('ParametricDarks', '어두운 톤', -100, 100), S('ParametricShadows', '어두운 영역', -100, 100)],
};
for (const list of Object.values(SL)) for (const s of list) RANGE[s.k] = [s.min, s.max];
for (const h of HUES) { RANGE['HueAdjustment' + h] = RANGE['SaturationAdjustment' + h] = RANGE['LuminanceAdjustment' + h] = RANGE['GrayMixer' + h] = [-100, 100]; }
Object.assign(RANGE, { SplitToningShadowSaturation: [0, 100], SplitToningHighlightSaturation: [0, 100], ColorGradeMidtoneSat: [0, 100], ColorGradeGlobalSat: [0, 100], SplitToningBalance: [-100, 100], ColorGradeShadowLum: [-100, 100], ColorGradeMidtoneLum: [-100, 100], ColorGradeHighlightLum: [-100, 100], ColorGradeGlobalLum: [-100, 100] });

const chip = (label, attrs, on) => `<button class="chip" ${attrs} aria-pressed="${on ? 'true' : 'false'}">${label}</button>`;
const RAINBOW = 'linear-gradient(90deg,#e5484d,#e6cf3c,#4caf50,#35c2c1,#3b7de0,#d14fb5,#e5484d)';

/* ----- 패널 ----- */
let lastPanelTab = '';
/* 리퀴드 글래스 탭 막대(세로형): 선택 렌즈가 탭 사이를 스프링으로 미끄러지며 잠깐 늘어남. 가로형은 CSS로 숨김 */
const LENS = (() => { const l = document.createElement('span'); l.className = 'tab-lens'; l.setAttribute('aria-hidden', 'true'); els.tabs.prepend(l); return l; })();
function lensTo(at) {
  if (!at || !at.offsetWidth) return;
  const x = at.offsetLeft, first = !LENS.dataset.on, moved = LENS._x !== x;
  LENS.style.transition = first ? 'none' : ''; LENS.style.transform = `translateX(${x}px)`; LENS.style.width = at.offsetWidth + 'px'; LENS._x = x;
  if (first) { requestAnimationFrame(() => { LENS.style.transition = ''; LENS.dataset.on = '1'; }); return; }
  if (moved && LENS.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) LENS.animate([{ scale: '1' }, { scale: '1.2 0.88', offset: .35 }, { scale: '1' }], { duration: 480, easing: 'ease-out' });
}
function renderPanel() {
  binds = {};
  const t = state.tab;
  for (const b of $$('.tab', els.tabs)) b.setAttribute('aria-selected', b.dataset.tab === t ? 'true' : 'false');
  const at = $('.tab[aria-selected="true"]', els.tabs); lensTo(at);
  /* 선택 탭이 가장자리에 가려졌을 때만 최소한으로 스크롤(눌러서 고른 탭은 이미 보이므로 움직이지 않음, 끝을 넘겨 튀지 않게 범위 제한) */
  if (at && els.tabs.scrollWidth > els.tabs.clientWidth + 2) {
    const T = els.tabs, pad = 18, l = at.offsetLeft - T.scrollLeft, d = l < pad ? l - pad : l + at.offsetWidth > T.clientWidth - pad ? l + at.offsetWidth - T.clientWidth + pad : 0;
    if (d) T.scrollTo({ left: clamp(T.scrollLeft + d, 0, T.scrollWidth - T.clientWidth), behavior: 'smooth' });
  }
  /* 같은 탭을 다시 그릴 때(프리셋을 눌렀을 때 등)는 타일 줄 스크롤을 그대로 둔다 */
  const keep = t === lastPanelTab && t === 'preset' ? { sx: ($('#strip') || {}).scrollLeft || 0, py: ($('.p-preset', els.panel) || {}).scrollTop || 0 } : null; lastPanelTab = t;
  els.app.dataset.tab = t;
  els.panel.innerHTML = ({ preset: panelPreset, crop: panelCrop, light: panelLight, color: panelColor, effects: panelEffects, detail: panelDetail, view: () => '', mask: panelMask, blur: panelBlur, expand: panelExpand })[t]();
  uxAfter(els.panel); focusMark();
  if (t === 'preset') {
    thumbsDirty = true; requestRender();
    const strip = $('#strip'), box = $('.p-preset', els.panel);
    if (keep) { if (strip) strip.scrollLeft = keep.sx; if (box) box.scrollTop = keep.py; }
    else { /* 탭을 처음 열 때만 선택된 프리셋이 보이게 줄 안에서만 옮긴다(페이지는 움직이지 않음) */
      const cur = state.presetId && $('#strip .tile[aria-pressed="true"]');
      if (cur && strip) { const r = cur.getBoundingClientRect(), sr = strip.getBoundingClientRect(); strip.scrollLeft += r.left - sr.left - (sr.width - r.width) / 2; if (box) { const br = box.getBoundingClientRect(); if (r.bottom > br.bottom || r.top < br.top) box.scrollTop += r.top - br.top - (br.height - r.height) / 2; } }
    }
  }
  if (t === 'light' && state.sub.light === 'curve') drawCurve();
}
function tile(p, label) {
  const id = p ? p.id : '';
  return `<button class="tile" data-pid="${esc(id)}" aria-pressed="${state.presetId === id && (id || !state.lut) ? 'true' : 'false'}"><canvas width="152" height="152" data-tpid="${esc(id)}"></canvas><span>${esc(label || p.name)}</span></button>`;
}
function panelPreset() {
  let h = `<div class="p-head"><label class="chip act" for="inXmp">XMP·LUT 가져오기</label><button class="chip act" data-act="newPreset">현재 보정 저장</button><span class="grow"></span>${store.sync === 'off' ? '<button class="chip link sync-off" data-act="manage">동기화 꺼짐</button>' : ''}<button class="chip link" data-act="manage">관리</button></div>`;
  h += `<div class="p-preset"><div class="strip" id="strip">${tile(null, '원본')}<span class="strip-sep">내 프리셋</span>`;
  h += store.own.length ? sortedOwn().map(p => tile(p)).join('') : `<div class="tile empty"><label class="ph" for="inXmp">라이트룸 XMP·ZIP이나 LUT(.cube) 파일을 가져오면 여기에 표시됩니다</label></div>`;
  if (LUTS.list.length) h += `<span class="strip-sep">LUT</span>${LUTS.list.map(ltile).join('')}`;
  h += `<span class="strip-sep">기본 제공</span>${BUILTIN.map(p => tile(p)).join('')}</div></div>`;
  const lutOn = !!lutOpt();
  if (!state.presetCtx && !lutOn) return h;
  h += `<div class="p-body">`;
  if (state.presetCtx) h += slider({ label: '적용량', min: 0, max: 200, def: 100, get: () => state.presetCtx.amount, set: v => { const c = state.presetCtx, p = findPreset(c.pid); c.amount = v; state.adj = applyValues(c.base, p.values, v / 100); } });
  if (lutOn) h += slider({ label: 'LUT 적용량', min: 0, max: 200, def: 100, get: () => state.lut.amount, set: v => { state.lut.amount = v; } });
  return h + `</div>`;
}
const RATIOS = [['free', '자유', null], ['orig', '원본', 0], ['1:1', '1:1', 1], ['4:5', '4:5', 4 / 5], ['5:4', '5:4', 5 / 4], ['3:4', '3:4', 3 / 4], ['4:3', '4:3', 4 / 3], ['2:3', '2:3', 2 / 3], ['3:2', '3:2', 3 / 2], ['9:16', '9:16', 9 / 16], ['16:9', '16:9', 16 / 9]];
function panelCrop() {
  let h = `<div class="p-head">${RATIOS.map(r => chip(r[1], `data-ratio="${r[0]}"`, state.cropRatioKey === r[0])).join('')}</div><div class="p-body">${focalRow()}`;
  h += slider({ label: '수평 맞추기', min: -45, max: 45, step: 0.1, def: 0, get: () => state.geo.angle, set: v => setAngle(v), live: true });
  h += `<div class="row" style="padding-top:6px"><button class="btn" data-act="rotL">왼쪽 90°</button><button class="btn" data-act="rotR">오른쪽 90°</button><button class="btn" data-act="flip">좌우 반전</button><span style="flex:1"></span><button class="chip link" data-act="resetGeo">초기화</button></div>`;
  return h + `<p class="note">모서리를 끌어 영역을 정하고, 안쪽을 끌어 옮깁니다.</p></div>`;
}
function resetBtn(group) { return `<span class="grow"></span><button class="chip link" data-act="reset" data-group="${group}">초기화</button>`; }
function panelLight() {
  const sub = state.sub.light;
  let h = `<div class="p-head">${seg('light', [['data-sub="light:basic"', '기본', sub === 'basic'], ['data-sub="light:curve"', '곡선', sub === 'curve'], ['data-sub="light:param"', '톤 영역', sub === 'param']])}${resetBtn(sub === 'basic' ? 'light' : 'curve')}</div><div class="p-body">`;
  if (sub === 'basic') h += SL.light.map(slider).join('');
  else if (sub === 'param') h += SL.param.map(slider).join('');
  else {
    const names = ['전체', '빨강', '초록', '파랑'];
    h += `<div style="padding:2px 0 8px">${seg('curvech', names.map((n, i) => [`data-curvech="${i}"`, n, state.curveCh === i]))}</div><div class="curve-wrap"><canvas id="curve" aria-label="톤 곡선"></canvas><div class="curve-side"><p class="note">빈 곳을 눌러 점을 추가하고, 점을 끌어 조정합니다. 점을 두 번 누르면 지워집니다.</p></div></div>`;
  }
  return h + `</div>`;
}
const ZONES = { sh: ['어두운 영역', 'SplitToningShadowHue', 'SplitToningShadowSaturation', 'ColorGradeShadowLum'], mid: ['중간 톤', 'ColorGradeMidtoneHue', 'ColorGradeMidtoneSat', 'ColorGradeMidtoneLum'], hi: ['밝은 영역', 'SplitToningHighlightHue', 'SplitToningHighlightSaturation', 'ColorGradeHighlightLum'], all: ['전체', 'ColorGradeGlobalHue', 'ColorGradeGlobalSat', 'ColorGradeGlobalLum'] };
function panelColor() {
  const sub = state.sub.color;
  const subs = [['basic', '기본'], ['mix', '색상 혼합'], ['grade', '색 보정'], ['bw', '흑백'], ['calib', '캘리브레이션']];
  let h = `<div class="p-head">${seg('color', subs.map(s => [`data-sub="color:${s[0]}"`, s[1], sub === s[0]]))}${resetBtn('color:' + sub)}</div><div class="p-body">`;
  if (sub === 'basic') h += SL.color.map(slider).join('');
  else if (sub === 'calib') h += SL.calib.map(slider).join('');
  else if (sub === 'mix') {
    const b = state.hslBand, n = HUES[b], prev = HUE_CSS[(b + 7) % 8], next = HUE_CSS[(b + 1) % 8], c = HUE_CSS[b];
    h += `<div class="hues">${HUES.map((x, i) => `<button class="hue" data-band="${i}" aria-pressed="${i === b}" aria-label="${HUE_KO[i]}"><i style="background:${HUE_CSS[i]}"></i></button>`).join('')}</div>`;
    h += slider({ k: 'HueAdjustment' + n, label: '색조', min: -100, max: 100, trk: `linear-gradient(90deg,${prev},${c},${next})` });
    h += slider({ k: 'SaturationAdjustment' + n, label: '채도', min: -100, max: 100, trk: `linear-gradient(90deg,#8a8a8a,${c})` });
    h += slider({ k: 'LuminanceAdjustment' + n, label: '광도', min: -100, max: 100, trk: `linear-gradient(90deg,#222,${c},#f2f2f2)` });
  } else if (sub === 'grade') {
    const z = ZONES[state.gradeZone];
    h += `<div class="row" style="padding:2px 0 6px">${seg('zone', Object.entries(ZONES).map(([k, v]) => [`data-zone="${k}"`, v[0], state.gradeZone === k]))}</div>`;
    h += slider({ k: z[1], label: '색조', min: 0, max: 360, trk: RAINBOW });
    h += slider({ k: z[2], label: '채도', min: 0, max: 100 });
    h += slider({ k: z[3], label: '광도', min: -100, max: 100 });
    h += slider({ k: 'ColorGradeBlending', label: '혼합', min: 0, max: 100 });
    h += slider({ k: 'SplitToningBalance', label: '균형', min: -100, max: 100 });
  } else {
    h += `<div class="row" style="padding:2px 0 6px">${sw('흑백으로 변환', 'toggleBW', state.adj.ConvertToGrayscale)}</div>`;
    if (state.adj.ConvertToGrayscale) h += HUES.map((n, i) => slider({ k: 'GrayMixer' + n, label: HUE_KO[i], min: -100, max: 100, dot: HUE_CSS[i] })).join('');
    else h += `<p class="note">흑백으로 바꾸면 색상별 밝기를 따로 조절할 수 있습니다.</p>`;
  }
  return h + `</div>`;
}
function panelEffects() { return `<div class="p-head"><span class="note" style="margin:0">질감과 분위기</span>${resetBtn('effects')}</div><div class="p-body">${SL.effects.map(slider).join('')}</div>`; }
function panelDetail() { return `<div class="p-head"><span class="note" style="margin:0">선명도와 노이즈</span>${resetBtn('detail')}</div><div class="p-body">${SL.detail.map(slider).join('')}</div>`; }
function blurSlider(key, label, min, max, extra) { return slider({ label, min, max, def: defBlur()[key], get: () => state.blur[key], set: v => { state.blur[key] = v; if (key === 'amount' && v > 0) state.blur.on = true; }, ...extra }); }
function panelBlur() {
  const b = state.blur, hasDepth = !!(source && source.depth), aiOk = hasDepth || !!AI.manifest;
  let h = `<div class="p-head">${sw('흐림', 'toggleBlur', b.on)}<span style="width:6px;flex:none"></span>`;
  h += seg('bmode', [...(aiOk ? [['data-bmode="ai"', 'AI 깊이', b.mode === 'ai']] : []), ['data-bmode="radial"', '원형', b.mode === 'radial'], ['data-bmode="linear"', '선형', b.mode === 'linear']]);
  h += `<span class="grow"></span><button class="chip link" data-act="resetBlur">초기화</button></div><div class="p-body">`;
  if (b.mode === 'ai' && !hasDepth) {
    h += `<p class="note"><b>AI 깊이 분석</b>이 사진 속 거리를 읽어 배경만 자연스럽게 흐립니다. 처음 한 번 모델(약 ${AI.manifest ? AI.manifest.depth.mb : 27}MB)을 내려받고, 분석은 기기 안에서만 이뤄집니다.</p><div class="row" style="padding-top:8px"><button class="btn primary" data-act="runDepth">깊이 분석 시작</button></div>`;
    return h + `</div>`;
  }
  h += blurSlider('amount', '흐림 양', 0, 100);
  if (b.mode === 'ai') h += slider({ label: '초점 거리', min: 0, max: 100, def: 80, get: () => Math.round(state.blur.focus * 100), set: v => { state.blur.focus = v / 100; }, trk: 'linear-gradient(90deg,#3a3a3c,#eeeeec)' });
  h += blurSlider('range', '초점 범위', 0, 100);
  h += blurSlider('boost', '보케 강조', 0, 100);
  if (b.mode === 'linear') h += slider({ label: '기울기', min: -90, max: 90, def: 0, get: () => state.blur.angle, set: v => { state.blur.angle = v; } });
  if (b.mode === 'ai') h += `<div class="row" style="padding-top:4px">${sw('깊이 맵 보기', 'toggleDepth', state.showDepth)}</div>`;
  h += `<p class="note">사진에서 선명하게 남길 곳을 누르면 초점이 그 위치로 맞춰집니다.${b.mode === 'ai' ? ' 초점 거리는 오른쪽이 가까운 쪽입니다.' : ''}</p>`;
  return h + `</div>`;
}
const EXP_RATIOS = [['1:1', 1], ['4:5', 4 / 5], ['3:2', 3 / 2], ['16:9', 16 / 9], ['9:16', 9 / 16]];
function panelExpand() {
  const e = state.expand, any = e.l || e.r || e.t || e.b;
  let h = `<div class="p-head">${EXP_RATIOS.map(r => chip(r[0], `data-expratio="${r[1]}"`, false)).join('')}${chip('사방 +20%', 'data-act="expAll"', false)}<span class="grow"></span><button class="chip link" data-act="resetExpand">초기화</button></div><div class="p-body">`;
  const es = (k, label) => slider({ label, min: 0, max: 100, def: 0, get: () => Math.round(state.expand[k] * 100), set: v => { state.expand[k] = v / 100; }, after: layoutStage, live: true });
  h += es('l', '왼쪽') + es('r', '오른쪽') + es('t', '위') + es('b', '아래');
  h += `<div class="row" style="padding-top:8px"><button class="btn primary" data-act="runExpand"${any ? '' : ' disabled'}>${AI.manifest && AI.manifest.inpaint ? 'AI로 여백 채우기' : '여백 채우기'}</button></div>`;
  h += `<p class="note">${AI.manifest && AI.manifest.inpaint ? '점선 안의 빈 영역을 생성형 AI가 주변과 이어지게 그려 넣습니다. 모델은 처음 한 번만 내려받고 기기 안에서 실행됩니다.' : '점선 안의 빈 영역을 사진 가장자리의 색과 결을 이어서 부드럽게 채웁니다.'}</p>`;
  return h + `</div>`;
}

/* ----- 패널 이벤트 ----- */
els.panel.addEventListener('input', e => {
  const b = binds[e.target.dataset.b]; if (!b) return;
  const v = parseFloat(e.target.value);
  b.set(v);
  const out = $(`[data-r="${e.target.dataset.b}"]`, els.panel);
  if (out) { out.textContent = slText(b, b.get()); out.classList.toggle('set', b.get() !== b.def); }
  if (b.after) b.after();
  requestRender();
});
els.panel.addEventListener('change', e => { if (binds[e.target.dataset.b]) { straightenRef = null; normalizeCrop(); commit(); if (state.tab === 'blur' || state.tab === 'expand') syncPanelSoft(); } });
function syncPanelSoft() { /* 토글 표시 등 가벼운 갱신 */ const sc = $('.p-body', els.panel), y = sc ? sc.scrollTop : 0; renderPanel(); const s2 = $('.p-body', els.panel); if (s2) s2.scrollTop = y; }
function resetSlider(id) {
  const b = binds[id]; if (!b) return;
  b.set(b.def);
  const inp = $(`input[data-b="${id}"]`, els.panel), out = $(`[data-r="${id}"]`, els.panel);
  if (inp) { inp.value = b.get(); inp.dispatchEvent(new Event('rsync')); } if (out) { out.textContent = slText(b, b.get()); out.classList.remove('set'); }
  if (b.after) b.after();
  straightenRef = null; normalizeCrop(); requestRender(); commit();
}
els.panel.addEventListener('dblclick', e => { const b = e.target.dataset && e.target.dataset.b; if (b) resetSlider(b); });
els.panel.addEventListener('pointerdown', e => { const rb = e.target.closest && e.target.closest('[data-rb]'); if (rb && binds[rb.dataset.rb] && state.tab === 'crop') straightenRef = { ...getCrop() }; });
els.panel.addEventListener('click', e => {
  const t = e.target.closest('[data-r],[data-pid],[data-act],[data-sub],[data-band],[data-zone],[data-ratio],[data-curvech],[data-bmode],[data-expratio],[data-msel],[data-madd],[data-lid]');
  if (!t) return;
  const d = t.dataset;
  if (d.r) return resetSlider(d.r);
  if (d.lid) return selectLut(d.lid);
  if ('pid' in d) return selectPreset(d.pid);
  if (d.sub) { const [k, v] = d.sub.split(':'); state.sub[k] = v; return renderPanel(); }
  if (d.band) { state.hslBand = +d.band; return renderPanel(); }
  if (d.zone) { state.gradeZone = d.zone; return renderPanel(); }
  if (d.curvech) { state.curveCh = +d.curvech; return renderPanel(); }
  if (d.ratio) return setRatio(d.ratio);
  if (d.bmode) { state.blur.mode = d.bmode; state.showDepth = false; if (d.bmode !== 'ai' || source.depth) state.blur.on = true; commit(); renderPanel(); return requestRender(); }
  if (d.expratio) { setExpandRatio(+d.expratio); return; }
  if (d.msel) { state.maskSel = +d.msel; renderPanel(); return requestRender(); }
  if (d.madd) return addMask(d.madd);
  const act = ACTIONS[d.act]; if (act) act(t);
});
const ACTIONS = {
  newPreset: openNewPreset, manage: openManage,
  reset(t) {
    const g = t.dataset.group; let keys;
    if (g === 'color:basic') keys = SL.color.map(s => s.k);
    else if (g === 'color:mix') keys = HUES.flatMap(h => ['HueAdjustment' + h, 'SaturationAdjustment' + h, 'LuminanceAdjustment' + h]);
    else if (g === 'color:grade') keys = GROUPS.color.filter(k => /SplitToning|ColorGrade/.test(k));
    else if (g === 'color:bw') keys = ['ConvertToGrayscale', ...HUES.map(h => 'GrayMixer' + h)];
    else if (g === 'color:calib') keys = SL.calib.map(s => s.k);
    else keys = GROUPS[g];
    const d = defAdj(); for (const k of keys) state.adj[k] = d[k];
    state.presetCtx = null; commit(); renderPanel(); requestRender();
  },
  toggleBW() { state.adj.ConvertToGrayscale = !state.adj.ConvertToGrayscale; state.presetCtx = null; commit(); renderPanel(); requestRender(); },
  rotL() { rotate90(-1); }, rotR() { rotate90(1); },
  flip() { const g = state.geo; g.flipH = !g.flipH; g.rot90 = (4 - g.rot90) % 4; g.angle = -g.angle; if (g.crop) g.crop.cx = -g.crop.cx; commit(); rebake(); renderPanel(); },
  resetGeo() { state.geo = defGeo(); state.cropRatio = null; state.cropRatioKey = 'free'; commit(); rebake(); renderPanel(); },
  toggleBlur() { state.blur.on = !state.blur.on; commit(); renderPanel(); requestRender(); },
  resetBlur() { const m = state.blur.mode; state.blur = defBlur(); state.blur.mode = m; state.showDepth = false; commit(); renderPanel(); requestRender(); },
  toggleDepth() { state.showDepth = !state.showDepth; renderPanel(); requestRender(); },
  runDepth() { runDepth(); },
  resetExpand() { state.expand = { l: 0, r: 0, t: 0, b: 0 }; layoutStage(); renderPanel(); },
  expAll() { const e = state.expand; e.l = e.r = e.t = e.b = 0.2; layoutStage(); renderPanel(); },
  runExpand() { runExpand(); },
};
function rotate90(dir) {
  const g = state.geo; g.rot90 = (g.rot90 + dir + 4) % 4;
  if (g.crop) { const c = g.crop; g.crop = dir > 0 ? { cx: -c.cy, cy: c.cx, w: c.h, h: c.w } : { cx: c.cy, cy: -c.cx, w: c.h, h: c.w }; }
  if (state.cropRatio) state.cropRatio = 1 / state.cropRatio;
  commit(); rebake(); renderPanel();
}
function setAngle(v) {
  const g = state.geo, ref = straightenRef || (straightenRef = { ...getCrop() });
  g.angle = Math.round(v * 10) / 10;
  g.crop = maxRectAt(ref.cx, ref.cy, ref.w / ref.h, ref.w) || maxRectAt(0, 0, ref.w / ref.h, ref.w) || null;
}
function setRatio(key) {
  const [W, H] = oriented(), r = RATIOS.find(x => x[0] === key);
  state.cropRatioKey = key; state.cropRatio = r[2] === 0 ? W / H : r[2];
  if (state.cropRatio) { const c = getCrop(); state.geo.crop = maxRectAt(c.cx, c.cy, state.cropRatio) || maxRectAt(0, 0, state.cropRatio); normalizeCrop(); commit(); }
  renderPanel(); requestRender();
}
function setExpandRatio(r) {
  const a = base.img.width / base.img.height, e = state.expand;
  e.l = e.r = e.t = e.b = 0;
  if (r > a) e.l = e.r = Math.min(1, (r / a - 1) / 2); else e.t = e.b = Math.min(1, (a / r - 1) / 2);
  layoutStage(); renderPanel();
}

/* ----- 탭 ----- */
function setTab(t) {
  const was = state.tab; if (t === was) return; state.tab = t;
  if (was === 'crop') { normalizeCrop(); commit(); }
  els.focusDot.hidden = true;
  if (was === 'crop' || t === 'crop') rebake(); else { layoutStage(); requestRender(); }
  renderPanel();
}
els.tabs.addEventListener('click', e => { const b = e.target.closest('.tab'); if (b) setTab(b.dataset.tab); });
/* 전체 화면 미리보기: 도구를 숨기고 사진만. 내부적으로 'view' 탭(패널 없음)으로 바꿔 확대·이동만 받는다 */
function toggleView(on) {
  if (on) { view.prevTab = state.tab; els.app.dataset.view = '1'; setTab('view'); toast('두 손가락으로 확대 · 두 번 탭하면 2.5배', 2200); }
  else { cmpToggle(false); delete els.app.dataset.view; view.z = 1; view.x = view.y = 0; const hi = view.hires; view.hires = false; setTab(view.prevTab || 'preset'); if (hi) rebake(); }
}
$('#btnView').onclick = () => toggleView(true); $('#viewExit').onclick = () => toggleView(false);

/* ----- 원본 비교 ----- */
[$('#btnCompare'), $('#viewCompare')].forEach(b => {
  const on = e => { e.preventDefault(); state.compare = true; b.setAttribute('aria-pressed', 'true'); requestRender(); };
  const off = () => { if (!state.compare) return; state.compare = false; b.setAttribute('aria-pressed', 'false'); thumbsDirty = false; requestRender(); };
  b.addEventListener('pointerdown', on); ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach(n => b.addEventListener(n, off));
  b.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') on(e); }); b.addEventListener('keyup', off);
  b.addEventListener('contextmenu', e => e.preventDefault());
});

/* ----- 자르기 오버레이 ----- */
function drawCrop() {
  const ov = els.ov, r = els.stage.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
  const pw = Math.round(r.width * dpr), ph = Math.round(r.height * dpr);
  if (ov.width !== pw || ov.height !== ph) { ov.width = pw; ov.height = ph; }
  const x = ov.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, r.width, r.height);
  const [W, H] = oriented(), t = state.geo.angle * Math.PI / 180, c = getCrop();
  const bbW = W * Math.abs(Math.cos(t)) + H * Math.abs(Math.sin(t)), bbH = W * Math.abs(Math.sin(t)) + H * Math.abs(Math.cos(t));
  const vs = Math.min((r.width - 40) / bbW, (r.height - 40) / bbH);
  cropView = { vs, ox: r.width / 2, oy: r.height / 2 };
  x.save(); x.translate(cropView.ox, cropView.oy); x.scale(vs, vs);
  x.save(); x.rotate(t); x.imageSmoothingQuality = 'high'; x.drawImage(els.gl, -W / 2, -H / 2, W, H); x.restore();
  const L = c.cx - c.w / 2, T = c.cy - c.h / 2;
  x.fillStyle = 'rgba(6,6,6,.7)'; x.beginPath(); x.rect(-1e5, -1e5, 2e5, 2e5); x.rect(L, T, c.w, c.h); x.fill('evenodd');
  x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = 1 / vs; x.beginPath();
  for (let i = 1; i < 3; i++) { x.moveTo(L + c.w * i / 3, T); x.lineTo(L + c.w * i / 3, T + c.h); x.moveTo(L, T + c.h * i / 3); x.lineTo(L + c.w, T + c.h * i / 3); }
  x.stroke();
  x.strokeStyle = '#fff'; x.lineWidth = 1.5 / vs; x.strokeRect(L, T, c.w, c.h);
  x.lineWidth = 4 / vs; x.lineCap = 'square'; const k = Math.min(22 / vs, c.w / 3, c.h / 3);
  x.beginPath();
  for (const [sx, sy] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const px = L + sx * c.w, py = T + sy * c.h, dx = sx ? -1 : 1, dy = sy ? -1 : 1; x.moveTo(px + dx * k, py); x.lineTo(px, py); x.lineTo(px, py + dy * k); }
  x.stroke(); x.restore();
  const fi = document.getElementById('focalInfo'); if (fi && source.focal) fi.textContent = focalText();
}
(() => {
  let drag = null;
  const toCrop = e => { const r = els.stage.getBoundingClientRect(); return { x: (e.clientX - r.left - cropView.ox) / cropView.vs, y: (e.clientY - r.top - cropView.oy) / cropView.vs }; };
  els.ov.addEventListener('pointerdown', e => {
    if (state.tab !== 'crop' || !cropView) return;
    const p = toCrop(e), c = getCrop(), tol = 30 / cropView.vs;
    const L = c.cx - c.w / 2, R = c.cx + c.w / 2, T = c.cy - c.h / 2, B = c.cy + c.h / 2;
    if (p.x < L - tol || p.x > R + tol || p.y < T - tol || p.y > B + tol) return;
    let hit = '';
    if (Math.abs(p.y - T) < tol) hit += 'n'; else if (Math.abs(p.y - B) < tol) hit += 's';
    if (Math.abs(p.x - L) < tol) hit += 'w'; else if (Math.abs(p.x - R) < tol) hit += 'e';
    if (state.cropRatio && hit.length === 1) hit = '';
    drag = { hit: hit || 'move', start: p, c0: { ...c } };
    els.ov.setPointerCapture(e.pointerId); e.preventDefault();
  });
  els.ov.addEventListener('pointermove', e => {
    if (!drag) return;
    const p = toCrop(e), dx = p.x - drag.start.x, dy = p.y - drag.start.y, c0 = drag.c0, MIN = 48;
    let L = c0.cx - c0.w / 2, R = c0.cx + c0.w / 2, T = c0.cy - c0.h / 2, B = c0.cy + c0.h / 2;
    const h = drag.hit;
    if (h === 'move') { L += dx; R += dx; T += dy; B += dy; }
    else {
      if (h.includes('w')) L = Math.min(L + dx, R - MIN); if (h.includes('e')) R = Math.max(R + dx, L + MIN);
      if (h.includes('n')) T = Math.min(T + dy, B - MIN); if (h.includes('s')) B = Math.max(B + dy, T + MIN);
      if (state.cropRatio) {
        const ra = state.cropRatio; let w = R - L, hh = B - T;
        if (w / hh > ra) hh = w / ra; else w = hh * ra;
        if (h.includes('w')) L = R - w; else R = L + w;
        if (h.includes('n')) T = B - hh; else B = T + hh;
      }
    }
    const prop = { cx: (L + R) / 2, cy: (T + B) / 2, w: R - L, h: B - T }, cur = getCrop();
    let res = prop;
    if (!cropValid(prop)) {
      let lo = 0, hi = 1; const mix = t => ({ cx: cur.cx + (prop.cx - cur.cx) * t, cy: cur.cy + (prop.cy - cur.cy) * t, w: cur.w + (prop.w - cur.w) * t, h: cur.h + (prop.h - cur.h) * t });
      for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (cropValid(mix(m))) lo = m; else hi = m; }
      res = mix(lo);
    }
    state.geo.crop = res; requestRender();
  });
  const end = () => { if (!drag) return; drag = null; normalizeCrop(); commit(); };
  els.ov.addEventListener('pointerup', end); els.ov.addEventListener('pointercancel', end);
})();

/* ----- 블러: 사진을 눌러 초점 지정 ----- */
function blurTap(e) {
  {
    const r = els.gl.getBoundingClientRect(), px = clamp((e.clientX - r.left) / r.width, 0, 1), py = clamp((e.clientY - r.top) / r.height, 0, 1), b = state.blur;
    if (b.mode === 'ai' && !depthProbe) return toast('AI 초점은 먼저 아래 ‘깊이 분석 시작’을 눌러 주세요', 3200);
    b.px = px; b.py = py; b.on = true;
    if (b.mode === 'ai') {
      const dw = base.dep.width, dh = base.dep.height, x0 = clamp(Math.round(px * dw) - 2, 0, dw - 5), y0 = clamp(Math.round(py * dh) - 2, 0, dh - 5);
      const d = depthProbe.getImageData(x0, y0, 5, 5).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i];
      b.focus = Math.round(s / 25 / 255 * 100) / 100;
    }
    focusMark(true);
    commit(); syncPanelSoft(); requestRender();
  }
}

/* ----- 톤 곡선 편집기 ----- */
const CURVE_COL = ['#eeeeec', '#f0605a', '#58c268', '#5a8ff0'];
function curveKey() { return CURVE_KEYS[state.curveCh]; }
function drawCurve() {
  const cv = $('#curve'); if (!cv) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1), S0 = 164, P = 10, G = S0 - 2 * P;
  if (cv.width !== S0 * dpr) { cv.width = S0 * dpr; cv.height = S0 * dpr; }
  const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, S0, S0);
  x.strokeStyle = '#2c2c2e'; x.lineWidth = 1; x.beginPath();
  for (let i = 0; i <= 4; i++) { const p = P + G * i / 4; x.moveTo(p, P); x.lineTo(p, P + G); x.moveTo(P, p); x.lineTo(P + G, p); }
  x.stroke();
  x.strokeStyle = '#444'; x.setLineDash([3, 3]); x.beginPath(); x.moveTo(P, P + G); x.lineTo(P + G, P); x.stroke(); x.setLineDash([]);
  const pts = state.adj[curveKey()], lut = splineLUT(pts), col = CURVE_COL[state.curveCh];
  x.strokeStyle = col; x.lineWidth = 1.8; x.beginPath();
  for (let i = 0; i < 256; i++) { const px = P + G * i / 255, py = P + G * (1 - lut[i]); i ? x.lineTo(px, py) : x.moveTo(px, py); }
  x.stroke();
  for (const p of pts) { x.beginPath(); x.arc(P + G * p[0] / 255, P + G * (1 - p[1] / 255), 5, 0, 7); x.fillStyle = '#0c0c0d'; x.fill(); x.strokeStyle = col; x.lineWidth = 1.8; x.stroke(); }
}
(() => {
  let sel = -1, lastTap = { t: 0, i: -1 };
  const pos = (cv, e) => { const r = cv.getBoundingClientRect(), P = 10 * r.width / 164, G = r.width - 2 * P; return { x: (e.clientX - r.left - P) / G * 255, y: (1 - (e.clientY - r.top - P) / G) * 255, tol: 20 / G * 255 }; };
  els.panel.addEventListener('pointerdown', e => {
    if (e.target.id !== 'curve') return;
    const cv = e.target, p = pos(cv, e), key = curveKey(); let pts = state.adj[key].map(q => q.slice());
    let bi = -1, bd = 1e9; pts.forEach((q, i) => { const d = Math.hypot(q[0] - p.x, q[1] - p.y); if (d < bd) { bd = d; bi = i; } });
    const now = Date.now();
    if (bd <= p.tol) {
      if (lastTap.i === bi && now - lastTap.t < 380 && bi > 0 && bi < pts.length - 1) { pts.splice(bi, 1); state.adj[key] = pts; state.presetCtx = null; sel = -1; lastTap.i = -1; drawCurve(); requestRender(); commit(); return; }
      sel = bi; lastTap = { t: now, i: bi };
    } else if (pts.length < 14) {
      const nx = clamp(Math.round(p.x), 1, 254); let i = pts.findIndex(q => q[0] > nx); if (i < 0) i = pts.length - 1;
      if (Math.abs(pts[i][0] - nx) < 6 || Math.abs(pts[i - 1][0] - nx) < 6) return;
      pts.splice(i, 0, [nx, clamp(Math.round(p.y), 0, 255)]); sel = i; lastTap = { t: 0, i: -1 };
      state.adj[key] = pts; state.presetCtx = null;
    } else return;
    cv.setPointerCapture(e.pointerId); e.preventDefault(); drawCurve(); requestRender();
  });
  els.panel.addEventListener('pointermove', e => {
    if (sel < 0 || e.target.id !== 'curve') return;
    const p = pos(e.target, e), key = curveKey(), pts = state.adj[key].map(q => q.slice());
    const lo = sel === 0 ? 0 : pts[sel - 1][0] + 6, hi = sel === pts.length - 1 ? 255 : pts[sel + 1][0] - 6;
    pts[sel] = [sel === 0 || sel === pts.length - 1 ? clamp(Math.round(p.x), sel === 0 ? 0 : Math.max(lo, 128), sel === 0 ? Math.min(hi, 127) : 255) : clamp(Math.round(p.x), lo, hi), clamp(Math.round(p.y), 0, 255)];
    state.adj[key] = pts; state.presetCtx = null; drawCurve(); requestRender();
  });
  const end = e => { if (sel < 0) return; sel = -1; commit(); };
  els.panel.addEventListener('pointerup', end); els.panel.addEventListener('pointercancel', end);
})();

/* ----- 시트(대화상자) ----- */
function openSheet(kind, html) { els.sheetBox.dataset.kind = kind; els.sheetBox.innerHTML = html; els.sheet.hidden = false; uxAfter(els.sheetBox); }
function closeSheet() { els.sheet.hidden = true; els.sheetBox.innerHTML = ''; }
els.sheet.addEventListener('click', e => {
  if (e.target === els.sheet) return closeSheet();
  const t = e.target.closest('[data-sact]'); if (!t) return;
  const f = SHEET_ACTIONS[t.dataset.sact]; if (f) f(t);
});
function openNewPreset() {
  let n = 1; while (store.own.some(p => p.name === '내 프리셋 ' + n)) n++;
  openSheet('new', `<h2>프리셋 만들기</h2><p>지금 사진에 적용된 보정값을 프리셋으로 저장합니다. 자르기와 블러는 포함되지 않습니다.</p>
    <label class="field" for="npName">이름<input type="text" id="npName" maxlength="60" value="내 프리셋 ${n}" autocomplete="off"></label>
    <fieldset class="checks"><legend>포함할 보정</legend>${Object.entries(GROUP_NAMES).map(([k, v]) => `<label class="check" for="npg-${k}"><input type="checkbox" id="npg-${k}" data-g="${k}" checked>${v}</label>`).join('')}</fieldset>
    <div class="sheet-actions"><button class="btn quiet" data-sact="close">취소</button><button class="btn primary" data-sact="savePreset">저장</button></div>`);
}
function openManage() {
  const rows = sortedOwn().map(presetRow).join('');
  openSheet('manage', `${syncBox()}<h2>내 프리셋 ${store.own.length}개</h2>
    ${store.own.length ? `<p>이름을 바꾸려면 글자를 고친 뒤 다른 곳을 누르세요.</p>${sortBar()}<div class="p-list">${rows}</div>` : '<p>아직 가져오거나 만든 프리셋이 없습니다.</p>'}
    ${lutManageHTML()}
    <div class="sheet-actions"><button class="btn quiet" data-sact="hapTest">진동 테스트</button><label class="btn" for="inXmp">XMP·LUT 가져오기</label>${store.own.length ? '<button class="btn" data-sact="zipAll">모두 ZIP으로 저장</button>' : ''}<button class="btn primary" data-sact="close">닫기</button></div>`);
}
els.sheet.addEventListener('change', async e => {
  const id = e.target.dataset && e.target.dataset.rename; if (!id) return;
  const p = store.own.find(x => x.id === id), name = e.target.value.trim(); if (!p || !name || name === p.name) return;
  await putPreset({ ...p, name }); if (state.tab === 'preset') renderPanel(); toast('이름을 바꿨습니다');
});
const SHEET_ACTIONS = {
  close: closeSheet,
  async savePreset() {
    const name = $('#npName').value.trim() || '내 프리셋', values = {};
    for (const cb of $$('[data-g]', els.sheetBox)) if (cb.checked) for (const k of GROUPS[cb.dataset.g]) { const v = state.adj[k]; values[k] = Array.isArray(v) ? v.map(p => p.slice()) : v; }
    if (!Object.keys(values).length) return toast('포함할 보정을 하나 이상 선택하세요');
    const p = { id: newId(), name, group: '', values, created: Date.now() };
    await putPreset(p); state.presetId = p.id; state.presetCtx = null; closeSheet(); if (state.tab === 'preset') renderPanel(); toast('프리셋을 저장했습니다');
  },
  async del(t) {
    if (t.dataset.arm !== '1') { t.dataset.arm = '1'; t.textContent = '정말 삭제'; setTimeout(() => { if (t.isConnected) { t.dataset.arm = ''; t.textContent = '삭제'; } }, 3000); return; }
    await delPreset(t.dataset.id); if (state.presetId === t.dataset.id) state.presetId = ''; openManage(); if (state.tab === 'preset') renderPanel();
  },
  async zipAll() {
    const used = new Set();
    const files = sortedOwn().map(p => { let n = p.name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) || 'preset', b = n, i = 2; while (used.has(n)) n = b + ' ' + i++; used.add(n); return { name: n + '.xmp', data: toXMP(p) }; });
    await saveBlob(zipStore(files), 'my-presets.zip', false);
  },
  size(t) { state.exportSize = +t.dataset.v; openExport(); },
  fmt(t) { state.exportFmt = t.dataset.v; openExport(); },
  doExport() { closeSheet(); doExport(); },
};

/* ----- 저장(내보내기) ----- */
const capDownloads = window.claude && window.claude.use ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
function exportDims() {
  const c = getCrop(), cap = Math.min(renderer.maxTex, MAXSRC, state.exportSize || 1e9), s = Math.min(1, cap / Math.max(c.w, c.h));
  return [Math.round(c.w * s), Math.round(c.h * s)];
}
function openExport() {
  const [w, h] = exportDims();
  openSheet('export', `<h2>사진 저장</h2>
    <div class="field">크기<div class="row">${seg('size', [[0, '원본 크기'], [2048, '긴 변 2048px'], [1080, '긴 변 1080px']].map(o => [`data-sact="size" data-v="${o[0]}"`, o[1], state.exportSize === o[0]]))}</div></div>
    <div class="field">형식<div class="row">${seg('fmt', [['jpg', 'JPG'], ['png', 'PNG']].map(o => [`data-sact="fmt" data-v="${o[0]}"`, o[1], state.exportFmt === o[0]]))}</div></div>
    <p style="font-family:var(--font-num);font-variant-numeric:tabular-nums">${w} × ${h}px${resNote()}</p>
    <div class="sheet-actions"><button class="btn quiet" data-sact="close">취소</button><button class="btn primary" data-sact="doExport">저장</button></div>`);
}
$('#btnExport').onclick = openExport;
async function doExport() {
  busy('사진을 만드는 중…'); await nextFrame();
  const png = state.exportFmt === 'png'; let blobP = null, img = null;
  try {
    const cap = Math.min(renderer.maxTex, MAXSRC, state.exportSize || 1e9);
    img = bake(source.canvas, cap, false);
    const dep = source.depth ? bake(source.depth, 1600, false, source.canvas) : null;
    els.gl.width = img.width; els.gl.height = img.height;
    renderer.setBase(img, dep);
    const ok = renderer.draw({ adj: state.adj, blur: state.blur, hq: true, masks: maskLayers(), warp: warpList(), lut: lutOpt(), srcLong: Math.max(getCrop().w, getCrop().h) });
    if (ok) blobP = new Promise(res => els.gl.toBlob(res, png ? 'image/png' : 'image/jpeg', 0.93));
  } catch (e) { blobP = null; }
  const blob0 = blobP ? await blobP : null, ew = img ? img.width : 0, eh = img ? img.height : 0;
  rebake(); if (img) { img.width = img.height = 0; }
  /* 원본의 촬영 정보(찍은 날짜·위치·카메라·렌즈)를 JPG에 옮겨 담는다(focal.js withExif) */
  const blob = blob0 && !png && source.exif ? await withExif(blob0, source.exif, ew, eh) : blob0;
  busy(false);
  if (!blob) return toast('사진을 만들지 못했습니다. 크기를 줄여 다시 시도하세요.', 4000);
  const stem = (source.name || 'photo').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60) || 'photo';
  await saveBlob(blob, stem + '-edit.' + (png ? 'png' : 'jpg'), true);
}
async function saveBlob(blob, filename, isImage) {
  if (isImage) {
    LIB.lastExport = { blob, filename };
    const url = await dataURL(blob);
    /* 독립 주소(PWA)에서는 공유 창 → ‘이미지 저장’으로 사진 앱에 바로. 아티팩트(iframe)에서는 공유가 막혀 길게 누르기 안내 */
    let share = false; try { share = !window.claude && !!navigator.canShare && navigator.canShare({ files: [new File([blob], filename, { type: blob.type })] }); } catch (e) { }
    const tip = share ? '<b>사진 앱에 저장</b>을 누르고 공유 창에서 <b>‘이미지 저장’</b>을 고르세요. 사진을 길게 눌러도 저장할 수 있어요.' : '사진을 <b>길게 눌러 ‘사진 앱에 저장’</b>을 고르면 갤러리(사진 앱)에 바로 들어갑니다. ‘파일로 저장’은 파일 앱에 저장됩니다.';
    return openSheet('result', `<h2>완성된 사진</h2><p>${tip}</p><img class="result-img" src="${url}" alt="편집이 끝난 사진"><div class="sheet-actions"><button class="btn" data-sact="fileSave">파일로 저장</button>${share ? '<button class="btn primary" data-sact="shareSave">사진 앱에 저장</button>' : ''}<button class="btn${share ? '' : ' primary'}" data-sact="close">닫기</button></div>`);
  }
  const dl = await capDownloads;
  if (dl) { try { await dl.save({ filename, data: blob }); toast('저장했습니다'); return; } catch (e) { if (e && e.code === 'declined') return toast('저장을 취소했습니다'); } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click(); a.remove();
}

/* ----- 확장 ----- */
function edgeFill(img, l, t, W, H) {
  const c = mk(W, H), x = c.getContext('2d'), w = img.width, h = img.height;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    x.setTransform(i ? -1 : 1, 0, 0, j ? -1 : 1, i === 0 ? l : (i < 0 ? l : l + 2 * w), j === 0 ? t : (j < 0 ? t : t + 2 * h));
    x.drawImage(img, 0, 0);
  }
  x.setTransform(1, 0, 0, 1, 0, 0);
  /* 반사해 이어 붙인 뒤 여백만 크게 흐려 색과 밝기가 자연스럽게 번지도록 한다 */
  let cur = c, cw = W, ch = H;
  const step = (nw, nh) => { const n = mk(nw, nh), nx = n.getContext('2d'); nx.imageSmoothingQuality = 'high'; nx.drawImage(cur, 0, 0, n.width, n.height); cur = n; cw = n.width; ch = n.height; };
  while (Math.max(cw, ch) > 40) step(cw / 2, ch / 2);
  while (Math.max(cw, ch) < Math.max(W, H) / 2) step(cw * 2, ch * 2);
  x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, W, H);
  x.drawImage(img, l, t);
  return c;
}
async function runExpand() {
  const e = state.expand; if (!(e.l || e.r || e.t || e.b)) return;
  busy('여백을 채우는 중…'); await nextFrame();
  try {
    const curF = curFocal();
    let img = bake(source.canvas, Math.min(MAXSRC, renderer.maxTex), false);
    let W = Math.round(img.width * (1 + e.l + e.r)), H = Math.round(img.height * (1 + e.t + e.b));
    const cap = Math.min(MAXSRC, renderer.maxTex), k = Math.min(1, cap / Math.max(W, H), Math.sqrt(MAX_AREA / (W * H)));
    if (k < 1) { const s = mk(img.width * k, img.height * k), sx = s.getContext('2d'); sx.imageSmoothingQuality = 'high'; sx.drawImage(img, 0, 0, s.width, s.height); img = s; W = Math.round(W * k); H = Math.round(H * k); }
    const l = Math.round(img.width * e.l), t = Math.round(img.height * e.t);
    let out = null, usedAI = false;
    if (AI.manifest && AI.manifest.inpaint && typeof aiOutpaint === 'function') {
      try { out = await aiOutpaint(img, l, t, W, H); usedAI = true; } catch (err) { console.warn(err); out = null; }
    }
    if (!out) out = edgeFill(img, l, t, W, H);
    const wasAI = state.blur.mode === 'ai';
    source = { canvas: out, depth: null, name: source.name, sample: false, id: source.id || newId(), focal: source.focal ? Math.round(curF * Math.hypot(img.width, img.height) / Math.hypot(W, H) * 10) / 10 : 0, camera: source.camera || '', orig: { w: out.width, h: out.height }, exif: source.exif || null };
    state.geo = defGeo(); state.expand = { l: 0, r: 0, t: 0, b: 0 }; state.cropRatio = null; state.cropRatioKey = 'free'; state.masks = []; state.maskSel = -1;
    if (wasAI) { state.blur.on = false; state.showDepth = false; state.blur.mode = AI.manifest ? 'ai' : 'radial'; }
    els.badge.hidden = true;
    rebake(); renderPanel(); commit(); saveSource();
    toast(usedAI ? `AI가 여백을 채웠습니다 · ${W} × ${H}px` : `여백을 채웠습니다 · ${W} × ${H}px` + (AI.manifest && AI.manifest.inpaint ? ' (AI 실행 실패로 기본 채우기 사용)' : ''), 3600, { undo: true });
  } catch (err) { toast('확장하지 못했습니다. 확장 크기를 줄여 다시 시도하세요.', 4000); }
  busy(false);
}
async function runDepth() {
  if (typeof aiDepth !== 'function' || !AI.manifest) return toast('이 화면에서는 AI 깊이 분석을 쓸 수 없습니다. 원형·선형 흐림을 사용하세요.', 4000);
  try {
    const src = source, dep = await aiDepth(src.canvas);
    if (source !== src) return;
    source.depth = dep; state.blur.mode = 'ai'; state.blur.on = true;
    rebake(); renderPanel(); commit(); saveSource(); toast('깊이 분석이 끝났습니다. 초점을 맞출 곳을 누르세요.', 3600);
  } catch (err) { console.warn(err); busy(false); state.blur.mode = 'radial'; renderPanel(); toast('AI 깊이 분석에 실패했습니다. 원형 흐림으로 전환했습니다.', 4200); }
  busy(false);
}

/* ----- 시작 ----- */
function boot() {
  const ok = initGL();
  if (!ok) { els.panel.innerHTML = '<div class="p-body"><p class="note">이 브라우저는 사진 보정에 필요한 그래픽 기능(WebGL2)을 지원하지 않습니다. 최신 브라우저에서 열어 주세요.</p></div>'; return; }
  loadLocal();
  setSource({ canvas: drawSample(false), depth: drawSample(true), name: '샘플 사진', sample: true, focal: 24 });
  initStore(); restoreLast();
  fetch('models/manifest.json').then(r => (r.ok ? r.json() : null)).then(m => { if (m && m.depth) { AI.manifest = m; if (state.tab === 'blur' || state.tab === 'expand' || state.tab === 'mask') renderPanel(); } }).catch(() => { });
  if (window.ResizeObserver) new ResizeObserver(() => { layoutStage(); requestRender(); }).observe(els.stage);
  window.addEventListener('resize', () => { layoutStage(); requestRender(); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !els.sheet.hidden) return closeSheet();
    if (e.key === 'Escape' && els.app.dataset.view) return toggleView(false);
    if (/INPUT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.type !== 'range') return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? els.redo : els.undo).click(); }
    else if (e.key === '\\' && !state.compare) { state.compare = true; requestRender(); }
  });
  document.addEventListener('keyup', e => { if (e.key === '\\' && state.compare) { state.compare = false; requestRender(); } });
  /* 노트북: 사진·프리셋 파일을 끌어다 놓기 */
  document.addEventListener('dragover', e => e.preventDefault());
  document.addEventListener('drop', e => {
    e.preventDefault(); const fs = [...(e.dataTransfer ? e.dataTransfer.files : [])]; if (!fs.length) return;
    const img = fs.find(f => /^image\//.test(f.type)), rest = fs.filter(f => /\.(xmp|zip)$/i.test(f.name));
    if (img) openFile(img); if (rest.length) importPresetFiles(rest);
  });
}
