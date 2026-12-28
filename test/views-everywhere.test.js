'use strict';
/**
 * Views on everything (the owner, 12-25: "add the views feature to everything else … so we can see how many engagement").
 * Every card of a public review or a reviewed thing carries its ref (data-ov-view="reviews:<kind>:<id>", the id Search
 * knows it by) and a count place in its meta line; the thing's own page has the count beside its kind and opens the ref
 * with data-ov-view-open on its article, which the pinned ov-views.js opens itself (no script here). A review an editor
 * removed carries neither, for anyone.
 */
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const { boot, req, suite, userToken, editorToken, cookieFor, subject } = require('./helpers');

const t = suite('views-everywhere');
const BODY = 'Managers listened, the pay was on time, and the on-call rota was fair. Promotions were slow though.';

/** The refs of every element that says it is open (data-ov-view-open), in page order. */
function opens(page) { return [...page.matchAll(/<\w+\b[^>]*\sdata-ov-view-open="([^"]*)"/g)].map((m) => m[1]); }

/** Each card (an element with data-ov-view) up to the end of its element: its ref and whether it holds a count place. */
function cards(page, tag) {
    const out = [];
    const re = new RegExp(`<${tag}\\b[^>]*data-ov-view="([^"]*)"[^>]*>([\\s\\S]*?)</${tag}>`, 'g');
    for (const m of page.matchAll(re)) out.push({ ref: m[1], hasCount: /<span class="rv-views" data-ov-view-count><\/span>/.test(m[2]) });
    return out;
}

t('every review card and entity card has its ref and a count place; the page opens its ref; a removed review has none', async () => {
    const h = await boot();
    try {
        const ana = cookieFor(userToken({ subject: subject(), username: 'ana' }));
        const ben = cookieFor(userToken({ subject: subject(), username: 'ben' }));
        assert.strictEqual((await req(h, 'POST', '/review', { cookie: ana, form: { kind: 'employer', name: 'Acme Corp' } })).status, 303);
        assert.strictEqual((await req(h, 'POST', '/e/acme-corp/reviews', { cookie: ana, form: { rating: '4', title: 'Solid place', body: BODY } })).status, 303);
        assert.strictEqual((await req(h, 'POST', '/e/acme-corp/reviews', { cookie: ben, form: { rating: '1', title: 'Off topic', body: BODY } })).status, 303);
        const entity = (await req(h, 'GET', '/e/acme-corp.json')).json.entity;
        const reviewIds = [...(await req(h, 'GET', '/e/acme-corp')).text.matchAll(/<article class="rv-mr" id="(mrv_[0-9A-Z]{26})"/g)].map((m) => m[1]);
        assert.strictEqual(reviewIds.length, 2);
        // An editor removes ben's review; it stays only on ben's own list, marked.
        const page0 = (await req(h, 'GET', '/e/acme-corp', { cookie: ben })).text;
        const benId = reviewIds.find((id) => page0.includes(`action="/e/acme-corp/reviews/${id}/remove" class="rv-inline"><button`));
        const anaId = reviewIds.find((id) => id !== benId);
        assert.ok(benId && anaId);
        const ed = await req(h, 'POST', `/e/acme-corp/reviews/${benId}/remove`, { cookie: cookieFor(editorToken()), form: { reason: 'Not about this employer' } });
        assert.strictEqual(ed.status, 303, ed.text);
        // On the home board too (a published summary puts it there).
        await h.db.prepare("INSERT INTO review_summaries (id, entity_id, state, created_at, updated_at) VALUES (?, ?, 'published', ?, ?)").run('sum_views_everywhere', entity.id, Date.now(), Date.now());

        const entityRef = `reviews:entity:${entity.id}`;
        const anaRef = `reviews:review:${anaId}`;
        // The Search document's id for this entity is the ref's id: one item, one ref, on every site.
        assert.match(entity.id, /^[A-Za-z0-9_]+$/);

        // The entity page: the count beside the kind, the open, and ana's review card; ben's is not there at all.
        const page = (await req(h, 'GET', '/e/acme-corp')).text;
        assert.match(page, new RegExp(`<article class="rv-entity" data-ov-view-open="${entityRef}">\\s*<header><h1>Acme Corp</h1><p class="rv-muted"><span class="rv-tag">Employer</span> <span class="rv-views" data-ov-view-count="${entityRef}"></span></p>`));
        assert.deepStrictEqual(opens(page), [entityRef], 'the page opens its one item, by markup');
        assert.ok(!/OpenVibeViews|data-rv-open|__rvClock/.test(page), 'no open script of its own');
        assert.deepStrictEqual(cards(page, 'li'), [{ ref: anaRef, hasCount: true }]);
        assert.match(page, new RegExp(`Written here by ana · [^<]+ <span class="rv-views" data-ov-view-count></span></p>`), 'with the author and the time');

        // The home: the member review card and the board card.
        const home = (await req(h, 'GET', '/')).text;
        for (const path of ['/', '/k/employer', '/search?q=Acme', '/e/acme-corp/history']) {
            assert.deepStrictEqual(opens((await req(h, 'GET', path)).text), [], `${path} opens nothing`);
        }
        assert.deepStrictEqual(cards(home, 'a').sort((x, y) => x.ref.localeCompare(y.ref)), [{ ref: entityRef, hasCount: true }, { ref: anaRef, hasCount: true }]);
        // The kind list and the search results.
        assert.deepStrictEqual(cards((await req(h, 'GET', '/k/employer')).text, 'li'), [{ ref: entityRef, hasCount: true }]);
        assert.deepStrictEqual(cards((await req(h, 'GET', '/search?q=Acme')).text, 'li'), [{ ref: entityRef, hasCount: true }]);

        // My reviews: the author sees the number of a review others see, without counting an impression of their own list.
        const mine = (await req(h, 'GET', '/mine', { cookie: ana })).text;
        assert.match(mine, new RegExp(`</time> <span class="rv-views" data-ov-view-count="${anaRef}"></span>`));
        assert.ok(!mine.includes('data-ov-view='), 'no impressions on your own list');

        // The removed review: no ref and no count place, anywhere, for anyone (ben included).
        for (const [path, cookie] of [['/e/acme-corp', null], ['/e/acme-corp', ben], ['/', null], ['/mine', ben]]) {
            const text = (await req(h, 'GET', path, cookie ? { cookie } : {})).text;
            assert.ok(!text.includes(`reviews:review:${benId}`), `${path}: no ref for the removed review`);
        }
        const bens = (await req(h, 'GET', '/mine', { cookie: ben })).text;
        assert.match(bens, /removed by an editor/);
        assert.ok(!bens.includes('data-ov-view-count'), 'a removed review says nothing');

        // A deleted entity's page is gone: it opens nothing and shows no number.
        await h.db.prepare("UPDATE review_entities SET state = 'deleted' WHERE id = ?").run(entity.id);
        const gone = await req(h, 'GET', '/e/acme-corp');
        assert.strictEqual(gone.status, 410);
        assert.ok(!gone.text.includes(entityRef) && !gone.text.includes('data-ov-view-open'), 'a deleted entity carries neither');
    } finally { await h.stop(); }
});


/**
 * One browser tab running the pinned openvibe-shared ov-views.js on a test clock. Its body holds the elements of a page's
 * HTML that carry data-ov-view-open (what ov-views.js looks for); swap() is a Boost move without a load: the old page's
 * elements leave and the next page's arrive in one mutation, as boost.js replaces the main element's content.
 */
function viewsTab(viewsSrc, html) {
    const clock = { now: 70000 };
    const timers = new Map();
    let serial = 0, observer = null;
    const sent = [];
    const elementsOf = (page) => [...page.matchAll(/<\w+\b[^>]*\sdata-ov-view-open="([^"]*)"[^>]*>/g)].map((m) => {
        const attrs = { 'data-ov-view-open': m[1] };
        const has = (sel) => sel.split(',').some((part) => { const a = /^\[([\w-]+)\]$/.exec(part.trim()); return !!a && a[1] in attrs; });
        return { nodeType: 1, getAttribute: (k) => (k in attrs ? attrs[k] : null), matches: has, querySelector: () => null, querySelectorAll: () => [] };
    });
    let shown = elementsOf(html);
    const document = Object.assign(new EventTarget(), {
        hidden: false, readyState: 'complete', body: {},
        querySelectorAll: (sel) => shown.filter((el) => el.matches(sel)),
        getElementById: () => null,
    });
    const window = Object.assign(new EventTarget(), {
        document, navigator: {}, location: { hostname: 'openvibe.reviews', pathname: '/e/a', search: '', hash: '' },
        fetch(url, opts) { if (/\/views$/.test(String(url)) || (opts && opts.body)) sent.push(...JSON.parse(opts.body).events); },
        MutationObserver: class { constructor(fn) { observer = fn; } observe() {} },
    });
    const ctx = vm.createContext({
        window, document, navigator: {}, URL, console, Date: { now: () => clock.now },
        setTimeout(fn, ms) { timers.set(++serial, { fn, at: clock.now + (ms || 0) }); return serial; },
        clearTimeout(id) { timers.delete(id); },
    });
    const me = {
        sent, window,
        load() { vm.runInContext(viewsSrc, ctx); },
        swap(next) {
            const removed = shown, added = elementsOf(next);
            shown = added;
            if (observer) observer([{ type: 'childList', removedNodes: removed, addedNodes: added }]);
        },
        hide() { window.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: false })); },
        tick(ms) {
            const until = clock.now + ms;
            for (;;) {
                const next = [...timers].filter(([, x]) => x.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
                if (!next) break;
                clock.now = next[1].at;
                timers.delete(next[0]);
                next[1].fn();
            }
            clock.now = until;
        },
        reading: (id) => sent.filter((x) => x.how === 'open' && x.ref.id === id).map((x) => x.seconds),
    };
    return me;
}

