// 촬영 정보 옮겨 담기·햅틱 검사: node test/exif.js
const {chromium}=require('playwright'); const fs=require('fs');
const IOS='Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
(async()=>{
  const b=await chromium.launch(), r={};
  const p=await (await b.newContext({viewport:{width:1280,height:800}})).newPage(), errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:8765/preview.html'); await p.waitForTimeout(900);
  await p.setInputFiles('#inImg','test/exif.jpg'); await p.waitForFunction(()=>source&&!source.sample); await p.waitForTimeout(500);
  r.opened=await p.evaluate(()=>[source.canvas.width,source.canvas.height,source.exif?source.exif.length:0]);
  await p.click('#btnExport'); await p.click('[data-sact="doExport"]'); await p.waitForSelector('.result-img',{timeout:30000});
  const b64=await p.evaluate(()=>new Promise(res=>{const fr=new FileReader();fr.onload=()=>res(fr.result.split(',')[1]);fr.readAsDataURL(LIB.lastExport.blob);}));
  fs.writeFileSync('test/exif-out.jpg',Buffer.from(b64,'base64'));
  r.heicLike=await p.evaluate(async()=>{const t=source.exif, junk=n=>new Uint8Array(n).map((_,i)=>(i*37)&255);
    const fake=new Blob([junk(900),new Uint8Array([0,0,0,0,0x45,0x78,0x69,0x66,0,0]),t,junk(400)]); const x=await extractExif(fake); return [t.length, x?x.length:0, x?x.slice(0,8).join(','):''];});
  r.errs=errs;
  const q=await (await b.newContext({viewport:{width:390,height:780},userAgent:IOS,hasTouch:true,isMobile:true})).newPage(); q.on('pageerror',e=>errs.push(e.message));
  await q.goto('http://localhost:8765/preview.html'); await q.waitForTimeout(900); await q.click('.tab[data-tab="light"]');
  const v=await q.locator('.u464-vp').first().boundingBox(), cx=v.x+v.width/2, cy=v.y+v.height/2;
  await q.evaluate(()=>{window.__sw=0;new MutationObserver(m=>m.forEach(r=>r.addedNodes.forEach(n=>{if(n.tagName==='LABEL'&&n.querySelector('input[switch]'))window.__sw++;}))).observe(document.head,{childList:true});});
  await q.mouse.move(cx,cy); await q.mouse.down(); await q.mouse.move(cx-60,cy,{steps:20}); await q.waitForTimeout(150); await q.mouse.up(); await q.waitForTimeout(400);
  await q.mouse.move(cx,cy); await q.mouse.down(); await q.mouse.move(cx+900,cy,{steps:10}); await q.mouse.up();
  r.haptic=await q.evaluate(()=>[IS_IOS, haptic.count, window.__sw, !!document.querySelector('.u433-in[switch]')||'no-switch-in-panel']);
  console.log(JSON.stringify(r)); await b.close();
})();
