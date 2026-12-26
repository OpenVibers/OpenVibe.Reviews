'use strict';
/**
 * Views on everything (the owner, 12-25: "add the views feature to everything else … so we can see how many engagement").
 * Every card of a public review or a reviewed thing carries its ref (data-ov-view="reviews:<kind>:<id>", the id Search
 * knows it by) and a count place in its meta line; the thing's own page has the count beside its kind and opens the ref
 * once ov-views.js is there. A review an editor removed carries neither, for anyone.
 */
const assert = require('assert');
const fs = require('fs');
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
        document: { querySelector: (sel) => (sel === '[data-rv-open]' && 'data-rv-open' in attrs ? el : null), addEventListener: () => {} },
        setTimeout: (fn) => { timers.push(fn); return timers.length; },
        addEventListener: () => {},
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


/**
 * One browser tab of an entity page: the pinned openvibe-shared ov-views.js and the page's open script on a test clock,
 * with a boost.js stand-in that keeps its contract: while it runs, a link swaps the page in place (ov:boost:before, the
 * fetch, then the old header leaves the document, the new page's inline script runs once, ov:boost:load); after
 * controller.stop() every move started is a normal load (pagehide, then a new tab), but a move already started still
 * swaps (boost.js checks stop only when a move starts). A reload is a normal load of the page shown.
 */
function entityTab(script, viewsSrc, clock, sent, { path, ref, viewsLate = false }) {
    const timers = new Map();
    let serial = 0;
    const header = (r) => {
        const attrs = { 'data-rv-open': '', 'data-ov-view-count': r };
        return { isConnected: true, getAttribute: (k) => (k in attrs ? attrs[k] : null), removeAttribute: (k) => { delete attrs[k]; } };
    };
    let current = ref ? header(ref) : null, currentRef = ref;
    const location = {
        pathname: path, search: '', hash: '', hostname: 'openvibe.reviews', reloads: 0,
        reload() {
            this.reloads++;
            if (me.gone) return;
            window.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: false }));
            me.gone = true;
            me.reloaded = entityTab(script, viewsSrc, clock, sent, { path: this.pathname, ref: currentRef });
        },
    };
    const document = Object.assign(new EventTarget(), {
        hidden: false, readyState: 'interactive',
        querySelector: (sel) => (sel === '[data-rv-open]' && current && current.getAttribute('data-rv-open') != null ? current : null),
        querySelectorAll: () => [],
        getElementById: () => null,
    });
    const boost = { stopped: false, stop() { this.stopped = true; } };
    const window = Object.assign(new EventTarget(), {
        document, location, navigator: {},
        fetch(url, opts) { sent.push(...JSON.parse(opts.body).events); return new Promise(() => {}); },
    });
    const ctx = vm.createContext({
        window, document, navigator: {}, URL, console, Date: { now: () => clock.now },
        setTimeout(fn, ms) { timers.set(++serial, { fn, at: clock.now + (ms || 0) }); return serial; },
        clearTimeout(id) { timers.delete(id); },
    });
    const pageScript = /<script>([\s\S]*)<\/script>/.exec(script)[1];
    if (!viewsLate) vm.runInContext(viewsSrc, ctx);
    if (current) vm.runInContext(pageScript, ctx);
    window.OVBoost = { controller: boost };          // boost.js is deferred: it starts at DOMContentLoaded
    document.dispatchEvent(new Event('DOMContentLoaded'));
    window.dispatchEvent(new Event('load'));
    const me = {
        window, location, boost, gone: false,
        views() { vm.runInContext(viewsSrc, ctx); },
        follow(to, nextRef) { return me.start(to, nextRef).finish(); },
        /** A click on a link: the move starts now; finish() is its fetch answering. announced: false holds ov:boost:before
         * back (boost.js first awaits route-transition.js) until announce() or finish(). */
        start(to, nextRef, { announced = true } = {}) {
            if (boost.stopped) {
                window.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: false }));
                me.gone = true;
                const next = entityTab(script, viewsSrc, clock, sent, { path: to, ref: nextRef });
                return { announce() {}, finish: () => next };
            }
            let said = false;
            const announce = () => { if (!said) { said = true; document.dispatchEvent(new Event('ov:boost:before')); } };
            if (announced) announce();
            return {
                announce,
                finish() {
                    announce();
                    location.pathname = to;
                    if (current) current.isConnected = false;
                    current = nextRef ? header(nextRef) : null;
                    currentRef = nextRef;
                    if (current) vm.runInContext(pageScript, ctx);
                    document.dispatchEvent(new Event('ov:boost:load'));
                    return me.gone ? me.reloaded : me;
                },
            };
        },
        tick(ms) {
            const until = clock.now + ms;
            for (;;) {
                const next = me.gone ? null : [...timers].filter(([, x]) => x.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
                if (!next) break;
                clock.now = next[1].at;
                timers.delete(next[0]);
                next[1].fn();
            }
            clock.now = until;
        },
    };
    return me;
}

