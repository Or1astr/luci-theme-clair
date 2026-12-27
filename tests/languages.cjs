/* SPDX-License-Identifier: Apache-2.0
 * Exercise real LuCI cbi.js lookups against actual LMO data. Optional
 * base-<language>.lmo files in .work/i18n are test inputs only. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),dir=path.join(root,'.work/i18n');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw=require('playwright'), lab='http://127.0.0.1:'+(process.env.CLAIR_PORT||8732);
const aliases={zh_Hans:'zh-cn',zh_Hant:'zh-tw',nb_NO:'no',pt_BR:'pt-br',bn_BD:'bn'};
const local=fs.readdirSync(path.join(root,'po')).filter(l=>l!=='templates'&&!l.includes('.'));
const languages=Array.from(new Set(['en',...local,...(fs.existsSync(dir)?fs.readdirSync(dir).filter(n=>/^base-.+\.lmo$/.test(n)).map(n=>n.slice(5,-4)):[])]));
const args=process.argv.slice(2);
const parse=locale=>{
 const out={};
 const po=fs.readFileSync(path.join(root,'po',locale,'clair.po'),'utf8');
 for(const match of po.matchAll(/^msgid (".*")\nmsgstr (".*")$/gm)) {
    const key=JSON.parse(match[1]); if(key)out[key]=JSON.parse(match[2]);
 }
 return out;
};
async function example(browser,engine,locale,width){
 const lang=aliases[locale]||locale, mobile=width<851;
 const pg=await browser.newPage({viewport:{width,height:834},locale:lang,colorScheme:mobile?'dark':'light',isMobile:mobile,hasTouch:mobile});
 const errors=[];
 pg.on('pageerror',e=>errors.push(e.message));
 await pg.route('**/*',r=>new URL(r.request().url()).origin===lab?r.continue():r.abort());
 pg.setDefaultTimeout(8000);
 try{
  for(const section of ['status/overview','system/system']){
   await pg.goto(lab+'/cgi-bin/luci/admin/'+section+'?catalog=1&lang='+lang);
   await pg.waitForSelector('.cl-menu-ready');
   await pg.waitForSelector(section==='status/overview'?'.cl-jack':'#cbi-system');
   const info=await pg.evaluate(({locale,dict})=>{
     const one=s=>document.querySelector(s);
     const __=window._;
     const misses=Object.keys(dict).filter(k=>__(k,'Clair')!==dict[k]);
     const html=document.documentElement;
     const names=['Status','Network','System','Search','Settings','Overview','Hostname','Model','Log out'];
     return {lang:html.lang,dir:html.dir,misses,base:names.filter(k=>__(k)!==k).length,
        menu:one('#cl-search').placeholder===__('Search'),
        selected:one('#topmenu a[aria-current]')?.textContent, title:one('#cl-title').textContent,
        spill:html.scrollWidth-html.clientWidth,
        count:Object.keys(window.TR||{}).length};
   },{locale,dict:local.includes(locale)?parse(locale):{}});
   assert.equal(info.lang,lang);
   assert.equal(info.dir,/^(ar|fa|he)$/.test(lang)?'rtl':'ltr');
   assert.deepEqual(info.misses,[]);
   assert.equal(info.menu,true);
   assert.equal(info.selected,info.title);
   assert(info.spill<=1,'overflow '+JSON.stringify(info));
   if(fs.existsSync(path.join(dir,'base-'+locale+'.lmo')))assert(info.count>5);
   if(mobile)await pg.tap('#cl-toggle');
   await pg.waitForSelector('#cl-nav a[aria-current]');
   if(mobile)await pg.locator('#cl-side').evaluate(el=>Promise.allSettled(el.getAnimations().map(a=>a.finished)));
   const fits=await pg.locator('#cl-side').evaluate(n=>{
      const r=n.getBoundingClientRect();return n.scrollWidth<=n.clientWidth+1&&r.left>=-1&&r.right<=innerWidth+1;
   });
   assert(fits,'drawer overflow');
   if (section==='status/overview') console.log(engine,width,lang,info.count,info.title);
  }
  assert.deepEqual(errors,[]);
 }finally{await pg.close()}
}
(async()=>{
 let failures=0,total=0;
 for(const engine of ['webkit','chromium']){
  const browser=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
  try {
   const cases=languages.filter(l=>!args.length||args.includes(l)).flatMap(l=>[360,1280].map(w=>[l,w]));
   for(let i=0;i<cases.length;i+=3)await Promise.all(cases.slice(i,i+3).map(async ([l,w])=>{
     total++;
     try{await example(browser,engine,l,w)}catch(e){failures++;console.error('FAIL',engine,l,w,e.message.slice(0,300))}
   }));
  }finally{await browser.close()}
 }
 console.log({total,failures});assert(total>0&&!failures);
})().catch(e=>{console.error(e);process.exitCode=1});
