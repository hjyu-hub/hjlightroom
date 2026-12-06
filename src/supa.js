'use strict';
/* ---------- 독립 주소(PWA)용 계정 동기화: Supabase ----------
   아티팩트의 window.claude.use('db'|'user')와 같은 모양(collection/doc/set/update/delete/onSnapshot/where.get)을 흉내 내서
   app.js initStore·sync.js(LUT)·sort.js 코드를 그대로 쓴다. 표 하나(public.docs: user_id, col, id, data jsonb)에
   'main'(프리셋·LUT 메타) / 'lutstore/parts'(LUT 조각) 두 묶음. 행 보안(RLS)으로 본인 행만 읽고 씀.
   main 쓰기는 기기에 줄을 세워 두고(hjl.q) 차례로 올림 → 오프라인이어도 잃지 않음. 받아오기는 시작·앱 복귀·20초마다.
   로그인은 이메일+비밀번호(Supabase Auth). 토큰은 localStorage hjl.auth. publishable 키는 원래 공개용 값 */
const SUPA = (() => {
  const URL_ = 'https://bfvfoybelxsubgqtabmu.supabase.co', KEY = 'sb_publishable_cd2i-VZ-OvzE4hk5n4VckQ_GO_89L3E';
  const ld = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const sv = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };
  let auth = ld('hjl.auth'), queue = ld('hjl.q') || [], seq = 0, flushing = null, sub = null, timer = 0, lastSig = '';
  const cache = new Map(), enc = encodeURIComponent;
  const ERR = {
    invalid_credentials: '이메일 또는 비밀번호가 맞지 않아요.', user_already_exists: '이미 가입된 이메일이에요. ‘로그인’을 눌러 주세요.',
    weak_password: '비밀번호는 6자 이상으로 해 주세요.', email_not_confirmed: '이메일 확인이 필요해요. Supabase에서 ‘Confirm email’을 끄거나 메일의 링크를 눌러 주세요.',
    validation_failed: '이메일 형식을 확인해 주세요.', over_request_rate_limit: '잠시 후 다시 시도해 주세요.', signup_disabled: '새 가입이 꺼져 있어요.',
  };
  function setAuth(j) {
    auth = j ? { at: j.access_token, rt: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000, uid: j.user && j.user.id, email: j.user && j.user.email } : null;
    sv('hjl.auth', auth);
  }
  async function authCall(path, body) {
    const r = await fetch(URL_ + '/auth/v1/' + path, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(ERR[j.error_code] || j.msg || j.error_description || '로그인하지 못했어요.'); e.code = j.error_code || r.status; throw e; }
    return j;
  }
  async function refresh() {
    try { setAuth(await authCall('token?grant_type=refresh_token', { refresh_token: auth.rt })); }
    catch (e) { /* 서버가 거절(만료·취소된 토큰)했을 때만 로그아웃, 인터넷이 끊긴 경우는 그대로 둠 */
      if (typeof e.code === 'string' || (e.code >= 400 && e.code < 500)) { const s = sub; setAuth(null); stop(); if (s && s.err) s.err(e); } throw e; }
  }
  async function api(path, opt = {}, again) {
    if (!auth) throw Object.assign(new Error('로그인 필요'), { code: 401 });
    if (Date.now() > auth.exp - 60000) await refresh();
    const r = await fetch(URL_ + '/rest/v1/' + path, { ...opt, headers: { apikey: KEY, Authorization: 'Bearer ' + auth.at, 'Content-Type': 'application/json', ...(opt.headers || {}) } });
    if (r.status === 401 && !again) { await refresh(); return api(path, opt, true); }
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw Object.assign(new Error(j.message || 'HTTP ' + r.status), { code: j.code || r.status }); }
    return r.status === 204 ? null : r.json().catch(() => null);
  }
  const upsert = (col, id, data) => api('docs?on_conflict=user_id,col,id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ user_id: auth.uid, col, id, data }) });
  const remove = (col, id) => api(`docs?col=eq.${enc(col)}&id=eq.${enc(id)}`, { method: 'DELETE' });
  /* 줄 세운 쓰기를 차례로 올림. 실패하면(오프라인) 줄에 남겨 두고 다음 기회에 */
  function flush() {
    if (flushing) return flushing;
    if (!queue.length || !auth) return Promise.resolve();
    flushing = (async () => {
      await 0; /* 먼저 flushing에 약속이 들어간 뒤 돌게(빈 줄일 때 끝난 약속이 남는 문제 방지) */
      let did = 0;
      try { while (queue.length && auth) { const w = queue[0]; if (w.op === 'set') await upsert(w.col, w.id, w.data); else await remove(w.col, w.id); queue.shift(); sv('hjl.q', queue); seq++; did++; } }
      catch (e) { } finally { flushing = null; }
      if (did) later(400);
    })();
    return flushing;
  }
  function enqueue(w) { queue = queue.filter(x => !(x.col === w.col && x.id === w.id)); queue.push(w); sv('hjl.q', queue); flush(); }
  const snapOf = rows => ({ docs: rows.map(r => ({ id: r.id, data: () => r.data })), metadata: { fromCache: false } });
  /* 받아온 main 묶음 위에 아직 못 올린 쓰기를 겹쳐서 넘김. 받는 도중 올리기가 끝났으면 다시 받음 */
  async function poll() {
    if (!sub || !auth) return;
    let rows, s0;
    try { await flush(); s0 = seq; rows = await api('docs?col=eq.main&select=id,data'); if (seq !== s0) return poll(); }
    catch (e) { return; }
    const m = new Map(rows.map(r => [r.id, r.data]));
    for (const w of queue) if (w.col === 'main') { if (w.op === 'set') m.set(w.id, w.data); else m.delete(w.id); }
    cache.clear(); m.forEach((v, k) => cache.set(k, v));
    const list = [...m].map(([id, data]) => ({ id, data })), sig = JSON.stringify(list);
    if (sig === lastSig) return; lastSig = sig;
    try { sub.cb(snapOf(list)); } catch (e) { console.warn(e); }
  }
  function later(ms) { clearTimeout(timer); timer = setTimeout(() => { poll(); later(20000); }, ms); }
  function stop() { sub = null; clearTimeout(timer); lastSig = ''; }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && sub) later(50); });
  addEventListener('online', () => { if (sub) later(50); });
  function collection(path) {
    const col = path.replace(/^data\/users\/[^/]+\/?/, '') || 'main', main = col === 'main';
    return {
      doc: id => ({
        set: d => main ? (cache.set(id, d), enqueue({ op: 'set', col, id, data: d }), Promise.resolve()) : upsert(col, id, d),
        update: d => { const n = { ...(cache.get(id) || {}), ...d }; cache.set(id, n); enqueue({ op: 'set', col, id, data: n }); return Promise.resolve(); },
        delete: () => main ? (cache.delete(id), enqueue({ op: 'del', col, id }), Promise.resolve()) : remove(col, id),
      }),
      onSnapshot(cb, err) { sub = { cb, err }; lastSig = ''; later(0); return stop; },
      where: (k, op, v) => ({ get: async () => snapOf((await api(`docs?col=eq.${enc(col)}&data->>${enc(k)}=eq.${enc(v)}&select=id,data`)) || []) }),
    };
  }
  return {
    signedIn: () => !!(auth && auth.rt), email: () => auth && auth.email || '',
    use: async kind => kind === 'db' ? { collection } : kind === 'user' ? { id: async () => auth && auth.uid } : null,
    async signIn(email, password) { setAuth(await authCall('token?grant_type=password', { email, password })); },
    async signUp(email, password) {
      const j = await authCall('signup', { email, password });
      if (!j.access_token) throw Object.assign(new Error(ERR.email_not_confirmed), { code: 'email_not_confirmed' });
      setAuth(j);
    },
    signOut() { const at = auth && auth.at; stop(); setAuth(null); queue = []; sv('hjl.q', null); if (at) fetch(URL_ + '/auth/v1/logout', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + at } }).catch(() => { }); },
    poll: () => later(0),
  };
})();

