// 눈금자 슬라이더 검사: node test/ruler.js
const {chromium}=require('playwright');
(async()=>{
  const b=await chromium.launch(), out={};
  for (const rmode of ['no-preference','reduce']) {
    const ctx=await b.newContext({viewport:{width:390,height:780},deviceScaleFactor:2,reducedMotion:rmode}), p=await ctx.newPage(), errs=[], r=out[rmode]={};
    p.on('pageerror',e=>errs.push(e.message));
    const wait=async(ms)=>{const t=Date.now();while(Date.now()-t<ms)await p.screenshot({path:'test/.frame.png',clip:{x:0,y:0,width:8,height:8}});};
    await p.goto('http://localhost:8765/preview.html'); await p.waitForTimeout(900);
    await p.click('.tab[data-tab="light"]'); await p.waitForTimeout(300);
    const vp=p.locator('.u464-vp').first(), bx=await vp.boundingBox(), cx=bx.x+bx.width/2, cy=bx.y+bx.height/2;
    const h0=await p.evaluate(()=>hist.stack.length);
    await p.mouse.move(cx,cy); await p.mouse.down(); await p.mouse.move(cx-60,cy,{steps:12}); await p.waitForTimeout(150); await p.mouse.up(); await wait(4000);
    r.drag60=await p.evaluate(()=>[state.adj.Exposure2012, document.querySelector('[data-r="s0"]').textContent]);
    r.committed=await p.evaluate(h=>hist.stack.length>h, h0);
    await p.mouse.click(cx+30,cy); await wait(4000); r.tapRight=await p.evaluate(()=>state.adj.Exposure2012);
    await p.mouse.move(cx,cy); await p.mouse.down(); await p.mouse.move(cx-120,cy,{steps:3}); await p.mouse.up(); await wait(2500); r.fling=await p.evaluate(()=>state.adj.Exposure2012);
    await p.evaluate(()=>{window.requestRender=()=>{};}); await p.mouse.dblclick(cx,cy); await wait(4000); r.dblDefault=await p.evaluate(()=>state.adj.Exposure2012);
    await vp.focus(); await p.keyboard.press('ArrowRight'); await p.keyboard.press('PageUp'); await wait(4000); r.keys=await p.evaluate(()=>state.adj.Exposure2012);
    await p.click('[data-r="s0"]'); await wait(4000);
    r.reset=await p.evaluate(()=>{const vp=document.querySelector('.u464-vp'),st=vp.querySelector('.u464-st');return [state.adj.Exposure2012, vp.getAttribute('aria-valuenow'), Math.round(new DOMMatrix(getComputedStyle(st).transform).m41)];});
    if (rmode==='no-preference') await p.screenshot({path:'test/ruler-light.png'});
    await p.click('.tab[data-tab="crop"]'); await p.waitForTimeout(300);
    const v2=await p.locator('.u464-vp').first().boundingBox(); await p.mouse.move(v2.x+v2.width/2,v2.y+20); await p.mouse.down(); await p.mouse.move(v2.x+v2.width/2-48,v2.y+20,{steps:8}); await p.mouse.up(); await wait(1500);
    r.straighten=await p.evaluate(()=>[state.geo.angle, !!state.geo.crop]);
    r.errs=errs; await ctx.close();
  }
  console.log(JSON.stringify(out)); await b.close();
})();
