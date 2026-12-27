// SPDX-License-Identifier: Apache-2.0
// Alternate readings in the isolated LuCI shell. Measure the actual glyphs,
// not just the bounding box of the cell in which they happen to be painted.
'use strict';
const path = require('node:path'), fs = require('node:fs'), assert = require('node:assert/strict');
const root = path.resolve(__dirname,'..'), out = path.join(root,'.work/live-values');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.join(root,'.work/browsers');
const pw = require('playwright'), origin = 'http://127.0.0.1:8743';
const args = process.argv.slice(2), capture = args.includes('--capture');
if (capture) fs.mkdirSync(out,{recursive:true});
const pages = {
    bandwidth:['status/realtime/bandwidth','.ci-metrics'],
    load:['status/realtime/load','.ci-metrics'],
    connections:['status/realtime/connections','.ci-metrics'],
    tailscale:['services/tailscale','.cl-tail-peer'],
    openclash:['services/openclash/client','.oc #upload_']
};

function prepare(name) {
    if (name === 'openclash') {
        const text = document.createTreeWalker(document.querySelector('#view .oc'),NodeFilter.SHOW_TEXT);
        while (text.nextNode()) {
            const n=text.currentNode;
            if (n.data.includes('{{')) n.data=n.data.replace(/\{\{(.*?)\}\}/g,(_,key)=>window._(key));
        }
    }
    const live = [...document.querySelectorAll('.ci-metrics')].find(n=>n.offsetWidth);
    if (name === 'load') {
        // The fixture has no radio. Use the native six-cell shape to cover
        // both negative dBm readings and changing wireless bit rates.
        for (const track of ['rate','rssi']) {
            const row = live.rows[0].cloneNode(true);
            row.dataset.ciTrack = track;
            row.querySelector('strong').textContent = track;
            for (const td of row.querySelectorAll('[id]')) td.removeAttribute('id');
            live.rows[0].parentElement.append(row);
        }
    }
    window.samples = [];
    function add(cell, values) { window.samples.push({cell,values}); }
    if (live) {
        for (const row of live.rows) {
            for (const index of [1,3,5]) {
                const values = row.dataset.ciTrack==='rssi' ? ['-8 dBm','-100 dBm','-42 dBm'] :
                    row.dataset.ciTrack==='rate' ? ['0 Mbit/s','1300 Mbit/s','18 Mbit/s'] :
                    name==='bandwidth' ? ['0 bit/s\n(0 B/s)','1023.92 Mbit/s\n(127.99 MB/s)','18.44 Gbit/s\n(2.3 GB/s)'] :
                    name==='connections' ? ['1','1048576','123'] : ['0.00','123.19','3.81'];
                add(row.cells[index],values);
            }
        }
    } else if (name==='tailscale') {
        for (const row of document.querySelectorAll('.cl-tail-peer')) {
            add(row.cells[5],['0 KB','999.99 GB','999 Bytes']);
            add(row.cells[6],['1 MB','999 Bytes','876.32 TB']);
            add(row.cells[7],['1 天前','23 小时前','59 分钟前']);
        }
    } else {
        for (const el of document.querySelectorAll('.oc .stat-item .stat-value')) {
            add(el, el.id==='connect_t' ? ['1','1048576','123'] :
                /^(cpu_t|load_a)$/.test(el.id) ? ['0 %','100.00 %','8.1 %'] :
                /^(upload_|download_)$/.test(el.id) ? ['0 B/S','1023.9 MB/S','8.1 GB/S'] :
                    ['0 B','1023.9 MB','2.3 GB']);
        }
    }
    return window.samples.length;
}

