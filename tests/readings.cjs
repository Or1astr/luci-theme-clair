// SPDX-License-Identifier: Apache-2.0
// Exercise only synthetic, local UI fragments. Compare origins, not just widths.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.work/v017/measure');
fs.mkdirSync(out,{recursive:true});process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw=require('playwright'),base='http://127.0.0.1:8743';
const pages={overview:'status/overview?field=1',net:'network/network',traffic:'status/betterdpi/traffic',ap:'status/ap-monitor',processes:'status/processes'};
async function run(name){
const b=await pw[name].launch(name==='chromium'?{channel:'chrome'}:{});
try{
for(const [key,route] of Object.entries(pages)){
const p=await b.newPage({viewport:{width:393,height:852},locale:'zh-CN',colorScheme:'dark',isMobile:true,hasTouch:true,reducedMotion:'reduce'});
const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(6600);
await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
try{
await p.goto(base+'/cgi-bin/luci/admin/'+route);
await p.waitForFunction(()=>window.L?.env.sessionid==='offline'&&document.querySelector('.cl-menu-ready')&&!document.querySelector('#view>.spinning'));
await p.waitForTimeout(440);await p.evaluate(()=>L.Poll.stop());
if(key==='net')await p.locator('.cl-net-toggle').first().tap();
await p.waitForTimeout(150);
for(const w of [393,320,768,1440]){
 const id=name+'-'+key+'-'+w;
 await p.setViewportSize({width:w,height:852});
 await p.emulateMedia({colorScheme:w===1440||w===320?'light':'dark'});
 await p.waitForTimeout(220);
 if(w===393)await p.screenshot({path:path.join(out,id+'.png'),animations:'disabled'});
 const res=await p.evaluate(async key=>{
 const q=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)];
 const text=(node,value)=>{
    const old=[...node.childNodes].filter(n=>n.nodeType===3||n.matches?.('.cl-thermals,.cl-elapsed,.cl-load-set,.cl-packets,.cl-ap-scalar,.cl-ap-clock'));
    if(old.length){old[0].replaceWith(document.createTextNode(value));old.slice(1).forEach(n=>n.remove())}
    else node.append(value);
 };
 const problems=[],logs=[];
 for(const big of [false,true,false]){
  const val=big?'1023.9 GiB':'1 B',time=big?'23h 59m 55s':'1h 2m 3s';
  if(key==='overview'){
   for(const n of all('.cl-total'))text(n,val);
   text(q('.cl-sensors'),big?'99.8 °C / 3600 MHz':'8.4 °C / 900 MHz');
   text(q('[data-cl-field=uptime] td:last-child'),time);
   text(q('[data-cl-field=load] td:last-child'),big?'10.04, 15.99, 12.31':'0.00, 0.04, 0.66');
   for(const n of all('.cl-up-times .cl-up-value,#status_leases [data-cl-lease-field=time]'))text(n,time);
   for(const n of all('.cbi-progressbar'))n.title=n.closest('[data-cl-section=network]')?(big?'135702 / 262144 (52%)':'9 / 262144 (0%)'):(big?'1023.95 MiB / 1.00 GiB (100%)':'1.20 KiB / 1.00 GiB (0%)');
  }else if(key==='net'){
   for(const n of all('[data-cl-net-field=uptime]'))text(n,time);
   for(const n of all('[data-cl-net-field=tx],[data-cl-net-field=rx]'))text(n,val+(big?' (12345678 个数据包)':' (2 个数据包)'));
  }else if(key==='traffic'){
   for(const n of all('.ns-stat-value,.ns-values strong'))n.textContent=val;
  }else if(key==='ap'){
   const first=q('.apm-number');first.firstChild.data=big?'128':'1';
   q('.apm-runtime').textContent=big?'19 天 23 小时':'1 天 1 小时';
  }else for(const n of all('[data-ci-percent]'))n.textContent=big?'100.0':'0';
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const selectors={overview:'.cl-total,.cl-direction,.cl-lease-toggle,.cl-device-table .tr > td:first-child,.cl-up-times strong,.cbi-progressbar > div',net:'[data-cl-net-field=uptime],[data-cl-net-field=rx] strong,[data-cl-net-field=tx] strong',traffic:'.ns-values small,.ns-stat-value,.ns-values > span',ap:'.apm-label,.apm-number,.apm-system-label',processes:'td[data-ci-percent]'};
  const entries=[];
  for(const n of all(selectors[key])){
   const r=n.getBoundingClientRect();if(!r.width||n.closest('details:not([open])')||r.width<=1&&getComputedStyle(n).clipPath==='inset(50%)')continue;
   entries.push([n.className,r.x,r.y]);
   if(r.x<-.5||r.right>innerWidth+.8||n.clientWidth>0&&n.scrollWidth>n.clientWidth+2)problems.push(['overflow',n.className,n.clientWidth,n.scrollWidth,r.x,r.right]);
   if(n.matches('.cl-total')&&n.nextElementSibling?.nextElementSibling?.matches('.cl-total')&&n.nextElementSibling.nextElementSibling.getBoundingClientRect().top===r.top&&r.right>n.nextElementSibling.nextElementSibling.getBoundingClientRect().x+.5)problems.push(['overlap',n.textContent]);
  }
  if(key==='overview'){
    const columns=new Set(all('.ifacebox[data-cl-link]').map(el=>{const [a,b]=el.querySelectorAll('.cl-total');return Math.abs(a.getBoundingClientRect().top-b.getBoundingClientRect().top)<2}));
    if(columns.size>1)problems.push('inconsistent port layouts');
    if(!q('.cl-total').matches('[data-direction="tx"]')||q('.cl-total').lastChild.data!==val)
      problems.push(['value lost',q('.cl-total').textContent]);
    for(const n of all('.cl-total')){
      const range=document.createRange(),t=n.lastChild;
      range.selectNodeContents(t);
      const r=range.getBoundingClientRect(),column=n.getBoundingClientRect();
      entries.push(['port value',r.left,r.top]);
      if(r.height>23 || r.right>column.right+1 || Math.abs(r.left-column.left)>1)problems.push(['split port',r.width,r.height,column.width]);
      const i=t.data.indexOf(' ');range.setStart(t,i);range.setEnd(t,i+1);
      if(range.getBoundingClientRect().width>6)problems.push('padded spaces');
    }
    if(getComputedStyle(q('[data-cl-section=network] .cbi-progressbar'),'::before').content==='none' ||
       all('.cl-ram .cl-cap-axis').length!==1 || all('.cl-volumes .cl-cap-axis').length!==all('.cl-volumes .tr').length)problems.push('meter hidden');
    if(q('[data-cl-field=uptime] td:last-child').textContent!==time||!q('.cl-sensors'))problems.push('missing');
  }
  if(!entries.length||document.documentElement.scrollWidth>innerWidth+1)problems.push(['page',document.documentElement.scrollWidth]);
  logs.push(entries);
 }
 const prev=logs[0];
 for(const sample of logs.slice(1)){
 if(prev.length!==sample.length)problems.push(['count',prev.length,sample.length]);
 sample.forEach((a,i)=>{if(prev[i]&&Math.abs(a[1]-prev[i][1])>1)problems.push(['drift',i,prev[i],a]);
 if(key==='overview'&&prev[i]&&a[0]==='cl-direction'&&Math.abs(a[2]-prev[i][2])>1)problems.push(['row shift',i,prev[i],a]);});
 }
 return {problems,logs};
 },key);
 fs.writeFileSync(path.join(out,id+'.json'),JSON.stringify(res));
 if(res.problems.length){errors.push([w,res.problems.slice(0,2)]);await p.screenshot({path:path.join(out,id+'-failure.png'),animations:'disabled',fullPage:true})}
}
}catch(e){errors.push(e.message.slice(0,145))}
finally{await p.close()}
if(errors.length){console.log('FAIL',name,key,JSON.stringify(errors).slice(0,550));process.exitCode=1}else console.log('PASS',name,key);
}
}finally{await b.close()}
}
Promise.all(['webkit','chromium'].map(run)).catch(e=>{console.error(e);process.exitCode=1});
