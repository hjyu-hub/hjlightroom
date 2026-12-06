'use strict';
/* ---------- 기기 간 동기화: 상태 표시 · LUT 동기화 (계정 db 개인 영역 data/users/<id>) ----------
   프리셋은 app.js initStore가 문서(kind:'preset')로 동기화한다. LUT는 메타 문서(kind:'lut', id 'lut_<lid>')를 같은 컬렉션에,
   데이터는 data/users/<id>/lutstore/parts 에 16비트·base64 조각으로 둔다(문서 256KB 한도). 33³보다 크면 33³로 줄여 올리고,
   처음 가져온 기기에는 원본 크기가 그대로 남는다 */
const LUTSYNC = { docs: null, cache: false, busy: false, again: false };
function setSync(s) {
  if (store.sync === s) return; store.sync = s;
  if (state.tab === 'preset') renderPanel();
  if (!els.sheet.hidden && els.sheetBox.dataset.kind === 'manage') openManage();
}
function syncBox() {
  if (!window.claude) return supaBox(); /* 독립 주소: Supabase 로그인 상자(supa.js) */
  const on = store.sync === 'on', wait = store.sync === 'pending';
  const msg = on ? '프리셋과 LUT가 계정에 저장되어, 같은 계정으로 로그인한 폰·패드·노트북에 자동으로 나타납니다.'
    : wait ? '계정에 연결하는 중입니다.'
    : '계정에 연결되지 않아 이 기기에만 저장 중입니다. claude.ai에 같은 계정으로 로그인한 뒤 이 링크를 다시 열면, 이 기기의 프리셋도 계정으로 올라가 다른 기기와 맞춰집니다.';
  return `<div class="sync-box"><span class="ux u083-pill" style="--c:var(${on ? '--ux-mint' : wait ? '--ux-ink-3' : '--ux-warn'})">${on ? '계정 동기화 켜짐' : wait ? '연결 중' : '이 기기에만 저장 중'}</span><p>${msg}</p></div>`;
}
const lutParts = () => store.db.collection(`data/users/${store.uid}/lutstore/parts`);
function u16b64(f) {
  const u = new Uint16Array(f.length); for (let i = 0; i < f.length; i++) u[i] = Math.round(clamp(f[i], 0, 1) * 65535);
  const b = new Uint8Array(u.buffer); let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64f32(s) {
  const bin = atob(s), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  const u = new Uint16Array(b.buffer, 0, b.length >> 1), f = new Float32Array(u.length); for (let i = 0; i < u.length; i++) f[i] = u[i] / 65535;
  return f;
}
function lut33(L) {
  const S = L.size; if (S <= 33) return L;
  const N = 33, d = L.data, out = new Float32Array(N * N * N * 3), at = (r, g, b, c) => d[((b * S + g) * S + r) * 3 + c];
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
    const p = [r, g, b].map(v => v / (N - 1) * (S - 1)), i0 = p.map(v => Math.min(S - 2, Math.floor(v))), t = p.map((v, k) => v - i0[k]);
    for (let c = 0; c < 3; c++) {
      let v = 0;
      for (let k = 0; k < 8; k++) { const dr = k & 1, dg = (k >> 1) & 1, db = k >> 2; v += at(i0[0] + dr, i0[1] + dg, i0[2] + db, c) * (dr ? t[0] : 1 - t[0]) * (dg ? t[1] : 1 - t[1]) * (db ? t[2] : 1 - t[2]); }
      out[((b * N + g) * N + r) * 3 + c] = v;
    }
  }
  return { size: N, data: out };
}
async function uploadLut(L) {
  const S = lut33(L), b = u16b64(S.data), CH = 180000, n = Math.ceil(b.length / CH);
  for (let k = 0; k < n; k++) await lutParts().doc(L.id + '_' + k).set({ lid: L.id, k, n, b64: b.slice(k * CH, (k + 1) * CH) });
  await store.col.doc('lut_' + L.id).set({ kind: 'lut', lid: L.id, name: L.name, size: S.size, n, created: L.created || Date.now() });
}
async function fetchLut(id, m) {
  const snap = await lutParts().where('lid', '==', id).get();
  const parts = snap.docs.map(d => d.data()).filter(Boolean).sort((a, b) => a.k - b.k);
  if (parts.length !== m.n) return null;
  const data = b64f32(parts.map(p => p.b64).join(''));
  if (data.length !== m.size * m.size * m.size * 3) return null;
  return { id, name: String(m.name || 'LUT').slice(0, 60), size: m.size, data, created: m.created || Date.now(), remote: true };
}
async function deleteRemoteLut(id) {
  if (!store.col) return;
  try { await store.col.doc('lut_' + id).delete(); } catch (e) { }
  try { const s = await lutParts().where('lid', '==', id).get(); await Promise.all(s.docs.map(d => lutParts().doc(d.id).delete().catch(() => { }))); } catch (e) { }
}
async function removeLutLocal(id) {
  await lutTx('readwrite', st => st.delete(id)); LUTS.list = LUTS.list.filter(x => x.id !== id);
  if (state.lut && state.lut.id === id) { state.lut = null; requestRender(); }
  if (state.tab === 'preset') renderPanel();
}
/* 받은 적 없는 LUT는 내려받고, 올린 적 없는 LUT는 올리고, 다른 기기에서 지운 LUT(올린 적 있는데 계정에 없음)는 여기서도 지운다 */
async function syncLuts() {
  if (!store.col || !LUTSYNC.docs) return;
  if (LUTSYNC.busy) { LUTSYNC.again = true; return; }
  LUTSYNC.busy = true;
  try {
    do {
      LUTSYNC.again = false;
      await lutsLoaded;
      const metas = new Map();
      for (const d of LUTSYNC.docs) { const x = d.data(); if (x && x.kind === 'lut' && x.lid) metas.set(x.lid, x); }
      let got = 0;
      for (const [id, m] of metas) if (!LUTS.list.some(L => L.id === id)) { const L = await fetchLut(id, m); if (L) { await addLut(L); got++; } }
      for (const L of LUTS.list.slice()) {
        if (metas.has(L.id)) { if (!L.remote) { L.remote = true; await lutTx('readwrite', st => st.put(L)); } }
        else if (L.remote) { if (!LUTSYNC.cache) await removeLutLocal(L.id); }
        else await uploadLut(L);
      }
      if (got) toast(`다른 기기에서 올린 LUT ${got}개를 가져왔습니다`);
    } while (LUTSYNC.again);
  } catch (e) {
    console.warn(e);
    if (e && e.code === 'quota_exceeded') toast('계정 저장 공간이 가득 차 LUT를 올리지 못했습니다. 쓰지 않는 LUT를 지워 주세요.', 5000);
  }
  LUTSYNC.busy = false;
}