t('the entity page is opened by ov-views.js itself: once, also after a Boost move, and stopped when it is left', async () => {
    const h = await boot();
    try {
        const ana = cookieFor(userToken({ subject: subject(), username: 'ana' }));
        for (const name of ['Acme Corp', 'Bolt Ltd']) assert.strictEqual((await req(h, 'POST', '/review', { cookie: ana, form: { kind: 'employer', name } })).status, 303);
        const a = (await req(h, 'GET', '/e/acme-corp')).text, b = (await req(h, 'GET', '/e/bolt-ltd')).text;
        const home = (await req(h, 'GET', '/')).text;
        const idA = (await req(h, 'GET', '/e/acme-corp.json')).json.entity.id, idB = (await req(h, 'GET', '/e/bolt-ltd.json')).json.entity.id;
        const viewsSrc = fs.readFileSync(require.resolve('openvibe-shared/ov-views'), 'utf8');

        // Opened at once, at 5 s and 60 s; ov-views.js loaded a second time (the navbar and a late include) opens nothing more.
        let tab = viewsTab(viewsSrc, a);
        tab.load(); tab.load();
        tab.tick(63000);   // events leave in batches every 2 s
        assert.deepStrictEqual(tab.reading(idA), [0, 5, 60]);
        assert.ok(tab.sent.every((x) => x.ref.service === 'reviews' && x.ref.kind === 'entity'), 'the ref the page names');

        // A Boost move to B: A's clock ends with A's time, B opens; B's reading is B's own. The same page drawn again
        // (Boost restoring it in place) is no second open.
        tab = viewsTab(viewsSrc, a);
        tab.load();
        tab.tick(3000);
        tab.swap(b);
        tab.tick(2001);
        assert.deepStrictEqual(tab.reading(idA), [0, 3], "A's clock stops when A is left");
        tab.tick(6000);
        tab.swap(b);
        tab.tick(2001);
        assert.deepStrictEqual(tab.reading(idB), [0, 5], 'B opened once');
        tab.tick(60000);
        tab.hide();
        assert.deepStrictEqual(tab.reading(idA), [0, 3], 'nothing more for A');
        assert.deepStrictEqual(tab.reading(idB), [0, 5, 60, 70]);

        // A move from a page that opens nothing (the home) opens the entity page; leaving it for the home stops it.
        tab = viewsTab(viewsSrc, home);
        tab.load();
        tab.tick(2000);
        assert.deepStrictEqual(tab.sent.filter((x) => x.how === 'open'), [], 'the home opens nothing');
        tab.swap(a);
        tab.tick(2001);
        tab.swap(home);
        tab.tick(30000);
        tab.hide();
        assert.deepStrictEqual(tab.reading(idA), [0, 2]);
    } finally { await h.stop(); }
});
