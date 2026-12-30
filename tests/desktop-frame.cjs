// SPDX-License-Identifier: Apache-2.0
// Keep the wallpaper download pending while checking the first desktop
// paint. No request may leave the local LuCI fixture.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.work/v0114/frames');
fs.mkdirSync(out,{recursive:true});
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
// Explicitly capture the frame before document load (the main WebP is blocked).
process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY="1";
const pw=require('playwright'),sharp=require('sharp');
const origin='http://127.0.0.1:8732';
async function run(engine) {
 const b=await pw[engine].launch(engine==='chromium'?{channel:'chrome',ignoreDefaultArgs:['--hide-scrollbars'],args:['--disable-features=OverlayScrollbar']}:{});
 try{
  for (const mode of ['light','dark']){
   const width=1440,height=900;
   const ctx=await b.newContext({viewport:{width,height},deviceScaleFactor:1,locale:'zh-CN',colorScheme:mode});
   const p=await ctx.newPage(),errors=[];
   p.setDefaultTimeout(9000);p.on('pageerror',e=>errors.push(e.message));
   let unblock,delayed=0;
   const start=performance.now();
   const block=new Promise(r=>{unblock=r});
   await ctx.route('**/*',async r=>{
      const req=r.request(),url=new URL(req.url());
      if(url.origin!==origin)return r.abort();
      if(/\/optics.*\.webp$/.test(url.pathname)) { delayed++;await block; }
      if(req.method()==='POST' && url.pathname.startsWith('/ubus')) {
         const calls=[].concat(req.postDataJSON());
         if(calls.some(q=>q.params?.[2]==='getRealtimeStats')) errors.push('Unexpected luci-bwc request');
         const reads=calls.filter(({params:a})=>a?.[2]==='getNetworkDevices' ||
            (a?.[1]==='network.device' && a[2]==='status' && a[3]?.name==='eth0'));
         if(reads.length){
            const res=await r.fetch({maxRedirects:0}),data=await res.json();
            const seconds=(performance.now()-start)/1000;
            const bytes={tx_bytes:Math.round(37.88*1024**3+1336934*seconds),
                         rx_bytes:Math.round(62.97*1024**3+5242880*seconds)};
            for(const {id,params} of reads){
               const reply=[].concat(data).find(d=>d.id===id).result[1];
               // Leave the native status metadata (including PSE) intact.
               Object.assign(params[2]==='getNetworkDevices'?reply.eth0.stats:reply.statistics,bytes);
            }
            return r.fulfill({response:res,json:data});
         }
      }
      return r.continue();
   });
   const name=engine+'-'+mode;
   let header;
   const shot=async key=>{
       const bytes=await p.screenshot({path:path.join(out,name+'-'+key+'.png'),animations:'disabled',caret:'hide'});
       const {data,info}=await sharp(bytes).removeAlpha().raw().toBuffer({resolveWithObject:true});
       const left=await p.locator('#cl-workspace').evaluate(n=>Math.round(n.getBoundingClientRect().left));
       const pixels=[];
       for(let x=5;x<info.width-25;x+=4)
           for(const y of [4,9,info.height-7])pixels.push(...data.subarray((y*info.width+x)*3,(y*info.width+x)*3+3));
       for(let x=left+2;x<=left+8;x+=2)for(let y=16;y<22;y++)pixels.push(...data.subarray(3*(y*info.width+x),3*(y*info.width+x+1)));
       // Between title and actions, the toolbar should transmit exactly
       // the same wallpaper, even when a row of text scrolls behind it.
       const area=[];
       for(let x=left+224;x<info.width-200;x+=4)for(let y=26;y<78;y+=3)
           area.push(...data.subarray(3*(y*info.width+x),3*(y*info.width+x+1)));
       if(key==='overview')header=area;
       if(key.startsWith('scroll-'))assert(diff(area,header)<1, name+' toolbar bleed on '+key);
       return pixels;
   };
   const diff=(x,y)=>x.reduce((sum,c,i)=>sum+Math.abs(c-y[i]),0)/x.length;
   const waitForRates=async()=>{
      await p.locator('.cl-rate-plot').first().waitFor();
      // The first two samples produce horizontal paths with no bounding
      // box height. Verify the painted chart and both lengths instead.
      await p.waitForFunction(()=>{
         const lines=[...document.querySelectorAll('.cl-rate-line[d]')];
         return lines.length===2 && lines.every(line=>line.getTotalLength()>0) &&
            document.querySelectorAll('.cl-rate-value small:not(:empty)').length===2;
      });
      assert.equal(await p.locator('.cl-rate-toggle > .cl-rate-source').textContent(),'eth0');
      assert.equal(await p.locator('.cl-rates').getAttribute('title'),'WAN · eth0');
   };
   const url=origin+'/cgi-bin/luci/admin/status/overview?field=1';
   await p.goto(url,{waitUntil:'domcontentloaded'});
   try{
      await p.waitForSelector('#cl-side > .cl-backdrop',{timeout:3000});
      await waitForRates();
      assert(delayed>0,'test must delay a wallpaper');
      const early=await shot('waiting');
      assert(Math.max(...early)-Math.min(...early)>42,'blank frame');
      const warm=p.waitForResponse(r=>/optics.*\.webp$/.test(r.url()));
      unblock();await warm;await p.waitForTimeout(400);
      const loaded=await shot('overview'),first=diff(early,loaded);
      assert(first<20,'preview differs too much: '+first);
      for(const y of [12,172,580,1800,0]){
         await p.evaluate(y=>scrollTo(0,y),y);await p.waitForTimeout(120);
         const moved=await shot('scroll-'+y);
         assert(diff(loaded,moved)<1.8,'wallpaper shifted: '+diff(loaded,moved));
      }
      await p.reload();await waitForRates();
      const reload=diff(loaded,await shot('reload'));
      assert(reload<1.8,'reloaded frame '+reload);
      for(const w of [320,390,768,820,850,851,960,1024,1100,1194,1200,1280,1366,1440,1680,1920]){
         await p.setViewportSize({width:w,height:w===851?980:860});await p.waitForTimeout(140);
         const issues=await p.evaluate(()=>{
            const bad=[];
            const box=n=>n.getBoundingClientRect();
            const rail=document.querySelector('#cl-side > .cl-backdrop');
            const paper=getComputedStyle(document.body,'::before');
            if(!matchMedia('(max-width:850px)').matches){
               const shell=box(document.getElementById('cl-workspace')), pane=box(rail);
               if(!pane.width || pane.right>=shell.left || shell.top<=0 ||
                   getComputedStyle(rail).pointerEvents!=='none')bad.push('workspace frame');
               if(paper.backgroundSize!=='cover'||paper.filter==='none'||+paper.opacity<=0||+paper.opacity>.12)
                   bad.push('unprotected wallpaper');
            }else if(rail.getClientRects().length)bad.push('desktop glass on mobile');
            for(const selector of ['.cl-rate-body','.cl-device-table','.cl-ram','.cl-volumes','.cl-port-list','.cl-up-group']){
               const pane=document.querySelector(selector);
               if(!pane){bad.push(['missing pane',selector]);continue;}
               const style=getComputedStyle(pane);
               if(!/^rgba\(.+, 0\.\d+\)$/.test(style.backgroundColor) ||
                   !(style.backdropFilter||style.webkitBackdropFilter)?.includes('blur('))bad.push(['missing glass',selector]);
               const rim=getComputedStyle(pane,'::after');
               if(rim.pointerEvents!=='none'||rim.maskImage==='none'||!rim.backgroundImage.includes('gradient')||
                  rim.borderTopLeftRadius!==style.borderTopLeftRadius||parseFloat(rim.paddingTop)<1)
                  bad.push(['glass edge',selector]);
            }
            for(const n of document.querySelectorAll('.cl-rate,.cl-rate-source,.cl-rate-total bdi,.cl-total,.cl-device-table .td:last-child,.cl-speed,.cl-rate-value')) {
               if(n.scrollWidth>n.clientWidth+2&&n.clientWidth>0) bad.push(['text',n.className,n.innerText]);
            }
            if (document.documentElement.scrollWidth>innerWidth+1)bad.push('overflow');
            const rows=[...document.querySelectorAll('.cl-device-table .tr')].map(box);
            for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
               const a=rows[i],b=rows[j];
               if(Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2 && Math.min(a.right,b.right)-Math.max(a.left,b.left)>2)bad.push(['overlap',i,j]);
            }
            if(innerWidth>=1024)for(const n of document.querySelectorAll('[data-cl-field="architecture"],[data-cl-field="platform"],[data-cl-field="kernel"]')){
                if(box(n.lastElementChild).left-box(n.firstElementChild).left>145)bad.push('wide label');
                if(box(n.firstElementChild).height>32)bad.push('wrapped short label');
            }
            return bad;
         });
         assert.deepEqual(issues,[],name+' '+w+' '+JSON.stringify(issues));
         if([390,1024,1280,1920].includes(w))await p.screenshot({path:path.join(out,name+'-'+w+'.png'),animations:'disabled'});
      }
      assert.deepEqual(errors,[]);console.log('PASS',name,'preview mean delta',first.toFixed(2),'reload',reload.toFixed(2));
   }finally{unblock();await ctx.close()}
  }
 }finally{await b.close()}
}
(async()=>{for(const engine of ['webkit','chromium'])await run(engine)})().catch(e=>{console.error(e);process.exitCode=1})
