// 블러 탭에서 사진을 눌러 초점 맞추기: node test/focus.js
const {chromium}=require('playwright');
(async()=>{
  const b=await chromium.launch(), r={};
  for (const [n,opt] of [['touch',{viewport:{width:390,height:780},hasTouch:true,isMobile:true}],['mouse',{viewport:{width:1280,height:800}}]]) {
    const p=await (await b.newContext(opt)).newPage(), errs=[]; p.on('pageerror',e=>errs.push(e.message));
    await p.goto('http://localhost:8765/preview.html'); await p.waitForTimeout(900);
    await p.click('.tab[data-tab="blur"]'); await p.waitForTimeout(300);
    const before=await p.evaluate(()=>[state.blur.mode, !!depthProbe, state.blur.px, state.blur.focus]);
    const g=await p.locator('#gl').boundingBox(), x=g.x+g.width*0.2, y=g.y+g.height*0.85;
    if (n==='touch') await p.touchscreen.tap(x,y); else await p.mouse.click(x,y);
    await p.waitForTimeout(500);
    await p.waitForTimeout(1500); const dot=await p.evaluate(()=>{const d=els.focusDot,g=els.gl.getBoundingClientRect(),s=els.stage.getBoundingClientRect();return [!d.hidden, Math.round(parseFloat(d.style.left)-(g.left-s.left+state.blur.px*g.width))];});
    await p.evaluate(()=>{state.blur.mode='radial';state.blur.px=0.5;}); await p.evaluate(()=>{source.depth=null;state.blur.mode='ai';rebake();}); if (n==='touch') await p.touchscreen.tap(x,y); else await p.mouse.click(x,y); await p.waitForTimeout(400); const noDepthToast=await p.evaluate(()=>[...document.querySelectorAll('.u435-tx b:first-child')].map(b=>b.textContent).pop()||'');
    r[n]={before, dotStaysVisible:dot, noDepthToast, after:await p.evaluate(()=>[+state.blur.px.toFixed(2), +state.blur.py.toFixed(2), state.blur.focus, state.blur.on]), errs};
  }
  console.log(JSON.stringify(r)); await b.close();
})();
