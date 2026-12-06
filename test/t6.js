const {chromium}=require('playwright');
(async()=>{
  const b=await chromium.launch();
  const p=await (await b.newContext({viewport:{width:390,height:780},deviceScaleFactor:2,hasTouch:true,isMobile:true})).newPage();
  const errs=[]; p.on('pageerror',e=>errs.push('PAGEERR: '+e.message+'\n'+e.stack)); p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,300))});
  await p.goto('http://localhost:8765/preview.html'); await p.waitForTimeout(1000);
  const setS=(label,v)=>p.evaluate(([label,v])=>{const row=[...document.querySelectorAll('.panel .sl')].find(r=>r.querySelector('.sl-name').textContent.trim()===label);const i=row.querySelector('input');i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));},[label,v]);
  await p.click('.tab[data-tab="mask"]'); await p.waitForTimeout(200);
  await p.screenshot({path:'test/s6-a.png'});
  await p.click('[data-madd="radial"]'); await p.waitForTimeout(300);
  await p.screenshot({path:'test/s6-b.png'});
  await setS('노출',1.5); await setS('채도',60); await p.waitForTimeout(300);
  await p.click('[data-madd="linear"]'); await setS('노출',-1.5); await p.waitForTimeout(300);
  // drag linear handle b
  let box=await p.locator('#gl').boundingBox();
  await p.mouse.move(box.x+box.width*0.5, box.y+box.height*0.7); await p.mouse.down(); await p.mouse.move(box.x+box.width*0.5, box.y+box.height*0.45,{steps:5}); await p.mouse.up();
  await p.waitForTimeout(300); await p.screenshot({path:'test/s6-c.png'});
  await p.click('[data-madd="brush"]'); await p.waitForTimeout(200);
  box=await p.locator('#gl').boundingBox();
  await p.mouse.move(box.x+box.width*0.15, box.y+box.height*0.85); await p.mouse.down(); await p.mouse.move(box.x+box.width*0.6, box.y+box.height*0.8,{steps:12}); await p.mouse.up();
  await p.waitForTimeout(300); await p.screenshot({path:'test/s6-d.png'});
  await setS('노출',2); await p.waitForTimeout(300);
  console.log('masks',await p.evaluate(()=>JSON.stringify(state.masks.map(m=>[m.type,m.adj.exposure,m.strokes?m.strokes[0].pts.length:0]))));
  // zoom
  await p.click('.tab[data-tab="light"]');
  box=await p.locator('#gl').boundingBox();
  await p.mouse.move(box.x+box.width*0.45, box.y+box.height*0.75); await p.mouse.wheel(0,-900); await p.waitForTimeout(900);
  console.log('view',await p.evaluate(()=>JSON.stringify([view, els.gl.width, els.gl.height])));
  await p.screenshot({path:'test/s6-e.png'});
  await p.mouse.down(); await p.mouse.move(box.x+box.width*0.2, box.y+box.height*0.6,{steps:5}); await p.mouse.up(); await p.waitForTimeout(300);
  await p.mouse.dblclick(box.x+box.width*0.5, box.y+box.height*0.5); await p.waitForTimeout(700);
  console.log('view2',await p.evaluate(()=>JSON.stringify([view, els.gl.width])));
  for(let i=0;i<3;i++){await p.click('#btnUndo'); await p.waitForTimeout(100);} 
  console.log('after undo',await p.evaluate(()=>state.masks.length));
  await p.click('#btnExport'); await p.click('[data-sact="doExport"]'); await p.waitForTimeout(2000);
  console.log('export ok',!!(await p.$('.result-img')));
  console.log(errs.join('\n')||'no errors'); await b.close();
})();
