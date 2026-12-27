/* SPDX-License-Identifier: Apache-2.0
 * OpenClash supplies its own widgets and callbacks. Keep those nodes intact. */
(() => {
    'use strict';
    const help=document.getElementById('usage-help-float');
    const heading=document.querySelector('.oc .core-status-row .card-title');
    if(help && heading && help.closest('.oc')===heading.closest('.oc')){
        heading.append(help);
        help.setAttribute('role','button');
        help.setAttribute('aria-label',help.title || _('Help','Clair'));
        help.setAttribute('aria-haspopup','dialog');
        help.tabIndex=0;
        help.addEventListener('keydown',e=>{
            if((e.key==='Enter'||e.key===' ')&&!e.repeat&&!e.isComposing){
                e.preventDefault();
                help.click();
            }
        });
    }
    const links=document.querySelector('.oc .core-status-row .card-actions');
    const resources=links?.querySelectorAll(':scope > button[id^=go_][title]');
    const theme=links?.querySelector('#theme-toggle');
    if (theme && resources?.length && !links.querySelector('.cl-oc-more')) {
        if (!theme.hasAttribute('aria-label')) theme.setAttribute('aria-label',_('Theme'));
        const more=document.createElement('button');
        more.type='button';
        more.className='cl-oc-more';
        more.setAttribute('aria-controls',Array.from(resources,b=>b.id).join(' '));
        const show=open=>{
            more.setAttribute('aria-expanded',String(open));
            more.textContent=open ? _('Hide') : _('More…');
        };
        show(false);
        more.addEventListener('click',()=>show(more.getAttribute('aria-expanded')!=='true'));
        links.addEventListener('keydown',e=>{
            if(e.key==='Escape' && more.getAttribute('aria-expanded')==='true'){
                show(false);
                more.focus({preventScroll:true});
            }
        });
        resources[0].before(more);
    }
    for(const b of document.querySelectorAll('.oc button[title]')){
        if(b.title && !b.hasAttribute('aria-label') && !b.textContent.trim()) b.setAttribute('aria-label',b.title);
    }
})();
