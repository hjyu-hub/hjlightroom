// Lucian UI 요소 검사: node test/ux.js
const {chromium}=require('playwright');
(async()=>{
  const b=await chromium.launch(), p=await (await b.newContext({viewport:{width:390,height:780},deviceScaleFactor:2,hasTouch:true,isMobile:true})).newPage(), errs=[], r={};
  p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,160))});
  await p.goto('http://localhost:8765/preview.html'); await p.waitForTimeout(900);
  await p.click('.tab[data-tab="blur"]'); await p.click('.u433-sw-row'); await p.waitForTimeout(500);
  r.blurOn=await p.evaluate(()=>[state.blur.on, document.querySelector('.u433-in[data-act="toggleBlur"]').checked]);
  await p.click('[data-bmode="linear"]'); await p.waitForTimeout(700);
  r.segThumb=await p.evaluate(()=>{const tl=document.querySelector('[data-seg="bmode"]'),th=tl.querySelector('.u416-th').getBoundingClientRect(),t=tl.querySelector('[aria-selected="true"]').getBoundingClientRect();return [state.blur.mode,Math.round(th.left-t.left),Math.round(th.right-t.right)];});
  await p.screenshot({path:'test/ux-a.png'});
  await p.evaluate(()=>{toast('사진을 저장했습니다');toast('사진에서 얼굴을 찾지 못했습니다. 브러시로 직접 칠해 보정할 수 있습니다.');toast('하늘 영역을 골랐습니다. 아래 값을 조절하세요',3000,{undo:true,kind:'ok'});});
  await p.waitForTimeout(900); r.toasts=await p.$$eval('.u435-t',a=>a.length); await p.screenshot({path:'test/ux-b.png'});
  await p.evaluate(()=>busy('AI 깊이 모델을 내려받는 중…',0.42)); await p.waitForTimeout(700); await p.screenshot({path:'test/ux-c.png'}); await p.evaluate(()=>busy(false));
  await p.click('#btnView'); await p.click('#viewCmp'); await p.waitForTimeout(400);
  const hd=await p.locator('.u060-hd').boundingBox(); await p.mouse.move(hd.x+24,hd.y+24); await p.mouse.down(); await p.mouse.move(hd.x-80,hd.y+24,{steps:6}); await p.mouse.up(); await p.waitForTimeout(400);
  r.split=await p.evaluate(()=>+CMP.x.toFixed(2)); await p.screenshot({path:'test/ux-d.png'});
  await p.click('#viewExit'); await p.click('[data-act="manage"]').catch(()=>{}); await p.click('.tab[data-tab="preset"]').catch(()=>{});
  r.errs=errs; console.log(JSON.stringify(r)); await b.close();
})();
