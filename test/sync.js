// 기기 간 동기화 검사(가짜 계정 db를 두 기기가 나눠 씀): node test/sync.js
const {chromium}=require('playwright');
const MOCK = init => { const S = init || {}; window.__S = S; const subs = [];
  const coll = path => { const m = S[path] || (S[path] = {});
    const snap = () => ({ docs: Object.entries(m).map(([id, d]) => ({ id, exists: true, data: () => JSON.parse(JSON.stringify(d)) })), metadata: { fromCache: false } });
    const notify = () => setTimeout(() => subs.filter(s => s.path === path).forEach(s => s.cb(snap())), 0);
    return { path, doc: id => ({ id, set: async d => { m[id] = JSON.parse(JSON.stringify(d)); notify(); }, update: async d => { m[id] = Object.assign(m[id] || {}, d); notify(); }, delete: async () => { delete m[id]; notify(); }, get: async () => ({ id, exists: id in m, data: () => m[id] }) }),
      where: (f, op, v) => ({ get: async () => ({ docs: Object.entries(m).filter(([, d]) => d[f] === v).map(([id, d]) => ({ id, data: () => d })) }) }),
      onSnapshot: cb => { subs.push({ path, cb }); setTimeout(() => cb(snap()), 0); return () => { }; } }; };
  window.claude = { use: async n => n === 'db' ? { collection: coll } : n === 'user' ? { id: async () => 'u1' } : null }; };
(async()=>{
  const b=await chromium.launch(), r={}, errs=[];
  const dev=async(init)=>{ const c=await b.newContext({viewport:{width:390,height:780}}); await c.addInitScript(MOCK, init); const p=await c.newPage(); p.on('pageerror',e=>errs.push(e.message)); await p.goto('http://localhost:8765/preview.html'); await p.waitForTimeout(1200); return p; };
  const phone=await dev(null);
  await phone.setInputFiles('#inXmp',['test/warm.cube','test/sample.xmp']); await phone.waitForTimeout(1500);
  const S1=await phone.evaluate(()=>JSON.parse(JSON.stringify(window.__S)));
  r.phoneUploaded=Object.keys(S1).map(k=>k+':'+Object.keys(S1[k]).length);
  r.phoneStatus=await phone.evaluate(()=>[store.sync, LUTS.list.map(L=>L.remote)]);
  const pad=await dev(S1);
  r.padGot=await pad.evaluate(()=>[store.own.map(p=>p.name), LUTS.list.map(L=>L.name+':'+L.size+':'+L.data[((16*17+16)*17+16)*3].toFixed(3))]);
  await pad.click('[data-act="manage"]'); r.padBox=(await pad.textContent('.sync-box')).slice(0,20);
  await pad.click('[data-sact="lutDel"]'); await pad.click('[data-sact="lutDel"]'); await pad.waitForTimeout(600);
  const S2=await pad.evaluate(()=>JSON.parse(JSON.stringify(window.__S)));
  r.afterPadDelete=Object.keys(S2).map(k=>k+':'+Object.keys(S2[k]).length);
  const phone2=await dev(S2); r.phoneAfter=await phone2.evaluate(()=>LUTS.list.length);
  const off=await b.newContext({viewport:{width:390,height:780}}).then(c=>c.newPage()); await off.goto('http://localhost:8765/preview.html'); await off.waitForTimeout(900);
  r.offChip=await off.$eval('.sync-off',e=>e.textContent).catch(()=>'none');
  r.errs=errs; console.log(JSON.stringify(r)); await b.close();
})();
