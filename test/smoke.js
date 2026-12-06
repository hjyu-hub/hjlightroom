// 빠른 회귀 검사: node test/smoke.js [shots]  (서버: cd dist && python3 -m http.server 8765)
const {chromium}=require('playwright');
const SIZES={phone:[390,780,2,true],phoneL:[844,390,2,true],ipadP:[820,1180,1,true],ipadL:[1180,820,1,true],laptop:[1440,810,1,false]};
(async()=>{
  const b=await chromium.launch(), shots=process.argv[2]==='shots', out=[];
  for(const [name,[w,h,dpr,touch]] of Object.entries(SIZES)){
    const p=await (await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:dpr,hasTouch:touch,isMobile:touch})).newPage(), errs=[];
    p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,160))});
    await p.goto('http://localhost:8765/preview.html'); await p.waitForTimeout(900);
    const r=await p.evaluate(()=>{
      const grab=(adj,mode)=>{renderer.draw({adj,blur:null,mode});const c=document.createElement('canvas');c.width=120;c.height=80;const x=c.getContext('2d');x.drawImage(els.gl,0,0,120,80);return x.getImageData(0,0,120,80).data;};
      const a=grab(defAdj(),1),d=grab(defAdj(),0);let m=0;for(let i=0;i<a.length;i++)m=Math.max(m,Math.abs(a[i]-d[i]));requestRender();
      const g=els.gl.getBoundingClientRect(),s=els.stage.getBoundingClientRect(),pn=els.panel.getBoundingClientRect();
      return {identity:m,overflowX:document.documentElement.scrollWidth-innerWidth,stage:[Math.round(s.width),Math.round(s.height)],photo:[Math.round(g.width),Math.round(g.height)],panel:[Math.round(pn.width),Math.round(pn.height)],side:pn.left>s.left+10,prev:PREV};});
    await p.click('#strip .tile[data-pid="b-warmfilm"]'); await p.waitForTimeout(250);
    if(shots) await p.screenshot({path:`test/w-${name}-preset.png`});
    await p.click('.tab[data-tab="mask"]'); await p.click('[data-madd="radial"]'); await p.waitForTimeout(250);
    if(shots) await p.screenshot({path:`test/w-${name}-mask.png`});
    await p.click('.tab[data-tab="color"]'); await p.click('[data-sub="color:mix"]'); await p.waitForTimeout(150);
    await p.click('#btnExport'); await p.waitForTimeout(200); if(shots) await p.screenshot({path:`test/w-${name}-sheet.png`});
    await p.click('[data-sact="doExport"]'); await p.waitForTimeout(2600);
    r.exported=!!(await p.$('.result-img')); r.masks=await p.evaluate(()=>state.masks.length); r.errors=errs;
    out.push(name+' '+JSON.stringify(r)); await p.context().close();
  }
  console.log(out.join('\n')); await b.close();
})();
