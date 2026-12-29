/* Run the closed LuCI lab suites sequentially to keep mobile animation
 * timing independent of other Chromium/WebKit sessions. */
'use strict';
const fs=require('node:fs'), path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.join(root,'.work/v015/regression');
const args=process.argv.slice(2),offline=args.includes('--file');
const defaults=offline?['preview','preview --phone','forms --file','inspect --file review/Clair.html',
    'leases --file review/Clair-0.1.5.html','continuity --file','samples','gallery']:[
    'motion','recovery','interaction','addon','language-setting','languages','network','tools','inspect','switches','contrast','focus','corners','zoom',
    'overview-layout','cpu-details','capacity','port-counts','mobile-header','action-width','tab-stability','device-icons','argon','zones-align','zones-align --catalog',
    'optics','material','wallpaper','ports','rates','rates-navigation','desktop-frame','desktop-navigation','scroll','reload','apply','command-dialogs','status-refresh','plugins','tables','leases','uplinks','forms','panels','continuity'];
if (!offline && (args.includes('stats-layout') ||
    (fs.existsSync(path.join(root,'.work/audit/static/resources/view/statistics/graphs.js')) &&
     fs.existsSync(path.join(root,'.work/plugin-check/statistics.zh.json'))))) defaults.push('stats-layout');
const selected=defaults.filter(s=>!args.some(a=>!a.startsWith('-'))||args.includes(s.split(' ')[0]));
if(!selected.length)throw new Error('No matching suite');
fs.mkdirSync(out,{recursive:true});
const summary=[];
for(const cmd of selected){
  const [name,...opts]=cmd.split(' ');
  const variant=opts.find(o=>o==='--phone'||o==='--catalog');
  const key=(offline?'offline-':'lab-')+name+(variant?variant.slice(1):'');
  const log=path.join(out,key+'.log');
  const fd=fs.openSync(log,'w');
  const started=Date.now();
  const proc=spawnSync(process.execPath,[path.join(__dirname,name+'.cjs'),...opts],{cwd:root,stdio:['ignore',fd,fd],timeout:420000});
  fs.closeSync(fd);
  const elapsed=+((Date.now()-started)/1000).toFixed(1);
  const ok=proc.status===0;
  summary.push({key,ok,elapsed});
  console.log(ok?'PASS':'FAIL',cmd,elapsed+'s');
  if(!ok){console.error(proc.error||fs.readFileSync(log,'utf8').slice(-570));process.exitCode=1}
  fs.writeFileSync(path.join(out,key+'.json'),JSON.stringify(summary.at(-1),null,2));
}
console.log(summary.filter(s=>s.ok).length+'/'+summary.length+' suites passed');
