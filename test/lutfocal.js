// LUT·화각·해상도 검사: node test/lutfocal.js
const {chromium}=require('playwright');
const IOS='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
(async()=>{
  const b=await chromium.launch(), res={};
  for (const [name,opt] of [['desktop',{viewport:{width:1280,height:800}}],['iphone',{viewport:{width:390,height:780},deviceScaleFactor:2,hasTouch:true,isMobile:true,userAgent:IOS}]]) {
    const ctx=await b.newContext({...opt,acceptDownloads:true}), p=await ctx.newPage(), errs=[], r=res[name]={};
    p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,160))});
    await p.goto('http://localhost:8765/preview.html'); await p.waitForTimeout(900);
    await p.setInputFiles('#inImg','test/big48.jpg'); await p.waitForFunction(()=>source&&!source.sample,null,{timeout:60000}); await p.waitForTimeout(600);
    r.open=await p.evaluate(()=>[source.canvas.width,source.canvas.height,source.focal,source.camera]);
    await p.click('.tab[data-tab="crop"]'); await p.click('[data-act="focal"][data-f="50"]'); await p.waitForTimeout(300);
    r.focal50=await p.evaluate(()=>[Math.round(curFocal()*10)/10, document.getElementById('focalInfo').textContent]);
    if(name==='iphone') await p.screenshot({path:'test/lf-crop.png'});
    await p.click('.tab[data-tab="preset"]'); await p.setInputFiles('#inXmp','test/warm.cube'); await p.waitForTimeout(500);
    r.lutToast=await p.textContent('#toasts');
    const mean=()=>p.evaluate(()=>{const c=document.createElement('canvas');c.width=60;c.height=40;const x=c.getContext('2d');x.drawImage(els.gl,0,0,60,40);const d=x.getImageData(0,0,60,40).data;let s=[0,0,0];for(let i=0;i<d.length;i+=4)for(let k=0;k<3;k++)s[k]+=d[i+k];return s.map(v=>Math.round(v/2400));});
    r.before=await mean(); await p.click('#strip .tile[data-lid]'); await p.waitForTimeout(400); r.after=await mean();
    if(name==='iphone') await p.screenshot({path:'test/lf-lut.png'});
    await p.click('[data-act="manage"]'); await p.click('[data-sact="lutBake"]'); await p.waitForFunction(()=>LUTS.list.length>=2,null,{timeout:20000});
    r.baked=await p.evaluate(()=>{const L=LUTS.list[1],d=L.data,N=L.size,j=((16*N+16)*N+16)*3;return [L.name,N,[d[j],d[j+1],d[j+2]].map(v=>v.toFixed(2)).join(' ')];});
    await p.click('[data-act="manage"]'); const dlP=p.waitForEvent('download',{timeout:5000}).catch(()=>null);
    await p.click('[data-sact="lutExport"]'); const dl=await dlP; r.exportName=dl?dl.suggestedFilename():'none';
    await p.click('[data-sact="close"]').catch(()=>{});
    await p.click('#btnExport'); r.sheet=(await p.textContent('#sheetBox')).replace(/\s+/g,' ').slice(0,140);
    await p.click('[data-sact="doExport"]'); await p.waitForSelector('.result-img',{timeout:60000});
    r.exported=await p.$eval('.result-img',i=>new Promise(res=>{const f=()=>res([i.naturalWidth,i.naturalHeight]);i.complete?f():i.onload=f;}));
    r.errs=errs; await ctx.close();
  }
  console.log(JSON.stringify(res,null,1)); await b.close();
})();
