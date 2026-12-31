'use strict';
// The public homepage's official-record cards use the same entity ref as their detail page.
// Only fictional records in a fresh local test database. The visual check replays that SSR
// block without any runtime scripts or count requests; its filled counts are dummy numbers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { createHome } = require('../server/reviews/home');
const views = require('../server/render/views');
const chrome = require('openvibe-shared/browser-harness');
const { dir: shared } = require('openvibe-shared/files');
const { BUILTIN_THEMES } = require('openvibe-shared/builtin-themes');

const kinds = [
    ['restaurant', 'inspection_violation', { boro: 'Queens', cuisine: 'Sample cuisine', grade: 'A', critical_flag: 'Critical' }],
    ['landlord', 'housing_violation_tally', { boro: 'QUEENS', c: 8, b: 4, open: 15 }],
    ['organization', 'complaint_tally', { complaints: 1234 }],
];

async function homepage() {
    const pg = new PGlite();
    try {
        // The three unchanged SELECTs run against just the two tables they need, with
        // the same column types. No app boot, event workers, tracking or upstreams.
        await pg.exec(`
            CREATE TABLE review_entities(id text PRIMARY KEY, slug text, name text, state text);
            CREATE TABLE review_records(entity_id text, kind text, occurred_on text, fields jsonb, status text);
        `);
        const db = { prepare: sql => ({ all: async n => (await pg.query(sql.replace(/\?/g, '$1'), [n])).rows }) };
        const home = createHome({ db });
        const render = async () => String(views.home({ entities: [], total: 0, inspections: await home.latestInspections(8),
            hazardous: await home.mostHazardous(6), complaints: await home.mostComplaints(6) }));
        assert.ok(!(await render()).includes('id="pick-records"'), 'empty home has no record cards');
        const rows = [];
        for (const [kind, record, fields] of kinds) {
            for (let index = 1; index <= 2; index++) {
                const id = 'ent_fixture_' + kind + '_' + index;
                const slug = 'sample-' + kind + '-' + index;
                const name = 'Fictional ' + kind + ' ' + index;
                await pg.query("INSERT INTO review_entities VALUES ($1,$2,$3,'active')", [id, slug, name]);
                await pg.query("INSERT INTO review_records VALUES ($1,$2,'2026-01-01',$3::jsonb,'active')", [id, record, JSON.stringify(fields)]);
                rows.push({ id, slug, name });
            }
        }
        const text = await render();
        const start = text.indexOf('<div class="pick" id="pick-records">');
        assert.ok(start >= 0, 'public record block printed on the home');
        const block = text.slice(start, text.indexOf('<details class="rv-h-fold"', start));
        for (const { id, slug, name } of rows) {
            const card = [...block.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].find(m => m[1].includes('href="/e/' + slug + '"'));
            assert.ok(card, 'card links to ' + slug);
            assert.ok(card[1].includes('data-ov-view="reviews:entity:' + id + '"'), 'same canonical entity ref for ' + name);
            assert.equal((card[2].match(/<span class="rv-views" data-ov-view-count><\/span>/g) || []).length, 1, 'one empty count place for ' + name);
        }
        assert.equal((block.match(/data-ov-view="/g) || []).length, 6);
        assert.equal((block.match(/data-ov-view-count/g) || []).length, 6);
        assert.equal((block.match(/data-ov-view-open/g) || []).length, 0, 'the home is a list, not the opened entity');
        assert.match(block, /1 critical/);
        assert.match(block, /8 class C · 15 open in all/);
        assert.match(block, /1,234 complaints/);
        console.log('home-public-record-views: six canonical refs and six count places; original record figures intact');
        return block;
    } finally { await pg.close(); }
}

async function visual(block) {
    if (process.env.OV_SKIP_BROWSER === '1' || !chrome.findChrome()) {
        if (process.env.OV_REQUIRE_CHROME === '1') throw Error('home-public-record-views: Chrome required');
        console.log('home-public-record-views: visual check unavailable (no Chrome); SSR checks ran');
        return;
    }
    const files = { '/reviews.css': path.join(__dirname, '..', 'public', 'css', 'reviews.css') };
    for (const file of ['showcase.css', 'ov-parts.css', 'ov-views.css', 'ov-small-actions.css']) files['/' + file] = path.join(shared, file);
    const server = http.createServer((req, res) => {
        const u = new URL(req.url, 'http://fixture.invalid');
        if (files[u.pathname]) { res.setHeader('content-type', 'text/css'); return res.end(fs.readFileSync(files[u.pathname])); }
        if (u.pathname !== '/') { res.statusCode = 404; return res.end(); }
        const theme = BUILTIN_THEMES.find(t => t.id === u.searchParams.get('theme'));
        const vars = Object.entries(theme.variables).map(([k,v]) => k + ':' + v).join(';');
        res.setHeader('content-type', 'text/html');
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'self' 'unsafe-inline'");
        res.end(`<!doctype html><html data-theme-mode="${theme.id === 'paper' ? 'light' : 'dark'}" data-ov-motion="off" style="${vars}"><head><meta name="viewport" content="width=device-width,initial-scale=1">${Object.keys(files).map(u => '<link rel="stylesheet" href="' + u + '">').join('')}</head><body><main class="rv-main">${block}</main></body></html>`);
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rv-record-views-'));
    let browser;
    try {
        browser = await chrome.launch({ tmpDir, args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        for (const width of [390, 1280]) for (const theme of ['paper', 'vibe']) {
            const page = await chrome.openPage(browser, await browser.newContext(), { width, height: 900 });
            try {
                if (width === 390) await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
                await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`);
                // A plain painted count of the same class/shape as Shared; no view tracking or requests.
                await page.evaluate(`(() => {
                    document.querySelectorAll('[data-ov-view-count]').forEach((el,i) => {
                        el.classList.add('ov-view-count');
                        el.innerHTML = '<svg class="ov-view-eye" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/></svg><span class="ov-view-num">'+(i===0?'0':'1.2K')+'</span>';
                    });
                })()`);
                const observed = [];
                for (const pane of ['rv-insp', 'rv-hpd', 'rv-cfpb']) {
                    if (width === 390) {
                        // Real native label activation, leaving CSS radio switching in charge.
                        const box = await page.evaluate(`(() => { const n = [...document.querySelectorAll('.ov-parts-bar label')].find(l=>l.htmlFor.endsWith('${pane}')); n.scrollIntoView({block:'center'}); const b=n.getBoundingClientRect(); return {x:b.x+b.width/2,y:b.y+b.height/2}; })()`);
                        await page.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[box]});
                        await page.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
                    }
                    const info = await page.evaluate(`(() => {
                        const a = document.querySelector('#${pane} a[data-ov-view]'), c=a.querySelector('[data-ov-view-count]');
                        a.scrollIntoView({block:'center',inline:'start'}); a.focus({preventScroll:true});
                        const b=a.getBoundingClientRect(), n=c.getBoundingClientRect(), list=a.closest('ul,ol'), l=list.getBoundingClientRect();
                        const x=b.x+b.width/2,y=b.y+b.height/2, hit=document.elementFromPoint(x,y);
                        return {height:b.height, width:b.width, countWidth:n.width, contained:n.left>=b.left&&n.right<=b.right&&n.bottom<=b.bottom,
                            focus:document.activeElement===a, hit:hit===a||a.contains(hit), overflow:document.documentElement.scrollWidth>innerWidth+1,
                            strip:list.scrollWidth>list.clientWidth, visible:l.height>0};
                    })()`);
                    assert.ok(info.visible && info.contained && info.countWidth > 0, pane + ' count is inside its visible card');
                    assert.ok(info.height >= 44 && info.width >= 44 && info.hit && info.focus, pane + ' link is reachable');
                    assert.equal(info.overflow, false, pane + ' no page overflow');
                    if (width === 390) assert.ok(info.strip, pane + ' remains a phone card strip');
                    for (const type of ['keyDown','keyUp']) await page.send('Input.dispatchKeyEvent', {type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
                    assert.ok(await page.evaluate(`document.activeElement === document.querySelectorAll('#${pane} a[data-ov-view]')[1]`), pane + ' keyboard reaches the next real card');
                    observed.push(info);
                }
                console.log(width, theme, JSON.stringify(observed));
            } finally { await page.close(); }
        }
    } finally {
        if (browser) await browser.close();
        server.close();
        fs.rmSync(tmpDir, {recursive:true, force:true});
    }
}

(async () => { await visual(await homepage()); })().catch(e=>{ console.error(e); process.exitCode=1; });
