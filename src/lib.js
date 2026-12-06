'use strict';
/* ---------- 보관함(이 기기에 저장) · 자동 저장 · 화면 복귀 시 복구 ---------- */
const LIB = { db: null, saveT: 0, thumbWanted: false, resuming: false, delMode: false, urls: [] };
function libDb() {
  if (LIB.db) return Promise.resolve(LIB.db);
  return new Promise((res, rej) => { const r = indexedDB.open('hss-lib', 1); r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' }); r.onsuccess = () => { LIB.db = r.result; res(LIB.db); }; r.onerror = () => rej(r.error); });
}
async function libTx(mode, fn) {
  try { const d = await libDb(); return await new Promise(res => { const tx = d.transaction('photos', mode), q = fn(tx.objectStore('photos')); tx.oncomplete = () => res(q ? q.result : null); tx.onerror = tx.onabort = () => res(null); }); } catch (e) { return null; }
}
const toBlob = (c, type, q) => new Promise(res => c.toBlob(res, type, q));
const editJSON = () => JSON.stringify({ adj: state.adj, geo: state.geo, blur: state.blur, masks: state.masks, presetId: state.presetId, lut: state.lut });
/* 원본(과 깊이 맵)을 저장한다. 사진을 열거나 확장·깊이 분석으로 원본이 바뀔 때 부른다 */
async function saveSource() {
  const s = source; if (!s || s.sample) return;
  if (!s.id) s.id = newId();
  try {
    if (!s.blob) s.blob = await toBlob(s.canvas, 'image/jpeg', 0.93); s.depthBlob = s.depth ? await toBlob(s.depth, 'image/png') : null;
    if (s !== source || !s.blob) return;
    const old = await libTx('readonly', st => st.get(s.id));
    await libTx('readwrite', st => st.put({ id: s.id, name: s.name, created: old ? old.created : Date.now(), updated: Date.now(), src: s.blob, depth: s.depthBlob, seg: s.seg || null, orig: s.orig || null, focal: s.focal || 0, camera: s.camera || '', exif: s.exif || null, thumb: old ? old.thumb : null, edit: editJSON() }));
    try { localStorage.setItem('hss.last', s.id); } catch (e) { }
    LIB.thumbWanted = true; requestRender();
  } catch (e) { }
}
function scheduleSave() { if (!source || source.sample || !source.id) return; clearTimeout(LIB.saveT); LIB.saveT = setTimeout(() => { LIB.thumbWanted = true; requestRender(); }, 700); }
/* render() 직후 호출: 현재 화면을 썸네일로 저장하고 보정값을 기록 */
function captureThumb() {
  LIB.thumbWanted = false;
  const s = source; if (!s || !s.id || s.sample || state.tab === 'crop' || state.compare) return;
  const k = 360 / Math.max(els.gl.width, els.gl.height), c = mk(els.gl.width * k, els.gl.height * k);
  c.getContext('2d').drawImage(els.gl, 0, 0, c.width, c.height);
  const edit = editJSON();
  Promise.resolve(c.toDataURL('image/jpeg', 0.8)).then(async thumb => {
    const rec = await libTx('readonly', st => st.get(s.id)); if (!rec) return;
    rec.thumb = thumb; rec.edit = edit; rec.updated = Date.now(); await libTx('readwrite', st => st.put(rec));
  }).catch(() => { });
}
async function decodeTo(blob, w, h) { const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }), c = mk(w || bmp.width, h || bmp.height); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); if (bmp.close) bmp.close(); return c; }
async function openRec(rec) {
  const dc = await decodeCapped(rec.src), canvas = dc.c, depth = rec.depth ? await decodeTo(rec.depth) : null;
  setSource({ canvas, depth, name: rec.name, sample: false, id: rec.id, blob: rec.src, depthBlob: rec.depth, seg: rec.seg || null, exif: rec.exif || await extractExif(rec.src), orig: rec.orig || { w: dc.w, h: dc.h }, focal: rec.focal || 0, camera: rec.camera || '' });
  try {
    const o = JSON.parse(rec.edit || '{}');
    if (o.adj) state.adj = { ...defAdj(), ...o.adj }; if (o.geo) state.geo = o.geo; if (o.blur) state.blur = { ...defBlur(), ...o.blur };
    state.masks = o.masks || []; state.presetId = o.presetId || ''; state.lut = o.lut || null; state.maskSel = -1;
  } catch (e) { }
  hist.stack = []; hist.i = -1; rebake(); renderPanel(); commit();
  try { localStorage.setItem('hss.last', rec.id); } catch (e) { }
}
async function restoreLast() {
  let id = null; try { id = localStorage.getItem('hss.last'); } catch (e) { }
  if (!id) return;
  const rec = await libTx('readonly', st => st.get(id));
  if (rec && rec.src && source && source.sample) { try { await openRec(rec); } catch (e) { } }
}
async function openLibrary() {
  const all = (await libTx('readonly', st => st.getAll())) || [];
  all.sort((a, b) => (b.updated || 0) - (a.updated || 0));
  LIB.urls.forEach(u => URL.revokeObjectURL(u)); LIB.urls = [];
  for (const r of all) {
    r.turl = typeof r.thumb === 'string' ? r.thumb : r.thumb ? await dataURL(r.thumb) : '';
    if (!r.turl && r.src) { try { const c = (await decodeCapped(r.src)).c, k = 360 / Math.max(c.width, c.height), t = mk(c.width * k, c.height * k); t.getContext('2d').drawImage(c, 0, 0, t.width, t.height); r.turl = t.toDataURL('image/jpeg', 0.8); } catch (e) { } }
  }
  const tiles = all.map(r => { const u = r.turl; return `<button class="lib-tile${source && source.id === r.id ? ' cur' : ''}" data-sact="libOpen" data-id="${esc(r.id)}" aria-label="${esc(r.name)}">${u ? `<img src="${u}" alt="">` : '<span class="ph"></span>'}</button>`; }).join('');
  openSheet('lib', `<h2>보관함 ${all.length}장</h2>
    <p>${all.length ? (LIB.delMode ? '지울 사진을 누르세요. 원본 사진 파일은 지워지지 않습니다.' : '사진을 누르면 보정하던 상태 그대로 이어서 편집합니다. 이 기기의 브라우저에만 저장됩니다.') : '사진을 열어 보정하면 여기에 자동으로 모입니다. 다른 앱에 다녀와도 이어서 작업할 수 있습니다.'}</p>
    ${all.length ? `<div class="lib-grid${LIB.delMode ? ' del' : ''}">${tiles}</div>` : ''}
    <div class="sheet-actions">${all.length ? `<button class="btn quiet" data-sact="libDel" aria-pressed="${LIB.delMode}">${LIB.delMode ? '삭제 끝내기' : '사진 지우기'}</button>` : ''}<label class="btn" for="inImg">새 사진 열기</label><button class="btn primary" data-sact="close">닫기</button></div>`);
}
Object.assign(SHEET_ACTIONS, {
  libDel() { LIB.delMode = !LIB.delMode; openLibrary(); },
  async libOpen(t) {
    const id = t.dataset.id;
    if (LIB.delMode) { await libTx('readwrite', st => st.delete(id)); if (source && source.id === id) { source.id = null; try { localStorage.removeItem('hss.last'); } catch (e) { } } return openLibrary(); }
    const rec = await libTx('readonly', st => st.get(id)); if (!rec) return openLibrary();
    closeSheet(); busy('사진을 여는 중…'); await nextFrame();
    try { await openRec(rec); } catch (e) { toast('이 사진은 열 수 없습니다'); }
    busy(false);
  },
  shareSave() {
    const x = LIB.lastExport; if (!x) return;
    navigator.share({ files: [new File([x.blob], x.filename, { type: x.blob.type })] }).catch(e => { if (!e || e.name !== 'AbortError') toast('공유 창을 열지 못했습니다. 사진을 길게 눌러 저장하세요.'); });
  },
  async fileSave() {
    const x = LIB.lastExport, dl = await capDownloads; if (!x) return;
    if (dl) { try { await dl.save({ filename: x.filename, data: x.blob }); return toast('파일로 저장했습니다'); } catch (e) { if (e && e.code === 'declined') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(x.blob); a.download = x.filename; document.body.appendChild(a); a.click(); a.remove();
  },
});
$('#inImg').addEventListener('change', () => { if (!els.sheet.hidden && els.sheetBox.dataset.kind === 'lib') closeSheet(); });
$('#btnLib').onclick = () => { LIB.delMode = false; openLibrary(); };

/* 다른 앱에 다녀오면 브라우저가 캔버스·그래픽 컨텍스트를 비울 수 있다: 저장해 둔 원본으로 다시 그린다 */
function initGL() {
  let ok = false; try { ok = renderer.init(); } catch (e) { console.error(e); }
  renderer.lostHandler = () => { if (base) { renderer.setBase(base.img, base.dep); thumbsDirty = true; requestRender(); } };
  return ok;
}
function resetGL() { const c = document.createElement('canvas'); c.id = 'gl'; els.gl.replaceWith(c); els.gl = c; renderer = createRenderer(c); return initGL(); }
async function resume() {
  if (!source || LIB.resuming || !els.busy.hidden) return;
  LIB.resuming = true;
  try {
    if (!renderer.ok) { await new Promise(r => setTimeout(r, 700)); if (!renderer.ok) resetGL(); }
    const s = source;
    if (s.blob) {
      const c = await decodeTo(s.blob, s.canvas.width, s.canvas.height); if (s !== source) return;
      s.canvas = c; if (s.depthBlob && s.depth) s.depth = await decodeTo(s.depthBlob, s.depth.width, s.depth.height);
    } else if (s.sample) { s.canvas = drawSample(false); s.depth = drawSample(true); }
    maskCache.clear(); rebake(); renderPanel();
  } catch (e) { } finally { LIB.resuming = false; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resume(); });
window.addEventListener('pageshow', e => { if (e.persisted) resume(); });

function dataURL(b) { return new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => res(''); fr.readAsDataURL(b); }); }
async function saveSeg() { const s = source; if (!s || !s.id || s.sample) return; const rec = await libTx('readonly', st => st.get(s.id)); if (!rec) return; rec.seg = s.seg; await libTx('readwrite', st => st.put(rec)); }
