// AI 영역(하늘) · 보관함 썸네일 검사: node test/ai.js
const {chromium}=require('playwright');
(async()=>{
  const b=await chromium.launch(), p=await (await b.newContext({viewport:{width:390,height:780},deviceScaleFactor:2,hasTouch:true,isMobile:true})).newPage(), errs=[];
  p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,200))});
  await p.goto('http://localhost:8765/preview.html'); await p.waitForTimeout(900);
  await p.setInputFiles('#inImg','test/photo.jpg'); await p.waitForTimeout(1500);
  await p.click('.tab[data-tab="mask"]'); await p.click('[data-act="segPick"]'); await p.waitForTimeout(200);
  await p.screenshot({path:'test/ai-a.png'});
  await p.click('[data-cls="sky"]');
  await p.waitForFunction(()=>document.querySelector('#busy').hidden&&state.masks.length>0,null,{timeout:60000}); await p.waitForTimeout(400);
  await p.screenshot({path:'test/ai-b.png'});
  await p.evaluate(()=>{const m=state.masks[0];m.adj.hue=-60;m.adj.saturation=50;m.adj.exposure=-0.6;state.maskOverlay=false;commit();requestRender();}); await p.waitForTimeout(1200);
  await p.screenshot({path:'test/ai-c.png'});
  await p.click('#btnLib'); await p.waitForTimeout(800);
  const srcs=await p.$$eval('.lib-tile img',a=>a.map(i=>i.src.slice(0,11)+' '+i.naturalWidth));
  await p.screenshot({path:'test/ai-d.png'});
  await p.reload(); await p.waitForTimeout(2500);
  console.log(JSON.stringify({mask:await p.evaluate(()=>state.masks.map(m=>m.type+':'+m.cls+':'+m.adj.hue)),segSaved:await p.evaluate(()=>!!(source.seg&&source.seg.c.sky)),thumbs:srcs,tabScroll:await p.evaluate(()=>[els.tabs.scrollWidth,els.tabs.clientWidth]),errs}));
  await b.close();
})();
