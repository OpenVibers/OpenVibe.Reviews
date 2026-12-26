'use strict';
/**
 * Views on everything (the owner, 12-25: "add the views feature to everything else … so we can see how many engagement").
 * Every card of a public review or a reviewed thing carries its ref (data-ov-view="reviews:<kind>:<id>", the id Search
 * knows it by) and a count place in its meta line; the thing's own page has the count beside its kind and opens the ref
 * once ov-views.js is there. A review an editor removed carries neither, for anyone.
 */
const assert = require('assert');
const vm = require('vm');
const { boot, req, suite, userToken, editorToken, cookieFor, subject } = require('./helpers');

const t = suite('views-everywhere');
const BODY = 'Managers listened, the pay was on time, and the on-call rota was fair. Promotions were slow though.';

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
        assert.match(page, new RegExp(`<p class="rv-muted"><span class="rv-tag">Employer</span> <span class="rv-views" data-ov-view-count="${entityRef}" data-rv-open></span></p><script>`));
        assert.match(page, /v\.open\(\{service:s\[0\],kind:s\[1\],id:s\.slice\(2\)\.join\(':'\)\}\)/);
        assert.deepStrictEqual(cards(page, 'li'), [{ ref: anaRef, hasCount: true }]);
        assert.match(page, new RegExp(`Written here by ana · [^<]+ <span class="rv-views" data-ov-view-count></span></p>`), 'with the author and the time');

        // The home: the member review card and the board card.
        const home = (await req(h, 'GET', '/')).text;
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
    } finally { await h.stop(); }
});

/** The page's open script, run against a stub document and clock: late, twice and after the page left. */
function runOpen(script, { connected = true } = {}) {
    const timers = [];
    const attrs = { 'data-rv-open': '', 'data-ov-view-count': 'reviews:entity:ent_1' };
    const el = { isConnected: connected, getAttribute: (k) => (k in attrs ? attrs[k] : null), removeAttribute: (k) => { delete attrs[k]; } };
    const win = {
        document: { querySelector: (sel) => (sel === '[data-rv-open]' && 'data-rv-open' in attrs ? el : null) },
        setTimeout: (fn) => { timers.push(fn); return timers.length; },
    };
    win.window = win;
    const ctx = vm.createContext(win);
    const code = /<script>([\s\S]*)<\/script>/.exec(script)[1];
    return { el, ctx, run: () => vm.runInContext(code, ctx), tick: () => { const fn = timers.shift(); if (fn) fn(); return !!fn; }, pending: () => timers.length };
}

t('the page opens its ref once, after ov-views.js arrives; never for a page already left', async () => {
    const h = await boot();
    try {
        assert.strictEqual((await req(h, 'POST', '/review', { cookie: cookieFor(userToken({ subject: subject(), username: 'ana' })), form: { kind: 'employer', name: 'Acme Corp' } })).status, 303);
        const page = (await req(h, 'GET', '/e/acme-corp')).text;
        const script = /<script>\(function\(\)\{var el=document\.querySelector\('\[data-rv-open\]'\)[\s\S]*?<\/script>/.exec(page)[0];

        // ov-views.js comes later than the page: it opens once, with the ref the header names.
        const a = runOpen(script);
        a.run();
        a.tick(); a.tick();
        const opened = [];
        a.ctx.OpenVibeViews = { open: (ref) => opened.push(JSON.parse(JSON.stringify(ref))) };
        a.tick();
        assert.deepStrictEqual(opened, [{ service: 'reviews', kind: 'entity', id: 'ent_1' }]);
        assert.strictEqual(a.pending(), 0, 'no more tries once opened');
        // The same script run again on the same page (a second swap) opens nothing more.
        a.run();
        while (a.tick());
        assert.strictEqual(opened.length, 1);

        // The page was left before ov-views.js arrived: nothing is opened for it.
        const b = runOpen(script);
        const late = [];
        b.run();
        b.el.isConnected = false;
        b.ctx.OpenVibeViews = { open: (ref) => late.push(ref) };
        while (b.tick());
        assert.deepStrictEqual(late, []);

        // ov-views.js never comes: it gives up (80 tries), and nothing throws.
        const c = runOpen(script);
        c.run();
        let tries = 0;
        while (c.tick()) tries++;
        assert.strictEqual(tries, 79);
    } finally { await h.stop(); }
});