async function measure(index) {
    const range = document.createRange();
    function point(node,i) {
        range.setStart(node,i);
        range.setEnd(node,i+1);
        const r = range.getBoundingClientRect();
        return [r.left,r.top];
    }
    for (const item of window.samples) {
        const {cell,values} = item;
        const parts = values[index].split('\n');
        if (cell.matches('.stat-value')) {
            const font = document.createElement('font');
            font.style.color = 'var(--success-color)';
            font.textContent = parts[0];
            cell.replaceChildren(font);
        } else if (parts.length===2) {
            cell.replaceChildren(parts[0],document.createElement('br'),parts[1]);
        } else {
            if (cell.firstChild?.nodeType!==Node.TEXT_NODE) throw Error('Native measurement node replaced');
            cell.firstChild.data = parts[0];
        }
        item.nodes = parts.length===2 ? [cell.firstChild,cell.lastChild] :
            [cell.matches('.stat-value') ? cell.firstChild.firstChild : cell.firstChild];
    }
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    const points=[], bad=[];
    for (const {cell,nodes,values} of window.samples) {
        const box = cell.getBoundingClientRect(), id = cell.id || cell.className || cell.cellIndex;
        if (!box.width || cell.scrollWidth>cell.clientWidth+2)
            bad.push(['overflow',id,values[index],cell.scrollWidth,cell.clientWidth]);
        if (cell.textContent!==values[index].replace('\n','') || nodes.some(n=>!n.isConnected || !cell.contains(n)))
            bad.push(['changed source',id,cell.textContent]);
        const first = getComputedStyle(cell,'::before');
        if (/↑|↓/.test(first.content)) points.push([id+' arrow',box.left+parseFloat(first.left),box.top]);
        for (const node of nodes) {
            const start = node.data.search(/\d/), unit = node.data.indexOf(' ')+1;
            // Use the sign as the start for negative numbers.
            points.push([id+' value',...point(node,node.data[0]==='-'?0:start)]);
            if (unit) {
                const [ux,uy]=point(node,unit);
                range.setStart(node,unit-2);range.setEnd(node,unit-1);
                const lastDigit=range.getBoundingClientRect();
                if(Math.abs(uy-lastDigit.top)>1||ux-lastDigit.right>7)
                    bad.push(['detached unit',id,node.data,ux-lastDigit.right,uy-lastDigit.top]);
            }
            range.selectNodeContents(node);
            for (const rect of range.getClientRects()) {
                if (rect.width>1 && (rect.right>box.right+2 || rect.left<box.left-2))
                    bad.push(['outside',id,node.data,rect.left,rect.right,box.left,box.right]);
            }
        }
    }
    if (document.documentElement.scrollWidth>innerWidth+1) bad.push('page overflow');
    return {points,bad,scroll:scrollY};
}

async function check(browser,engine,name) {
    const [route,selector] = pages[name], errors = [];
    const ctx = await browser.newContext({viewport:{width:393,height:852},locale:'zh-CN',
        colorScheme:'dark',isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
    await ctx.addInitScript(()=>localStorage.setItem('tailscale_derp_map_cache',
        JSON.stringify({data:{hkg:'Hong Kong'},timestamp:Date.now()})));
    await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin ? r.continue() : r.abort());
    try {
        const p = await ctx.newPage();
        p.on('pageerror',err=>errors.push(err.message));
        p.setDefaultTimeout(7000);
        await p.goto(origin+'/cgi-bin/luci/admin/'+route);
        await p.waitForSelector('.cl-menu-ready');
        await p.waitForSelector(selector);
        assert.equal(await p.evaluate(()=>L.env.sessionid),'offline');
        await p.evaluate(()=>L.Poll.stop());
        await p.waitForTimeout(170);
        const count = await p.evaluate(prepare,name);
        assert(count>=6);
        for (const w of args.includes('--quick')?[320,393]:[320,393,768,1440]) {
            await p.setViewportSize({width:w,height:w===320?680:900});
            await p.waitForTimeout(95);
            const key = [engine,name,w].join('-');
            const first = p.locator(selector+':visible').first();
            await first.evaluate(async el=>{
                // A mobile WebKit resize can complete its viewport scroll
                // after the first paint. Start with the target at rest.
                el.scrollIntoView({block:'center',behavior:'instant'});
                await document.fonts.ready;
                let top,stable=0;
                for (let i=0;i<42 && stable<6;i++) {
                    await new Promise(done=>requestAnimationFrame(done));
                    const next=el.getBoundingClientRect().top;
                    stable=top===next?stable+1:0;
                    top=next;
                }
            });
            let baseline;
            for (const i of [0,1,2,0]) {
                const {points,bad,scroll} = await p.evaluate(measure,i);
                if (capture && (!baseline || i)) await p.screenshot({path:path.join(out,key+'-'+i+'.png'),animations:'disabled'});
                for (const reason of bad) errors.push([key,i,reason]);
                if (!baseline) baseline={points,scroll};
                points.forEach(([id,x,y],j)=>{
                    const [,x0,y0]=baseline.points[j];
                    if (!Number.isFinite(x) || Math.abs(x-x0)>1 || Math.abs(y-y0)>1)
                        errors.push([key,i,id,x0,x,y0,y,'scroll',baseline.scroll,scroll]);
                });
            }
        }
        if (errors.length) throw Error(JSON.stringify(errors.slice(0,8)));
        console.log('PASS',engine,name,count,'live cells, original text, fixed origins and natural unit spacing');
    } finally { await ctx.close(); }
}
(async()=>{
    const engines=['webkit','chromium'].filter(id=>args.includes(id));
    const routes=Object.keys(pages).filter(id=>args.includes(id));
    for (const engine of engines.length ? engines : ['webkit','chromium']) {
        const browser=await pw[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
        try {
            for(const name of routes.length ? routes : Object.keys(pages)) {
                try { await check(browser,engine,name); }
                catch(err) { console.error('FAIL',engine,name,err.message); process.exitCode=1; }
            }
        } finally { await browser.close(); }
    }
})().catch(err=>{console.error(err);process.exitCode=1;});
