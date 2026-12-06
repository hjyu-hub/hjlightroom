// 프리셋 정렬 검사: node test/sort.js
const {chromium}=require('playwright');
(async()=>{
  const b=await chromium.launch(), p=await (await b.newContext({viewport:{width:390,height:780},deviceScaleFactor:2,hasTouch:true,isMobile:true})).newPage(), errs=[];
  p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:8765/preview.html'); await p.waitForTimeout(800);
  await p.evaluate(async()=>{ let t=1000; for (const n of ['하늘 필름','Azure Sky','가을 노을','10 Film','2 Film']) await putPreset({id:'t'+t,name:n,group:'',values:{Exposure2012:0.1},created:t++}); renderPanel(); });
  const names=sel=>p.$$eval(sel,a=>a.map(e=>e.value||e.textContent.trim()));
  const r={};
  await p.click('[data-act="manage"]'); r.custom=await names('.p-row input');
  await p.click('[data-sact="psort"][data-v="name"]'); r.name=await names('.p-row input'); r.strip=await names('#strip .tile[data-pid^="t"] span');
  await p.click('[data-sact="psort"][data-v="added"]'); r.added=await names('.p-row input');
  await p.click('[data-sact="psort"][data-v="custom"]');
  const h=await p.locator('.drag-h').nth(4).boundingBox(), t=await p.locator('.p-row').nth(0).boundingBox();
  await p.mouse.move(h.x+h.width/2,h.y+h.height/2); await p.mouse.down(); await p.mouse.move(h.x+h.width/2,(h.y+t.y)/2+20,{steps:6}); await p.waitForTimeout(250); await p.screenshot({path:'test/sort-mid.png'}); await p.mouse.move(h.x+h.width/2,t.y+4,{steps:4}); await p.mouse.up(); await p.waitForTimeout(300);
  r.dragged=await names('.p-row input'); await p.screenshot({path:'test/sort.png'});
  await p.reload(); await p.waitForTimeout(800); await p.click('[data-act="manage"]'); r.afterReload=await names('.p-row input');
  r.errs=errs; console.log(JSON.stringify(r)); await b.close();
})();