t('opened-then-boost-away: leaving an entity page for another ends its reading clock there (review on 59ae0730)', async () => {
    const h = await boot();
    try {
        const ana = cookieFor(userToken({ subject: subject(), username: 'ana' }));
        assert.strictEqual((await req(h, 'POST', '/review', { cookie: ana, form: { kind: 'employer', name: 'Acme Corp' } })).status, 303);
        const page = (await req(h, 'GET', '/e/acme-corp')).text;
        const script = /<script>\(function\(\)\{var el=document\.querySelector\('\[data-rv-open\]'\)[\s\S]*?<\/script>/.exec(page)[0];
        const viewsSrc = fs.readFileSync(require.resolve('openvibe-shared/ov-views'), 'utf8');
        const sent = [];
        const clock = { now: 50000 };
        const reading = (id) => sent.filter((x) => x.how === 'open' && x.ref.id === id).map((x) => x.seconds);
        const A = 'reviews:entity:ent_a', B = 'reviews:entity:ent_b';

        // Open A, stay 1 s, follow a link to B and stay on B for 60 s.
        let a = entityTab(script, viewsSrc, clock, sent, { path: '/e/a', ref: A });
        a.tick(1000);
        let b = a.follow('/e/b', B);
        b.tick(60000);
        b.window.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: false }));
        assert.deepStrictEqual(reading('ent_a'), [0, 1], "A's reading clock kept counting while B was shown");
        assert.deepStrictEqual(reading('ent_b'), [0, 5, 60, 60], "B's own reading is counted");
        assert.ok(a.boost.stopped && a.gone, 'the move off a page whose reading clock runs is a normal load');

        // ov-views.js arrives after boost.js started: the open holds boost then.
        sent.length = 0;
        a = entityTab(script, viewsSrc, clock, sent, { path: '/e/a', ref: A, viewsLate: true });
        assert.ok(!a.boost.stopped, 'boost is held before anything is opened');
        a.tick(300);
        a.views();
        a.tick(300);
        assert.ok(a.boost.stopped, 'the late open left boost running');
        a.tick(2050);
        b = a.follow('/e/b', B);
        b.tick(60000);
        assert.deepStrictEqual(reading('ent_a'), [0, 2], "A's clock kept counting after a late open");

        // Reached by a boosted move from a page with no clock (home), the entity page holds boost from then on.
        sent.length = 0;
        const home = entityTab(script, viewsSrc, clock, sent, { path: '/', ref: null });
        assert.ok(!home.boost.stopped, 'a page with no reading clock stops boost');
        a = home.follow('/e/a', A);
        assert.strictEqual(a, home, 'the move from home was not boosted');
        assert.ok(home.boost.stopped, 'the swapped-in entity page left boost running');
        a.tick(3000);
        b = a.follow('/e/b', B);
        b.tick(60000);
        assert.deepStrictEqual(reading('ent_a'), [0, 3], "A's clock kept counting after a boosted swap from home");

        // Back to a page boost had pushed loads it; a step within the same page (#part) does not.
        home.location.hash = '#reviews';
        home.window.dispatchEvent(new Event('popstate'));
        assert.strictEqual(home.location.reloads, 0, 'a step within the page reloads it');
        home.location.pathname = '/';
        home.window.dispatchEvent(new Event('popstate'));
        assert.strictEqual(home.location.reloads, 1, 'Back to another page leaves the entity page shown');
    } finally { await h.stop(); }
});

t('pending-boost-before-late-open: a move under way when ov-views.js arrives ends the page\'s clock, or it never opens (review on 159c499e)', async () => {
    const h = await boot();
    try {
        const ana = cookieFor(userToken({ subject: subject(), username: 'ana' }));
        assert.strictEqual((await req(h, 'POST', '/review', { cookie: ana, form: { kind: 'employer', name: 'Acme Corp' } })).status, 303);
        const page = (await req(h, 'GET', '/e/acme-corp')).text;
        const script = /<script>\(function\(\)\{var el=document\.querySelector\('\[data-rv-open\]'\)[\s\S]*?<\/script>/.exec(page)[0];
        const viewsSrc = fs.readFileSync(require.resolve('openvibe-shared/ov-views'), 'utf8');
        const sent = [];
        const clock = { now: 90000 };
        const reading = (id) => sent.filter((x) => x.how === 'open' && x.ref.id === id).map((x) => x.seconds);
        const A = 'reviews:entity:ent_a', B = 'reviews:entity:ent_b';

        // A waits for ov-views.js; a boosted move to B starts; ov-views.js arrives while B's fetch is pending; B lands.
        let a = entityTab(script, viewsSrc, clock, sent, { path: '/e/a', ref: A, viewsLate: true });
        a.tick(300);
        let move = a.start('/e/b', B);
        a.views();
        a.tick(3000);
        assert.deepStrictEqual(reading('ent_a'), [], 'a page a move has begun to leave is not opened');
        let b = move.finish();
        assert.strictEqual(b, a, 'the move under way was a swap');
        assert.ok(b.boost.stopped, "B's open stops boost");
        b.tick(60000);
        b.window.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: false }));
        assert.deepStrictEqual(reading('ent_a'), [], 'A never counted');
        assert.deepStrictEqual(reading('ent_b'), [0, 5, 60, 60], "B's own reading is counted");
        assert.strictEqual(a.location.reloads, 0, 'no reload needed');

        // The same, but A opens before boost announces the move (it awaits route-transition.js first): the swap that
        // still lands reloads B, and that pagehide ends A's clock with A's time only; B is counted once, by its load.
        sent.length = 0;
        a = entityTab(script, viewsSrc, clock, sent, { path: '/e/a', ref: A, viewsLate: true });
        a.tick(300);
        move = a.start('/e/b', B, { announced: false });
        a.views();
        a.tick(300);
        assert.ok(a.boost.stopped, 'A opened and stopped boost');
        move.announce();
        a.tick(2000);
        b = move.finish();
        assert.strictEqual(a.location.reloads, 1, 'the swap that landed after A opened is reloaded');
        assert.ok(a.gone && b && b !== a, 'B is a fresh load');
        assert.deepStrictEqual(reading('ent_a'), [0, 2], "A's clock ends when the swap lands, with A's time");
        b.tick(60000);
        b.window.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: false }));
        assert.deepStrictEqual(reading('ent_b'), [0, 5, 60, 60], 'B counted once, by its own load');
    } finally { await h.stop(); }
});
