/* Record the standalone HTML only, using real pointer events. The soft
 * touch marker belongs to this recording, not the packaged theme. */
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process');
const retina=process.argv.includes('--retina'),factor=retina?3:1;
const root=path.resolve(__dirname,'..'),out=path.join(root,retina?'.work/v015/retina':'.work/v015/movie');
fs.mkdirSync(out,{recursive:true});
const pw=require('playwright'),sharp=require('sharp');
const file=pathToFileURL(path.join(root,'review/Clair-0.1.5.html')).href;
(async()=>{
 const browser=await pw.chromium.launch({channel:'chrome',headless:true});
 const shots=[],marks=[],errors=[];
 try{
 const ctx=await browser.newContext({viewport:{width:396*factor,height:858*factor},deviceScaleFactor:retina?1:3,locale:'zh-CN',colorScheme:'dark',hasTouch:true,isMobile:!retina,serviceWorkers:'block'});
 const origin='http://127.0.0.1:18774';
 await ctx.route('**/*',r=>{
   const url=r.request().url();
   if(url===file||url.startsWith('data:'))return r.continue();
   // A larger drawing surface renders the HTML and SVG text at native
   // capture resolution. The frame's responsive viewport stays 396px.
   if(retina&&url===origin+'/stage')return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><style>*{margin:0;border:0}body{overflow:hidden}iframe{display:block;width:396px;height:858px;transform:scale(3);transform-origin:top left}</style><iframe src="/sample"></iframe>'});
   if(retina&&url===origin+'/sample')return r.fulfill({path:path.join(root,'review/Clair-0.1.5.html'),contentType:'text/html; charset=utf-8'});
   if(url.endsWith('/favicon.ico'))return r.fulfill({status:204});
   errors.push('External resource');return r.abort();
 });
 const p=await ctx.newPage();
 p.setDefaultTimeout(4500);
 p.on('pageerror',e=>errors.push(e.message));
 const cdp=await ctx.newCDPSession(p);
 const wait=(n)=>p.waitForTimeout(n);
 await p.goto(retina?origin+'/stage':file);
 const ui=retina?p.frames()[1]:p.mainFrame();
 const q=s=>ui.locator(s).first();
 await q('.cl-optical-edge[data-ready]').waitFor();
 await wait(430);
 await ui.evaluate(()=>{
   const dot=document.createElement('div');dot.setAttribute('aria-hidden','true');
   Object.assign(dot.style,{position:'fixed',pointerEvents:'none',width:'30px',height:'30px',opacity:0,zIndex:2147483600,borderRadius:'50%',background:'rgba(214,242,255,.24)',border:'1.3px solid rgba(255,255,255,.89)',boxShadow:'0 1px 5px #152b5f45, 0 0 1px #00489675'});
   document.documentElement.append(dot);
   addEventListener('pointerdown',e=>{
     dot.style.left=(e.clientX-15)+'px';dot.style.top=(e.clientY-15)+'px';
     dot.animate([{opacity:.18,scale:.68},{opacity:.96,scale:1,offset:.28},{opacity:.7,scale:1.08,offset:.54},{opacity:0,scale:1.43}],{duration:390,easing:'ease-out'});
   },true);
 });
 cdp.on('Page.screencastFrame',e=>{
   const number=shots.length,filename='frame-'+String(number).padStart(5,'0')+'.jpg';
   const time=e.metadata.timestamp;
   shots.push({filename,time});fs.writeFileSync(path.join(out,filename),Buffer.from(e.data,'base64'));
   cdp.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{});
 });
 await cdp.send('Page.startScreencast',{format:'jpeg',quality:95,maxWidth:1188,maxHeight:2574,everyNthFrame:1});
 const mark=name=>marks.push([name,Date.now()/1000,shots.length]);
 async function tap(s,t=670){
    const el=q(s);await el.waitFor({state:'visible'});
    const b=await el.boundingBox();
    if(b.y<1||b.y+b.height>857*factor){await el.scrollIntoViewIfNeeded();await wait(130);}
    const b2=await el.boundingBox();
    const x=b2.x+b2.width/2,y=b2.y+b2.height/2;
    assert(await el.evaluate((n,point)=>n.contains(document.elementFromPoint(...point)),[x/factor,y/factor]),s+' obscured');
    mark(s);
    await p.touchscreen.tap(x,y);await wait(t);
 }
 async function scroll(selector){
    mark('scroll '+selector);
    await q(selector).evaluate(el=>{const box=el.getBoundingClientRect(),head=document.getElementById('cl-bar');scrollTo({top:scrollY+box.top-head.clientHeight-4,behavior:'smooth'})});
    await wait(1360);
 }
 try {
   await wait(820);
   await tap('.cl-credentials label:first-child',560);
   await tap('.cl-credentials label:last-child',640);
   await tap('.cl-submit',970);
   await scroll('[data-cl-section=network]');
   await tap('.cl-up-stat > summary',1070);await tap('.cl-up-stat > summary',620);
   await scroll('#view .cbi-section:has(#status_leases)');
   const toggle='#status_leases tr[data-cl-lease]:nth-child(3) .cl-lease-toggle';
   await tap(toggle,1140);await tap(toggle,640);
   await tap('#cl-toggle',580);await tap('#topmenu .cl-group:has(.cl-services)',500);
   await tap('#topmenu a[data-go="tailscale"]',1740);
   await tap('#cl-toggle',510);await tap('#topmenu .cl-group:has(.cl-system)',520);
   await tap('#topmenu a[data-go=settings]',900);
   await tap('.cl-sync > summary',640);await tap('.cl-sync > summary',490);
   await tap('li[data-tab=timesync] a',780);
   const sw='[data-widget-id$="cfg001.enable_server"]';
   await tap(sw,710);await tap(sw,690);
   await tap('li[data-tab=general] a',640);
   await tap('#cl-toggle',530);await tap('#topmenu .cl-group:has(.cl-network)',590);
   await tap('#topmenu a[data-go=interfaces]',790);
   await tap('#cbi-network-lan .cl-net-toggle',850);await tap('#cbi-network-lan .cl-net-toggle',500);
   await tap('#cbi-network-lan .cbi-button-edit',930);await tap('.cl-sheet > .button-row > button:first-child',850);
   await cdp.send('Page.stopScreencast');
   assert.deepEqual(errors,[]);
 } catch(e) {
    await p.screenshot({path:path.join(out,'failure.png'),scale:'css'});console.error('Last action',marks.slice(-1));throw e;
 }
 }finally{await browser.close()}
 const meta=await sharp(path.join(out,shots[0].filename)).metadata();
 console.log('Recorded',shots.length,'frames at',meta.width,meta.height);
 const first=shots[0].time;
 const end=marks.at(-1)[1]+.86;
 fs.writeFileSync(path.join(out,'events.json'),JSON.stringify(marks.map(([name,t,i])=>[name,+(t-first).toFixed(3),i]),null,1));
 const input=shots.map((s,i)=>"file '"+s.filename+"'\nduration "+Math.max(1/120,(shots[i+1]?.time||end)-s.time).toFixed(4)+'\n').join('')+"file '"+shots.at(-1).filename+"'\n";
 fs.writeFileSync(path.join(out,'frames.txt'),input);
 const ff=process.env.FFMPEG||'ffmpeg';
 assert.equal(meta.width,396*factor);
 execFileSync(ff,['-v','error','-y','-f','concat','-safe','1','-i','frames.txt','-vf','fps=60,scale=trunc(iw/2)*2:trunc(ih/2)*2:out_range=tv,format=yuv420p','-an','-c:v','libx264','-threads','4','-preset','fast','-crf','16','-movflags','+faststart',path.join(root,retina?'review/Clair-motion-hd.mp4':'review/Clair-interaction.mp4')],{cwd:out});
 console.log('Saved',path.join(root,retina?'review/Clair-motion-hd.mp4':'review/Clair-interaction.mp4'));
})().catch(e=>{console.error(e);process.exitCode=1;});
