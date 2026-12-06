// 프리셋 XMP 적용 전후 비교: node test/look.js 파일.xmp 사진1.jpg [사진2.jpg]
const {chromium}=require('playwright');
(async()=>{
  const [xmp,...imgs]=process.argv.slice(2), b=await chromium.launch(), p=await (await b.newContext({viewport:{width:900,height:700}})).newPage(), errs=[];
  p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:8765/preview.html'); await p.waitForTimeout(900);
  await p.setInputFiles('#inXmp',xmp); await p.waitForTimeout(500);
  console.log(await p.textContent('#toasts'), await p.evaluate(()=>Object.keys(store.own[0].values).length+' values'));
  for(const [i,f] of imgs.entries()){
    await p.setInputFiles('#inImg',f); await p.waitForTimeout(1200);
    await p.click('#strip .tile:nth-of-type(2)'); await p.waitForTimeout(500);
    const g=await p.locator('#gl').boundingBox();
    await p.evaluate(()=>{state.compare=true;requestRender();}); await p.waitForTimeout(200); await p.screenshot({path:`test/look-${i}a.png`,clip:g});
    await p.evaluate(()=>{state.compare=false;requestRender();}); await p.waitForTimeout(300); await p.screenshot({path:`test/look-${i}b.png`,clip:g});
  }
  console.log(errs.join('\n')||'no errors'); await b.close();
})();
