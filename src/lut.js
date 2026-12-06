'use strict';
/* ---------- LUT (.cube): 불러오기 · 적용 · 굽기 · 내보내기 (이 기기 IndexedDB 'hss-luts') ---------- */
const LUTS = { list: [], db: null };
function lutDb() {
  if (LUTS.db) return Promise.resolve(LUTS.db);
  return new Promise((res, rej) => { const r = indexedDB.open('hss-luts', 1); r.onupgradeneeded = () => r.result.createObjectStore('luts', { keyPath: 'id' }); r.onsuccess = () => { LUTS.db = r.result; res(LUTS.db); }; r.onerror = () => rej(r.error); });
}
async function lutTx(mode, fn) {
  try { const d = await lutDb(); return await new Promise(res => { const tx = d.transaction('luts', mode), q = fn(tx.objectStore('luts')); tx.oncomplete = () => res(q ? q.result : null); tx.onerror = tx.onabort = () => res(null); }); } catch (e) { return null; }
}
async function loadLuts() { const all = (await lutTx('readonly', st => st.getAll())) || []; LUTS.list = all.filter(l => l && l.data && l.size).sort((a, b) => a.created - b.created); if (LUTS.list.length && state.tab === 'preset') renderPanel(); }
function parseCube(text) {
  let n3 = 0, n1 = 0, title = '', dmin = '0 0 0', dmax = '1 1 1'; const v = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim(); if (!line || line[0] === '#') continue;
    const k = line.split(/\s+/)[0].toUpperCase();
    if (k === 'TITLE') title = line.slice(5).trim().replace(/^"|"$/g, '');
    else if (k === 'LUT_3D_SIZE') n3 = parseInt(line.split(/\s+/)[1], 10);
    else if (k === 'LUT_1D_SIZE') n1 = parseInt(line.split(/\s+/)[1], 10);
    else if (k === 'DOMAIN_MIN') dmin = line.split(/\s+/).slice(1, 4).map(Number).join(' ');
    else if (k === 'DOMAIN_MAX') dmax = line.split(/\s+/).slice(1, 4).map(Number).join(' ');
    else if (/^[-+.\d]/.test(k)) { const p = line.split(/\s+/); if (p.length >= 3) v.push(+p[0], +p[1], +p[2]); }
  }
  if (dmin !== '0 0 0' || dmax !== '1 1 1') throw new Error('domain');
  if (n3 >= 2 && n3 <= 65 && v.length === n3 * n3 * n3 * 3) return { title, size: n3, data: Float32Array.from(v, x => (isFinite(x) ? x : 0)) };
  if (n1 >= 2 && n1 <= 65536 && v.length === n1 * 3) {
    const N = 33, d = new Float32Array(N * N * N * 3), f = (c, x) => { const t = x * (n1 - 1), i = Math.min(n1 - 2, Math.floor(t)); return v[i * 3 + c] + (v[(i + 1) * 3 + c] - v[i * 3 + c]) * (t - i); };
    for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) { const j = ((b * N + g) * N + r) * 3; d[j] = f(0, r / (N - 1)); d[j + 1] = f(1, g / (N - 1)); d[j + 2] = f(2, b / (N - 1)); }
    return { title, size: N, data: d };
  }
  throw new Error('format');
}
async function addLut(L) { await lutTx('readwrite', st => st.put(L)); if (store.col && LUTSYNC.docs && !L.remote) setTimeout(syncLuts, 0); /* 새 LUT는 바로 계정에 올림 */ LUTS.list = LUTS.list.filter(x => x.id !== L.id).concat(L); if (state.tab === 'preset') renderPanel(); if (!L.remote) syncLuts(); }
async function addLutText(text, filename) {
  try { const p = parseCube(text); await addLut({ id: 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: (p.title || filename.replace(/^.*\//, '').replace(/(\.cube)?(\.txt)?$/i, '')).slice(0, 60) || 'LUT', size: p.size, data: p.data, created: Date.now() }); return true; }
  catch (e) { return false; }
}
function lutOpt(l = state.lut) { if (!l) return null; const L = LUTS.list.find(x => x.id === l.id); return L ? { id: L.id, size: L.size, data: L.data, amount: (l.amount ?? 100) / 100 } : null; }
function selectLut(id) { state.lut = state.lut && state.lut.id === id ? null : { id, amount: 100 }; commit(); renderPanel(); requestRender(); }
function ltile(L) { return `<button class="tile" data-lid="${esc(L.id)}" aria-pressed="${!!(state.lut && state.lut.id === L.id)}"><canvas width="152" height="152" data-tlid="${esc(L.id)}"></canvas><span>${esc(L.name)}</span></button>`; }
function cubeText(L) {
  const N = L.size, d = L.data, out = [`TITLE "${L.name.replace(/"/g, "'")}"`, '# Hyeonsangso', `LUT_3D_SIZE ${N}`, 'DOMAIN_MIN 0.0 0.0 0.0', 'DOMAIN_MAX 1.0 1.0 1.0'];
  for (let i = 0; i < N * N * N; i++) out.push(`${d[i * 3].toFixed(6)} ${d[i * 3 + 1].toFixed(6)} ${d[i * 3 + 2].toFixed(6)}`);
  return out.join('\n') + '\n';
}
/* 현재 보정(색·톤만)을 33³ LUT로 굽는다: 항등 격자 이미지를 엔진에 통과시켜 읽는다 */
async function bakeLut() {
  const N = 33, W = N * N, hc = mk(W, N), hx = hc.getContext('2d'), im = hx.createImageData(W, N), q = i => Math.round(i * 255 / (N - 1));
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) { const i = (g * W + b * N + r) * 4; im.data[i] = q(r); im.data[i + 1] = q(g); im.data[i + 2] = q(b); im.data[i + 3] = 255; }
  hx.putImageData(im, 0, 0);
  const a = { ...state.adj };
  for (const k of ['Highlights2012', 'Shadows2012', 'Clarity2012', 'Texture', 'Dehaze', 'Sharpness', 'LuminanceSmoothing', 'ColorNoiseReduction', 'PostCropVignetteAmount', 'GrainAmount']) a[k] = 0;
  els.gl.width = W; els.gl.height = N; renderer.setBase(hc, null);
  renderer.draw({ adj: a, blur: null, noFrame: true, masks: [], warp: [], lut: lutOpt() });
  const o = mk(W, N), ox = o.getContext('2d', { willReadFrequently: true }); ox.drawImage(els.gl, 0, 0);
  const px = ox.getImageData(0, 0, W, N).data, data = new Float32Array(N * N * N * 3);
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) { const i = (g * W + b * N + r) * 4, j = ((b * N + g) * N + r) * 3; data[j] = px[i] / 255; data[j + 1] = px[i + 1] / 255; data[j + 2] = px[i + 2] / 255; }
  rebake();
  const p = state.presetId && findPreset(state.presetId);
  await addLut({ id: 'l' + Date.now().toString(36), name: (p ? p.name : '내 보정') + ' LUT', size: N, data, created: Date.now() });
}
function lutManageHTML() {
  return `<h2>LUT ${LUTS.list.length}개</h2><p>${store.col ? 'LUT도 계정에 동기화됩니다. 다른 기기에는 33³ 크기로 전달됩니다. ' : 'LUT는 지금 이 기기에만 저장됩니다. '}내보내기는 <b>‘이름.cube.txt’</b>로 저장됩니다. 파일 앱에서 이름 끝의 <b>.txt</b>를 지우면 다른 앱에서 쓰는 .cube 파일이 됩니다.</p>` +
    (LUTS.list.length ? `<div class="p-list">${LUTS.list.map(L => `<div class="p-row"><span class="lut-name">${esc(L.name)} <small>${L.size}³</small></span><span class="row"><button class="btn" data-sact="lutExport" data-id="${esc(L.id)}">내보내기</button><button class="btn del" data-sact="lutDel" data-id="${esc(L.id)}">삭제</button></span></div>`).join('')}</div>` : '') +
    `<div class="row"><button class="btn" data-sact="lutBake">현재 보정을 LUT로 저장</button></div><p>LUT에는 색과 톤만 담깁니다. 부분 대비·텍스처·디헤이즈·밝은/어두운 영역·비네팅·그레인·부분 보정은 빠집니다.</p>`;
}
Object.assign(SHEET_ACTIONS, {
  async lutExport(t) { const L = LUTS.list.find(x => x.id === t.dataset.id); if (!L) return; await saveBlob(new Blob([cubeText(L)], { type: 'text/plain' }), (L.name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 60) || 'lut') + '.cube.txt', false); },
  async lutDel(t) {
    if (t.dataset.arm !== '1') { t.dataset.arm = '1'; t.textContent = '정말 삭제'; setTimeout(() => { if (t.isConnected) { t.dataset.arm = ''; t.textContent = '삭제'; } }, 3000); return; }
    const id = t.dataset.id; await lutTx('readwrite', st => st.delete(id)); LUTS.list = LUTS.list.filter(x => x.id !== id); deleteRemoteLut(id);
    if (state.lut && state.lut.id === id) { state.lut = null; commit(); requestRender(); }
    openManage(); if (state.tab === 'preset') renderPanel();
  },
  async lutBake() { closeSheet(); busy('LUT를 만드는 중…'); await nextFrame(); try { await bakeLut(); toast('현재 보정을 LUT로 저장했습니다. 관리에서 내보낼 수 있습니다', 3600); } catch (e) { rebake(); toast('LUT를 만들지 못했습니다'); } busy(false); },
});
const lutsLoaded = loadLuts();
