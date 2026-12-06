// 독립 주소 Supabase 동기화 검사(가짜 Supabase 서버를 두 기기가 나눠 씀): node test/supa.js
const { chromium } = require('playwright');
const HOST = 'https://bfvfoybelxsubgqtabmu.supabase.co';
const users = {}, rows = new Map(), tok = {}; let n = 0, down = false;
const sess = uid => { const at = 'at' + (++n), rt = 'rt' + n; tok[at] = tok[rt] = uid; return { access_token: at, refresh_token: rt, expires_in: 3600, user: { id: uid, email: Object.keys(users).find(e => users[e].id === uid) } }; };
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-type': 'application/json' };
async function serve(route) {
  const q = route.request(), u = new URL(q.url()), m = q.method(), body = q.postData() ? JSON.parse(q.postData()) : null, J = (s, o) => route.fulfill({ status: s, headers: H, body: o === undefined ? '' : JSON.stringify(o) });
  if (down) return route.abort('internetdisconnected');
  if (m === 'OPTIONS') return J(204);
  if (u.pathname === '/auth/v1/signup') { if (users[body.email]) return J(422, { error_code: 'user_already_exists' }); users[body.email] = { id: 'u' + Object.keys(users).length, pw: body.password }; return J(200, sess(users[body.email].id)); }
  if (u.pathname === '/auth/v1/token') {
    if (u.searchParams.get('grant_type') === 'password') { const x = users[body.email]; return x && x.pw === body.password ? J(200, sess(x.id)) : J(400, { error_code: 'invalid_credentials' }); }
    return tok[body.refresh_token] ? J(200, sess(tok[body.refresh_token])) : J(400, { error_code: 'refresh_token_not_found' });
  }
  if (u.pathname === '/auth/v1/logout') return J(204);
  const uid = tok[(q.headers()['authorization'] || '').slice(7)]; if (!uid) return J(401, { message: 'JWT' });
  const eq = k => { const v = u.searchParams.get(k); return v && v.startsWith('eq.') ? v.slice(3) : null; };
  const col = eq('col'), id = eq('id'), mine = [...rows.values()].filter(r => r.user_id === uid && (!col || r.col === col) && (!id || r.id === id));
  if (m === 'GET') { const lid = eq('data->>lid'); return J(200, mine.filter(r => lid === null || r.data.lid === lid).map(r => ({ id: r.id, data: r.data }))); }
  if (m === 'POST') { if (body.user_id !== uid) return J(403, { message: 'rls' }); rows.set(uid + '|' + body.col + '|' + body.id, body); return J(201); }
  if (m === 'DELETE') { mine.forEach(r => rows.delete(r.user_id + '|' + r.col + '|' + r.id)); return J(204); }
  return J(400, {});
}
(async () => {
  const b = await chromium.launch(), r = {}, errs = [];
  const dev = async () => { const c = await b.newContext({ viewport: { width: 390, height: 780 } }); await c.route(HOST + '/**', serve); const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto('http://localhost:8765/preview.html'); await p.waitForTimeout(900); return [c, p]; };
  const login = async (p, act, pw) => { await p.click('.tab[data-tab="preset"]'); await p.click('[data-act="manage"]'); await p.fill('#supaEmail', 'me@example.com'); await p.fill('#supaPw', pw); await p.click(`[data-sact="${act}"]`); await p.waitForTimeout(1200); };
  const [cA, A] = await dev();
  await A.setInputFiles('#inXmp', ['test/sample.xmp']); await A.waitForTimeout(800);       // 로그인 전에 만든 프리셋
  await login(A, 'supaUp', 'secret12');
  await A.setInputFiles('#inXmp', ['test/warm.cube']); await A.waitForTimeout(2000);        // 로그인 뒤 LUT만
  r.A = await A.evaluate(() => [store.sync, SUPA.email(), store.own.length, LUTS.list.map(L => L.remote)]);
  r.server = [...rows.values()].map(x => x.col + ':' + (x.data.kind || 'part')).sort();
  const [cB, B] = await dev();
  await login(B, 'supaIn', 'wrongpw'); r.badPw = await B.evaluate(() => [store.sync, document.querySelector('.u435-tx b')?.textContent]);
  await B.fill('#supaPw', 'secret12'); await B.click('[data-sact="supaIn"]'); await B.waitForTimeout(2000);
  r.B = await B.evaluate(() => [store.sync, store.own.map(p => p.name), LUTS.list.map(L => L.name + ':' + L.size)]);
  if (!r.B[2].length) { r.errs = errs; console.log(JSON.stringify(r)); process.exit(1); }
  await B.evaluate(() => openManage()); await B.click('[data-sact="lutDel"]'); await B.click('[data-sact="lutDel"]'); await B.waitForTimeout(800);
  await A.evaluate(() => SUPA.poll()); await A.waitForTimeout(800); r.AafterBdel = await A.evaluate(() => LUTS.list.length);
  down = true;
  await A.evaluate(() => putPreset({ id: newId(), name: '오프라인', group: '', values: { Exposure2012: 0.3 }, created: Date.now() })); await A.waitForTimeout(500);
  r.queued = await A.evaluate(() => JSON.parse(localStorage.getItem('hjl.q') || '[]').length);
  down = false; await A.evaluate(() => dispatchEvent(new Event('online'))); await A.waitForTimeout(1500);
  r.afterOnline = [await A.evaluate(() => JSON.parse(localStorage.getItem('hjl.q') || '[]').length), [...rows.values()].filter(x => x.data.name === '오프라인').length];
  await B.evaluate(() => SUPA.poll()); await B.waitForTimeout(800); r.Bsees = await B.evaluate(() => store.own.map(p => p.name));
  await B.click('[data-sact="supaOut"]'); await B.waitForTimeout(300); r.Bout = await B.evaluate(() => [store.sync, SUPA.signedIn(), !!document.querySelector('#supaEmail')]);
  r.errs = errs; console.log(JSON.stringify(r)); await b.close();
})();
