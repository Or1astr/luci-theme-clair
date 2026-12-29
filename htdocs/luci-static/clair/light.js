/* SPDX-License-Identifier: Apache-2.0
 * The edge samples only the displayed backdrop, never page content. Paint on
 * resize or appearance changes, not on the router's status refresh loop. */
(() => {
    'use strict';

    const root = document.documentElement;
    const opaque = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
    const desktop = matchMedia('(min-width: 851px)');
    const targets = '.cl-auth .cl-login, .cl-app #cl-side';
    let panel, pane, strip, art, observer, resizeFrame, resizeTimer, photo;
    const frames = new WeakMap();
    const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi,n));

    // A bad wallpaper must never hide the sign-in form. Keep the local
    // image visible until a replacement has loaded and decoded.
    function choosePhoto() {
        const config=document.querySelector('body.cl-auth #cl-wallpaper');
        if (!config || opaque.matches || photo || config.dataset.started) return;
        config.dataset.started='1';
        const {online,folder,photo:file}=config.dataset;
        const sources=[];
        if (online && /^https:\/\/(?:www\.bing\.com\/th\?|images\.unsplash\.com\/|w\.wallhaven\.cc\/)/.test(online))
            sources.push(online);
        if (file && /^(?:clair|argon)$/.test(folder) && /^[^.\/\\][^\/\\]*\.(?:jpe?g|png|webp|avif)$/i.test(file))
            sources.push('/luci-static/'+folder+'/background/'+encodeURIComponent(file));
        function next(){
            if(!sources.length || !config.isConnected)return;
            const image=new Image();
            image.alt='';
            image.className='cl-wallpaper';
            image.setAttribute('aria-hidden','true');
            image.referrerPolicy='no-referrer';
            image.crossOrigin='anonymous';
            image.decoding='async';
            let done=false;
            const fail=()=>{
                if(done)return;
                done=true; clearTimeout(timeout);
                image.removeAttribute('src');
                next();
            };
            const timeout=setTimeout(fail,12000);
            image.onerror=fail;
            image.onload=async()=>{
                try { if(image.decode)await image.decode(); } catch { fail();return; }
                if(done || !config.isConnected)return;
                if(!image.naturalWidth || !image.naturalHeight){fail();return;}
                done=true;clearTimeout(timeout);
                // Keep the existing frosted surface above the new one while
                // the photo fades in. The labels never sit on raw pixels.
                const old=panel?.querySelector(':scope > canvas.cl-optical-edge[data-ready]');
                if (old?.animate && !opaque.matches && matchMedia('(prefers-reduced-motion:no-preference)').matches) {
                    old.classList.replace('cl-optical-edge','cl-previous-art');
                    old.removeAttribute('data-ready');
                    const fade=old.animate([{opacity:1},{opacity:0}],{duration:420,easing:'ease-out'});
                    fade.finished.then(()=>old.remove(),()=>old.remove());
                }
                photo=image;
                document.body.prepend(image);
                document.body.classList.add('cl-photo');
                draw();
            };
            image.src=sources.shift();
        }
        next();
    }

    function backdrop() {
        const style = getComputedStyle(document.body,'::before');
        // The diffuse rail uses the embedded first-paint image. Decoding
        // the larger wallpaper must not repaint it mid-navigation.
        const preview = panel?.id==='cl-side' && style.getPropertyValue('--cl-start').trim();
        const match = /^url\(["']?([^"']+)["']?\)(?:,|$)/.exec(preview || style.backgroundImage);
        if (!match) return '';
        const url = new URL(match[1],document.baseURI);
        if (url.protocol==='data:' && /^data:image\/webp[;,]/i.test(url.href)) return url.href;
        if (url.origin===location.origin && /\/optics(?:-dark)?(?:-portrait)?(?:-hd)?\.webp$/.test(url.pathname)) return url.href;
        return '';
    }

    // A small separable Gaussian keeps glass readable on browsers that
    // flatten nested backdrop filters. Photos must also allow canvas access.
    function frost(source,side,dark,workspace) {
        const mini=document.createElement('canvas');
        const step=side ? 7 : workspace ? 3 : 2;
        const width=mini.width=Math.ceil(source.width/step);
        const height=mini.height=Math.ceil(source.height/step);
        const g=mini.getContext('2d',{willReadFrequently:true});
        g.imageSmoothingQuality='high';
        g.drawImage(source,0,0,width,height);
        const frame=g.getImageData(0,0,width,height);
        const src=frame.data, tmp=new Float32Array(src.length);
        const sigma=side ? 4.8 : workspace ? 2.2 : 3.3;
        const radius=Math.ceil(sigma*2.9);
        const kernel=Array.from({length:radius*2+1},(_,k)=>Math.exp(-.5*((k-radius)/sigma)**2));
        for(let pass=0;pass<2;pass++) {
            const input=pass?tmp:src, target=pass?src:tmp;
            for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
                let cr=0,cg=0,cb=0,total=0;
                for(let k=-radius;k<=radius;k++) {
                    const tx=pass?x:clamp(x+k,0,width-1);
                    const ty=pass?clamp(y+k,0,height-1):y;
                    const i=(ty*width+tx)*4;
                    const weight=kernel[k+radius]*input[i+3];
                    total+=weight;cr+=weight*input[i];cg+=weight*input[i+1];cb+=weight*input[i+2];
                }
                const dest=(y*width+x)*4;
                target[dest]=cr/(total||1);
                target[dest+1]=cg/(total||1);
                target[dest+2]=cb/(total||1);
                target[dest+3]=total?255:0;
            }
        }
        // Bound luminance after diffusion. Dark photos need very little
        // tint in dark mode, while white skies need more behind white text.
        const tint=dark ? (workspace ? [19,21,27] : [13,17,26]) : [252,253,255];
        // Use a smooth response instead of clipping the brightest and
        // darkest details to a single tone. Keep chroma from the source.
        for(let i=0;i<src.length;i+=4) {
            const luma=Math.sqrt(.213*src[i]**2+.715*src[i+1]**2+.072*src[i+2]**2);
            const light=luma/255;
            let a;
            if (side) a=dark ? .63+.16*light : .87*(1-luma/530);
            else if (workspace) a=dark ? .74+.16*light : .926-.146*light;
            else a=dark ? .36+.25*light : .60-.27*light;
            for(let k=0;k<3;k++) src[i+k]=src[i+k]*(1-a)+tint[k]*a;
            src[i+3]=255;
        }
        g.putImageData(frame,0,0);
        return mini;
    }
    function paintLens(node,image) {
        const bounds = node.getBoundingClientRect();
        const workspace = node === pane;
        const side = node.id === 'cl-side';
        const picture=image===photo ? image.getBoundingClientRect() : null;
        const screenW=picture?.width || parseFloat(getComputedStyle(document.body,'::before').width) || root.clientWidth;
        const screenH=picture?.height || window.innerHeight;
        if (bounds.width < 1 || bounds.height < 1 || !image.naturalWidth || !screenW || !screenH) return;
        const zoom = Math.max(screenW / image.naturalWidth, screenH / image.naturalHeight);
        // The workspace is a single, fixed wallpaper layer. Bound both its
        // texture and its sample buffer independently of page height and DPR.
        const area=bounds.width*bounds.height;
        const scale = workspace ? Math.min(1,Math.sqrt(800000/area))
            : Math.min(devicePixelRatio || 1, 4, Math.sqrt(4500000/area));
        const W = Math.ceil(bounds.width*scale), H = Math.ceil(bounds.height*scale);
        const shell=workspace ? document.getElementById('cl-workspace') : node;
        const radius = Math.min(parseFloat(getComputedStyle(shell).borderTopLeftRadius) || 28, bounds.width/2, bounds.height/2);
        const frame = [screenW,screenH,W,H,Math.round(bounds.left*scale),Math.round(bounds.top*scale),radius,root.dataset.darkmode].join('|');
        let glass = workspace ? node : node.querySelector(':scope > .cl-optical-edge');
        const last=frames.get(glass);
        if (last?.frame===frame && last.image===image && glass.hasAttribute('data-ready')) return;
        const dark = root.dataset.darkmode === 'true';
        // Prefilter fine wallpaper details before bending them around the lip.
        // A login texel spans 1.5 CSS px. Its two-texel diffusion step keeps
        // the same soft backing under the controls at every display density.
        const margin=side?58:32;
        const sample=workspace ? Math.min(2/3,Math.sqrt(285000/area)) : side ? 1 : 2/3;
        const src=document.createElement('canvas');
        const sw=src.width=Math.ceil((bounds.width+2*margin)*sample);
        const sh=src.height=Math.ceil((bounds.height+2*margin)*sample);
        const context=src.getContext('2d',{willReadFrequently:true});
        if(!context)return;
        context.imageSmoothingQuality='high';
        context.scale(sample,sample);
        context.drawImage(image,
            (screenW-image.naturalWidth*zoom)/2+(picture?.left||0)-bounds.left+margin,
            (screenH-image.naturalHeight*zoom)/2+(picture?.top||0)-bounds.top+margin,
            image.naturalWidth*zoom,image.naturalHeight*zoom);
        const pixels=context.getImageData(0,0,sw,sh).data;
        if (!glass) {
            glass = document.createElement('canvas');
            glass.className = 'cl-optical-edge';
            glass.setAttribute('aria-hidden','true');
            node.prepend(glass);
        }
        glass.width = W;
        glass.height = H;
        const ctx = glass.getContext('2d',{willReadFrequently:true});
        if (!ctx) return;
        const mist=frost(src,side,dark,workspace);
        const kx=mist.width*sample/sw,ky=mist.height*sample/sh;
        ctx.imageSmoothingEnabled=true;
        ctx.imageSmoothingQuality=workspace ? 'low' : 'high';
        ctx.drawImage(mist,margin*kx,margin*ky,bounds.width*kx,bounds.height*ky,0,0,W,H);
        const bitmap = ctx.getImageData(0,0,W,H);
        const out = bitmap.data;
        const halfW = W/2, halfH = H/2;
        const continuous=!workspace && CSS.supports('clip-path','shape(from 0 0, line to 100% 0, line to 0 100%, close)');
        const r=Math.min(halfW,halfH,radius*scale*(continuous ? 1.235 : 1));
        const rim=(side ? 4 : workspace ? 12 : Math.min(radius*.3,11.5))*scale;
        const thickness=side ? 5 : workspace ? 16 : 12;
        const clarity=side ? .18 : workspace ? .32 : .50;
        // Rounded-rectangle distance and the local outward normal. A curved
        // outer lip bends adjacent features inward while the center stays
        // frosted. CSS provides the fallback when canvas is unavailable.
        for (let y=0;y<H;y++) {
            const py=y+.5-halfH;
            const v=Math.abs(py)-halfH+r;
            for (let x=0;x<W;x++) {
                if (y>r && y<H-r && x>rim && x<W-rim-1) { x=Math.floor(W-rim)-1; continue; }
                const px=x+.5-halfW;
                const u=Math.abs(px)-halfW+r;
                const ax=Math.max(0,u), ay=Math.max(0,v);
                // The 2.5 power superellipse joins the straight edge with
                // zero curvature. Its normal also steers the refracted ray.
                let len=ax+ay, nx=ax?1:0, ny=ay?1:0, gradient=1;
                if (ax && ay) {
                    if (continuous) {
                        const a=ax*Math.sqrt(ax), b=ay*Math.sqrt(ay);
                        len=Math.pow(a*ax+b*ay,.4);
                        const norm=Math.sqrt(a*a+b*b);
                        nx=a/norm; ny=b/norm;
                        gradient=norm/(len*Math.sqrt(len));
                    } else {
                        len=Math.sqrt(ax*ax+ay*ay);
                        nx=ax/len;ny=ay/len;
                    }
                }
                const dist=(r-len)/gradient;
                const row=4*(y*W+x);
                // The workspace already has one fixed CSS mask above the
                // scrolling content. Only the sign-in and rail need alpha.
                if (!workspace && dist<.5) out[row+3]=Math.round(255*clamp(dist+.5,0,1));
                if (dist<-.5 || dist>=rim || !len) continue;
                const d=Math.max(0,dist);
                nx*=Math.sign(px);ny*=Math.sign(py);
                // Ray through a rounded lip (index 1.46). Keep the channel
                // coordinates identical and dissolve the sample into the
                // diffused image. There is no painted white rim.
                const t=1-d/rim;
                const angle=Math.asin(t)-Math.asin(t/1.46);
                const offset=thickness*Math.tan(angle);
                const x0=((x+.5)/scale+margin)*sample;
                const y0=((y+.5)/scale+margin)*sample;
                const sx=clamp(x0-.5-offset*nx*sample,0,sw-2);
                const sy=clamp(y0-.5-offset*ny*sample,0,sh-2);
                const ix=sx|0,iy=sy|0,fx=sx-ix,fy=sy-iy;
                const n=4*(iy*sw+ix);
                const mix=clarity*t*t*(3-2*t)*pixels[n+3]/255;
                // At grazing incidence the outermost fraction of the lip
                // catches light from outside the contour. Sample across
                // the normal rather than assigning the same light to each edge.
                const reach=12*sample;
                const rx=clamp(Math.round(x0+reach*nx),0,sw-1);
                const ry=clamp(Math.round(y0+reach*ny),0,sh-1);
                const reflected=4*(ry*sw+rx);
                const angleWeight=1-Math.sqrt(1-t*t);
                const reflectance=angleWeight*angleWeight*pixels[reflected+3]/255;
                for(let k=0;k<3;k++) {
                    const i=n+k;
                    const c0=pixels[i]*(1-fx)+pixels[i+4]*fx;
                    const c1=pixels[i+sw*4]*(1-fx)+pixels[i+sw*4+4]*fx;
                    const transmitted=out[row+k]*(1-mix)+(c0*(1-fy)+c1*fy)*mix;
                    const reflectedLight=(pixels[reflected+k]+pixels[n+k])/510;
                    out[row+k]=transmitted+(255-transmitted)*reflectedLight*reflectance;
                }
            }
        }
        ctx.putImageData(bitmap,0,0);
        glass.dataset.ready='';
        frames.set(glass,{image,frame});
    }

    function dropWorkspace() {
        if (strip?.parentNode) observer?.unobserve(strip.parentNode);
        strip?.remove();
        pane?.remove();
        pane=strip=null;
    }
    function paintWorkspace(image) {
        const bar=document.getElementById('cl-bar');
        if (!bar) return;
        if (!pane) {
            pane=document.createElement('canvas');
            pane.className='cl-workspace-glass';
            pane.setAttribute('aria-hidden','true');
            document.body.append(pane);
            strip=pane.cloneNode();
            bar.append(strip);
            observer?.observe(bar);
        }
        paintLens(pane,image);
        // The sticky toolbar shows the same piece of wallpaper at every
        // scroll position. No content from a moving table can show through.
        const frame=frames.get(pane);
        if (!frame || !pane.hasAttribute('data-ready')) return;
        const height=Math.ceil(pane.height*bar.getBoundingClientRect().height/pane.getBoundingClientRect().height);
        if (frames.get(strip)===frame && strip.height===height) return;
        strip.width=pane.width;
        strip.height=height;
        strip.getContext('2d').drawImage(pane,0,0);
        strip.dataset.ready='';
        frames.set(strip,frame);
    }
    function draw() {
        if (!panel?.isConnected) return;
        const previous=panel.querySelector(':scope > .cl-optical-edge');
        if (opaque.matches || (panel.id==='cl-side' && !desktop.matches)) {
            previous?.remove();
            dropWorkspace();
            art=null;
            return;
        }
        if(photo?.isConnected && panel.matches('.cl-login')){
            try {paintLens(panel,photo);}catch {previous?.remove();}
            return;
        }
        const src=backdrop();
        if (!src) { previous?.remove(); dropWorkspace(); return; }
        if (!art || art.src!==src) {
            const candidate = new Image();
            previous?.removeAttribute('data-ready');
            pane?.removeAttribute('data-ready');
            strip?.removeAttribute('data-ready');
            art=candidate;
            candidate.decoding=panel.id==='cl-side' ? 'sync' : 'async';
            candidate.onload=()=>{ if (art===candidate) draw(); };
            candidate.onerror=()=>{ if (art===candidate && !photo) previous?.remove(); };
            candidate.src=src;
        }
        if (art.complete && art.naturalWidth) {
            try { paintLens(panel,art); }
            catch { panel.querySelector(':scope > .cl-optical-edge')?.remove(); }
            if (panel.id==='cl-side') {
                try { paintWorkspace(art); }
                catch { dropWorkspace(); }
            }
        }
    }
    function schedule() {
        if (resizeFrame) return;
        resizeFrame=requestAnimationFrame(()=>{resizeFrame=0;draw();});
    }
    // Browser CSS handles continuous dragging. Regenerate the physical
    // pixel buffer once when a burst of resize events settles.
    function resized() {
        clearTimeout(resizeTimer);
        resizeTimer=setTimeout(schedule,72);
    }
    function attach() {
        const next=document.querySelector(targets);
        if (next!==panel) {
            observer?.disconnect();
            panel=next;
            dropWorkspace();
            if (!panel) return;
            if ('ResizeObserver' in window) {
                observer=new ResizeObserver(resized);
                observer.observe(panel);
            }
        }
        if (panel?.id==='cl-side') draw();
        else schedule();
    }
    // A touch that navigates to a new page can leave :hover over a new
    // interface badge. Reveal details only when that badge itself was tapped.
    const hover=matchMedia('(hover: hover)');
    let peek;
    function hideDetail() {
        peek?.removeAttribute('data-cl-peek');
        peek=null;
    }
    // A tap on plain text can produce a pointerdown without a click on iOS.
    document.addEventListener('pointerdown',event=>{
        if (peek && !peek.contains(event.target)) hideDetail();
    },{capture:true,passive:true});
    document.addEventListener('click',event=>{
        const item=event.target.closest('.cbi-tooltip-container');
        const previous=peek;
        hideDetail();
        if (hover.matches || !item || item===previous || event.target.closest('input,a,button,select,textarea') ||
            !item.querySelector(':scope > .cbi-tooltip:not(:empty)')) return;
        peek=item;
        item.setAttribute('data-cl-peek','');
    },true);
    document.addEventListener('scroll',hideDetail,{capture:true,passive:true});
    document.addEventListener('keydown',event=>{ if (event.key==='Escape') hideDetail(); });
    window.addEventListener('resize',hideDetail,{passive:true});
    document.addEventListener('clair-preview-ready',attach);
    window.addEventListener('resize',resized,{passive:true});
    window.addEventListener('scroll',()=>{
        if (panel?.matches('.cl-login')) resized();
    },{passive:true});
    window.visualViewport?.addEventListener('resize',resized,{passive:true});
    window.addEventListener('pageshow',attach);
    for (const mq of [desktop,opaque]) mq.addEventListener?.('change',schedule);
    opaque.addEventListener?.('change',choosePhoto);
    new MutationObserver(schedule).observe(root,{attributes:true,attributeFilter:['data-darkmode','data-compact']});
    attach();
    choosePhoto();
})();
