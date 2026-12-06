// 프리셋을 눌러도 타일 줄이 움직이지 않는지: node test/presettap.js
const {chromium}=require('playwright');
(async()=>{
  const b=await chromium.launch(), r={};
  for (const [n,w,h] of [['phone',390,780],['laptop',1280,800]]) {
    const p=await (await b.newContext({viewport:{width:w,height:h},hasTouch:n==='phone',isMobile:n==='phone'})).newPage(), errs=[]; p.on('pageerror',e=>errs.push(e.message));
    await p.goto('http://localhost:8765/preview.html'); await p.waitForTimeout(800);
    await p.evaluate(()=>{const s=document.querySelector('#strip');s.scrollLeft=120;});
    const before=await p.evaluate(()=>[document.querySelector('#strip').scrollLeft, Math.round(document.querySelector('#strip .tile[data-pid="b-coolmatte"]').getBoundingClientRect().left)]);
    await p.click('#strip .tile[data-pid="b-coolmatte"]'); await p.waitForTimeout(400);
    const after=await p.evaluate(()=>[document.querySelector('#strip').scrollLeft, Math.round(document.querySelector('#strip .tile[data-pid="b-coolmatte"]').getBoundingClientRect().left), state.presetId]);
    await p.click('.tab[data-tab="light"]'); await p.click('.tab[data-tab="preset"]'); await p.waitForTimeout(300);
    const reenter=await p.evaluate(()=>{const t=document.querySelector('#strip .tile[aria-pressed="true"]').getBoundingClientRect(),s=document.querySelector('#strip').getBoundingClientRect();return t.left>=s.left-1&&t.right<=s.right+1;});
    r[n]={before,after,selectedVisibleOnReenter:reenter,errs};
  }
  console.log(JSON.stringify(r)); await b.close();
})();