/* 관리 시트 로그인 상자(독립 주소에서만). sync.js syncBox()가 부름 */
function supaBox() {
  if (SUPA.signedIn() && store.sync === 'on') return `<div class="sync-box"><span class="ux u083-pill" style="--c:var(--ux-mint)">계정 동기화 켜짐</span><p>${esc(SUPA.email())} — 프리셋과 LUT가 같은 계정으로 로그인한 폰·패드·노트북에 자동으로 맞춰집니다.</p><div class="row"><button class="btn quiet" data-sact="supaOut">로그아웃</button></div></div>`;
  return `<div class="sync-box"><span class="ux u083-pill" style="--c:var(--ux-warn)">이 기기에만 저장 중</span><p>로그인하면 프리셋과 LUT가 계정에 저장되어 다른 기기와 자동으로 맞춰집니다. 처음 한 번은 ‘가입’, 다른 기기에서는 같은 이메일로 ‘로그인’.</p>
    <form class="supa-form" onsubmit="return false"><input id="supaEmail" type="email" autocomplete="username" placeholder="이메일" value="${esc(SUPA.email())}"><input id="supaPw" type="password" autocomplete="current-password" placeholder="비밀번호(6자 이상)" minlength="6">
    <div class="row"><button class="btn primary" data-sact="supaIn">로그인</button><button class="btn" data-sact="supaUp">가입</button></div></form></div>`;
}
async function supaAuth(up) {
  const em = ($('#supaEmail') || {}).value || '', pw = ($('#supaPw') || {}).value || '';
  if (!em.trim() || pw.length < 6) return toast('이메일과 6자 이상 비밀번호를 넣어 주세요.');
  busy(up ? '가입하는 중…' : '로그인하는 중…');
  try { await (up ? SUPA.signUp(em.trim(), pw) : SUPA.signIn(em.trim(), pw)); }
  catch (e) { busy(false); return toast(e.message || '로그인하지 못했어요.', 5000); }
  busy(false); store.sync = 'pending'; await initStore(); toast(up ? '가입했어요. 이 기기의 프리셋을 계정에 올립니다' : '로그인했어요. 프리셋을 맞추는 중이에요');
  if (!els.sheet.hidden && els.sheetBox.dataset.kind === 'manage') openManage();
}
Object.assign(SHEET_ACTIONS, {
  supaIn() { supaAuth(false); }, supaUp() { supaAuth(true); },
  supaOut() { SUPA.signOut(); store.col = store.db = null; store.uid = ''; LUTSYNC.docs = null; setSync('off'); toast('로그아웃했어요. 프리셋은 이 기기에 남아 있어요'); },
});
