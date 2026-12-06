// 전체 화면 미리보기 검사: node test/view.js
const {chromium}=require('playwright');
(async()=>{
  const b=await chromium.launch(), r={};
  for (const [n,w,h] of [['phone',390,780],['laptop',1280,800]]) {
    const p=await (await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:1,hasTouch:n==='phone',isMobile:n==='phone'})).newPage(), errs=[], o=r[n]={};
    p.on('pageerror',e=>errs.push(e.message));
    await p.goto('http://localhost:8765/preview.html'); await p.waitForTimeout(800);
    await p.click('.tab[data-tab="crop"]'); await p.click('[data-ratio="1:1"]');
    o.topFits=await p.evaluate(()=>{const t=document.querySelector('.top');return t.scrollWidth<=t.clientWidth;});
    await p.click('#btnView'); await p.waitForTimeout(400);
    o.full=await p.evaluate(()=>{const s=els.stage.getBoundingClientRect(),g=els.gl.getBoundingClientRect();return [Math.round(s.width),Math.round(s.height),Math.round(g.width),Math.round(g.height),state.tab];});
    await p.mouse.move(w/2,h/2); await p.mouse.wheel(0,-800); await p.waitForTimeout(300); o.zoom=await p.evaluate(()=>+view.z.toFixed(2));
    if(n==='phone') await p.screenshot({path:'test/view.png'});
    await p.click('#viewExit'); await p.waitForTimeout(400);
    o.back=await p.evaluate(()=>[state.tab,view.z,!!els.app.dataset.view,!els.ov.hidden]); o.errs=errs; await p.context().close();
  }
  console.log(JSON.stringify(r)); await b.close();
})();
