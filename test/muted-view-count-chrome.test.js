'use strict';
// Actual public renderers, fictional counts only: no tracking script, upstream or account requests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const views = require('../server/render/views');
const h = require('openvibe-shared/browser-harness');
const { dir: shared } = require('openvibe-shared/files');
const { BUILTIN_THEMES } = require('openvibe-shared/builtin-themes');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw Error('Chrome required');
    console.log('muted-view-count: skipped (no Chrome)'); process.exit(0);
}
const entity = { id: 'ent_fixture', slug: 'fictional-game', name: 'Fictional game', kind: 'game', member_count: 2, member_avg: 4.5 };
const review = { id: 'mrv_fixture', entity, rating: 4, title: 'A sample review', body: 'A fictional review body', author_name: 'Sample reviewer', created_at: '2026-12-31T00:00:00Z' };
const kind = String(views.kindPage({ kind: 'game', page: 1, total: 1, entities: [entity] }));
const home = String(views.home({ entities: [], total: 0, recent: [review] }));
const recent = home.match(/<ul class="rv-recent">[\s\S]*?<\/ul>/)[0];
const search = String(views.searchPage({ query: 'fixture', results: [entity] }));
const css = [fs.readFileSync(path.join(__dirname, '../public/css/reviews.css'), 'utf8'),
    fs.readFileSync(path.join(shared, 'ov-small-actions.css'), 'utf8'),
    fs.readFileSync(path.join(shared, 'ov-views.css'), 'utf8').replace(/^@import[^;]*;/, '')].join('\n');
const fixture = theme => {
    const vars = Object.entries(BUILTIN_THEMES.find(t => t.id === theme).variables).map(([k,v]) => `${k}:${v}`).join(';');
    return `<!doctype html><html data-theme-mode="${theme === 'paper' ? 'light' : 'dark'}" data-ov-motion="off" style="${vars}"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>${css}</style></head><body><main class="rv-main"><div id="kind">${kind}</div><div id="recent">${recent}</div><div id="control">${search}</div></main></body></html>`;
};
const fill = `(() => {
    for (const el of document.querySelectorAll('[data-ov-view-count]')) {
        el.classList.add('ov-view-count');
        el.innerHTML = '<svg class="ov-view-eye" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/></svg><span class="ov-view-num">42</span>';
        el.setAttribute('aria-label','42 views');
    }
    // The same presentation when Shared makes a detailed count keyboard/touch reachable; no sheet or tracking code.
    const detail=document.querySelector('#kind .rv-views'); detail.setAttribute('role','button'); detail.tabIndex=0;
    window.presses=0;detail.addEventListener('click',()=>window.presses++);detail.addEventListener('keydown',e=>{if(e.key==='Enter')window.presses++;});
})()`;
const state = `(() => {
    const cx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});cx.canvas.width=cx.canvas.height=1;
    const rgba=color=>{cx.clearRect(0,0,1,1);cx.fillStyle=color;cx.fillRect(0,0,1,1);return [...cx.getImageData(0,0,1,1).data];};
    const lum=v=>v.slice(0,3).map(x=>x/255).map(x=>x<=.04045?x/12.92:Math.pow((x+.055)/1.055,2.4)).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0);
    const paint = e => {const c=getComputedStyle(e),p=getComputedStyle(e.parentElement),r=e.getBoundingClientRect(),a=lum(rgba(c.color)),b=lum(rgba(c.backgroundColor));return {fg:c.color,ink:p.color,bg:rgba(c.backgroundColor),border:c.borderTopColor,w:r.width,h:r.height,num:getComputedStyle(e.querySelector('.ov-view-num')).color,contrast:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};};
    return {rows:[...document.querySelectorAll('.rv-muted > .rv-views')].map(paint),control:paint(document.querySelector('#control .rv-views')),paper:rgba(getComputedStyle(document.body).backgroundColor),overflow:document.documentElement.scrollWidth-innerWidth};
})()`;
(async()=>{
    const browser=await h.launch({args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
    try {
        for(const width of [390,1280])for(const theme of ['paper','vibe']){
            const context=await browser.newContext(),p=await h.openPage(browser,context,{width,height:900,block:['http://*','https://*']});
            try {
                if(width===390)await p.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
                await p.goto('data:text/html;base64,'+Buffer.from(fixture(theme)).toString('base64'));
                await p.evaluate(fill);
                const x=await p.evaluate(state), label=`${width} ${theme}`;
                assert.equal(x.rows.length,2,label+' the actual kind and recent metadata rows are present');
                for(const row of x.rows){
                    assert.equal(row.fg,row.ink,label+' count uses the meta line ink');
                    assert.equal(row.num,row.ink,label+' number also uses meta line ink');
                    assert.deepEqual(row.bg,x.paper,label+' count uses the page surface');
                    assert.ok(row.contrast>=4.5,label+' text contrast reaches AA');
                    assert.equal(row.border,'rgba(0, 0, 0, 0)',label+' no chip border in metadata');
                }
                assert.notEqual(x.control.border,'rgba(0, 0, 0, 0)',label+' separate search count retains Shared border');
                assert.ok(x.overflow<=0,label+' no sideways page scroll');
                if(width===390)assert.ok(x.rows[0].w>=44&&x.rows[0].h>=44,label+' interactive count remains 44px');
                await p.evaluate(`document.querySelector('#kind .rv-kind-list a').focus()`);
                for(const type of ['keyDown','keyUp'])await p.send('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
                assert.ok(await p.evaluate(`document.activeElement===document.querySelector('#kind .rv-views')`),label+' keyboard reaches count');
                assert.ok(await p.evaluate(`parseFloat(getComputedStyle(document.activeElement).outlineWidth)>=2`),label+' focus ring remains');
                for(const type of ['keyDown','keyUp'])await p.send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
                assert.equal(await p.evaluate('window.presses'),1,label+' keyboard activates synthetic control');
                if(width===390){
                    const pt=await p.evaluate(`(() => {const e=document.querySelector('#kind .rv-views');e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
                    await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]});
                    await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
                    await h.eventually(async()=>assert.equal(await p.evaluate('window.presses'),2));
                }
                console.log(label,JSON.stringify(x));
            }finally{await p.close();await context.dispose();}
        }
    }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
