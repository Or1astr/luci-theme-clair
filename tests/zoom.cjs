// SPDX-License-Identifier: Apache-2.0
// Exercise actual page zoom, including viewports between 850 and 851 CSS px.
// Every launch gets its own empty test profile and only the local LuCI lab.
'use strict';
const assert=require('node:assert/strict'), path=require('node:path'), fs=require('node:fs'), os=require('node:os');
const {chromium}=require('playwright');
const origin='http://127.0.0.1:8732';
const capture=process.argv.includes('--capture');
const out=path.resolve(__dirname,'../.work/zoom');
if(capture)fs.mkdirSync(out,{recursive:true});

async function check(zoom) {
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'clair-zoom-'));
    let ctx;
    try {
        // Chromium expresses the default zoom in steps of 1.2.
        fs.mkdirSync(path.join(tmp,'Default'));
        fs.writeFileSync(path.join(tmp,'Default/Preferences'),JSON.stringify({
            partition:{default_zoom_level:{x:Math.log(zoom)/Math.log(1.2)}}
        }));
        ctx=await chromium.launchPersistentContext(tmp,{
            channel:'chrome',viewport:{width:1366,height:818},locale:'zh-CN',
            colorScheme:'dark',ignoreDefaultArgs:['--hide-scrollbars'],args:['--disable-features=OverlayScrollbar']
        });
        const p=await ctx.newPage(),errors=[];
        p.setDefaultTimeout(7500);
        p.on('pageerror',e=>errors.push(e.message));
        await p.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
        await p.goto(origin+'/cgi-bin/luci/admin/system/system?catalog=1');
        await p.waitForSelector('.cl-time-band');
        await p.waitForLoadState('networkidle');
        assert(Math.abs(await p.evaluate(()=>devicePixelRatio)-zoom)<.01,'test profile zoom not active');
        const edge=Math.floor(850*zoom);
        const widths=[1366,edge+4,edge+1,edge,edge-1,edge+2,edge+1,Math.round(1200*zoom)];
        for (const width of widths) {
            await p.setViewportSize({width,height:752});
            // Verify the next painted layout, without waiting for a resize timeout.
            const state=await p.evaluate(async()=>{
                await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
                const root=document.documentElement;
                const work=document.querySelector('#cl-workspace').getBoundingClientRect();
                const side=document.querySelector('#cl-side').getBoundingClientRect();
                const backdrop=getComputedStyle(document.body,'::before');
                const frame=getComputedStyle(document.body,'::after');
                const mobile=matchMedia('(max-width:850px)').matches;
                return {mobile,top:work.top,gutter:work.left-side.right,
                    overflow:root.scrollWidth-root.clientWidth,
                    clipped:frame.maskImage!=='none',frost:backdrop.filter!=='none',
                    alpha:Number(backdrop.opacity),size:backdrop.backgroundSize};
            });
            const key=zoom+'× '+width+'px '+JSON.stringify(state);
            assert(state.overflow<=1,key);
            if(state.mobile) assert(state.top===0&&!state.clipped,key);
            else assert(state.clipped && state.gutter>=10 && state.top>=10 && state.frost &&
                state.alpha>0 && state.alpha<.12 && state.size==='cover',key);
            if(capture && width===edge+1)
                await p.screenshot({path:path.join(out,zoom+'-'+width+'.png'),animations:'disabled',caret:'hide'});
        }
        assert.deepEqual(errors,[]);
        console.log('PASS',Math.round(100*zoom)+'%',widths.length,'viewport changes');
    } finally {
        if(ctx) await ctx.close();
        fs.rmSync(tmp,{recursive:true,force:true});
    }
}
(async()=>{for(const zoom of [.8,.9,1,1.1,1.25,1.5,1.75,2])await check(zoom)})()
    .catch(e=>{console.error(e);process.exitCode=1});
