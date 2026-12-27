/* SPDX-License-Identifier: Apache-2.0
 * OpenClash supplies its own widgets and callbacks. Keep those nodes intact. */
(() => {
    'use strict';
    const help=document.getElementById('usage-help-float');
    const heading=document.querySelector('.oc .core-status-row .card-title');
    if(help && heading && help.closest('.oc')===heading.closest('.oc')){
        heading.append(help);
        help.setAttribute('role','button');
        help.setAttribute('aria-label',help.title || 'Help');
        help.setAttribute('aria-haspopup','dialog');
        help.tabIndex=0;
        help.addEventListener('keydown',e=>{
            if((e.key==='Enter'||e.key===' ')&&!e.repeat&&!e.isComposing){
                e.preventDefault();
                help.click();
            }
        });
    }
    for(const b of document.querySelectorAll('.oc button[title]')){
        if(b.title && !b.hasAttribute('aria-label') && !b.textContent.trim()) b.setAttribute('aria-label',b.title);
    }
})();
