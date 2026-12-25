'use strict';
/**
 * Public routes are useful without JavaScript, editors work with plain form posts, and structured
 * data never claims a rating nobody gave here: the page's AggregateRating is the members' own reviews,
 * never a score read from a source, and Product / Review JSON-LD is absent without signals or members.
 */
const assert = require('assert');

function assertSitemapLastmods(xml, tag = 'url') {
    const entries = [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))];
    for (const [, body] of entries) {
        const match = /<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/.exec(body);
        assert.ok(match, body);
        assert.strictEqual(new Date(match[1]).toISOString().slice(0, 10), match[1]);
    }
    return entries;
}

const {
    boot, req, suite, steamItem, productItem, importItem, createEntity, deliver, sourcesEvent, cookieFor, editorToken, readerToken, fakeCommunity, userToken, subject,
} = require('./helpers');

const t = suite('nojs');

const noScripts = (html) => html.replace(/<script[\s\S]*?<\/script>/g, '');
const jsonLd = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const robots = (html) => (html.match(/<meta name="robots" content="([^"]+)"/) || [])[1];

t('the Atom and RSS feeds every page names are valid, empty feeds before anything is published', async () => {
    const h = await boot();
    try {
        const atom = await req(h, 'GET', '/feed.atom');
        assert.strictEqual(atom.status, 200, atom.text);
        assert.match(atom.headers.get('content-type'), /^application\/atom\+xml/);
        assert.strictEqual(atom.headers.get('cache-control'), 'public, max-age=300');
        assert.ok(atom.headers.get('etag'), 'Atom has an ETag');
        assert.match(atom.text, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom"/);
        assert.match(atom.text, /<updated>\d{4}-\d{2}-\d{2}T[^<]+<\/updated>/, 'a real <updated>: the release commit time');
        assert.ok(!/<entry>/.test(atom.text), 'no entries');
        const rss = await req(h, 'GET', '/feed.xml');
        assert.strictEqual(rss.status, 200, rss.text);
        assert.match(rss.headers.get('content-type'), /^application\/rss\+xml/);
        assert.strictEqual(rss.headers.get('cache-control'), 'public, max-age=300');
        assert.ok(rss.headers.get('etag'), 'RSS has an ETag');
        assert.match(rss.text, /<rss version="2\.0"/);
        assert.match(rss.text, /<channel><title>OpenVibe\.Reviews: published summaries<\/title><link>http:\/\/reviews\.test\/<\/link><description>/);
        assert.ok(!rss.text.includes('<item>'));
        const cached = await req(h, 'GET', '/feed.xml', { headers: { 'if-none-match': rss.headers.get('etag') } });
        assert.strictEqual(cached.status, 304, 'If-None-Match revalidates with 304');
        for (const p of ['/', '/about']) {
            const page = (await req(h, 'GET', p)).text;
            assert.ok(page.includes('<link rel="alternate" type="application/rss+xml" title="OpenVibe.Reviews: published summaries (RSS)" href="/feed.xml">'), `${p}: RSS head link`);
            assert.ok(page.includes('<link rel="alternate" type="application/atom+xml" title="OpenVibe.Reviews: published summaries (Atom)" href="/feed.atom">'), `${p}: Atom head link`);
        }
        assert.ok((await req(h, 'GET', '/llms.txt')).text.includes('- [Feeds](http://reviews.test/feed.xml): RSS and Atom (http://reviews.test/feed.atom)'), 'llms.txt has the Feeds line');
    } finally { await h.stop(); }
});

t('a source rating is shown on the page but never published as its AggregateRating', async () => {
    const h = await boot();
    try {
        const e = await createEntity(h, { name: 'Widget 3000', kind: 'product', aliases: [{ type: 'url', value: 'https://shop.example/p/widget' }] });
        let page = await req(h, 'GET', `/e/${e.slug}`);
        assert.strictEqual(page.status, 200);
        let ld = jsonLd(page.text);
        assert.deepStrictEqual(ld.map((x) => x['@type']), ['BreadcrumbList']);
        assert.ok(!/AggregateRating|"Product"|ratingValue|reviewRating/.test(page.text));
        assert.match(noScripts(page.text), /No aggregate\./);
        assert.strictEqual(robots(page.text), 'noindex, follow', 'thin and unsourced');

        const item = productItem({ value: 4.4, best: 5, count: 321 });
        await importItem(h, item);
        page = await req(h, 'GET', `/e/${e.slug}`);
        ld = jsonLd(page.text);
        assert.deepStrictEqual(ld.map((x) => x['@type']), ['BreadcrumbList'], 'the shop\'s 4.4 is not this page\'s rating');
        assert.ok(!/AggregateRating|ratingValue/.test(page.text));
        const visible = noScripts(page.text);
        assert.match(visible, /Source: <strong>4\.4 \/ 5<\/strong> average of 321 ratings</);
        assert.ok(!page.text.includes(item.id));

        await deliver(h, sourcesEvent('sources.item.removed', h.sources.remove(item.id, 'takedown'), { reason: 'takedown' }));
        page = await req(h, 'GET', `/e/${e.slug}`);
        assert.ok(!/AggregateRating|"Product"|ratingValue/.test(page.text), 'gone with the signal');
        assert.match(noScripts(page.text), /No aggregate\./);
        const json = await req(h, 'GET', `/e/${e.slug}.json`);
        assert.strictEqual(json.json.aggregate, null);
        assert.strictEqual(json.json.signals.length, 0);
        assert.strictEqual(json.json.inactive_signals[0].status, 'withdrawn');
    } finally { await h.stop(); }
});

t('a Steam share stays on the page with its source; the AggregateRating is the members\' own reviews only', async () => {
    const h = await boot();
    try {
        const e = await createEntity(h, { name: 'Portal 2', kind: 'game', aliases: [{ type: 'source', value: 'steam-reviews-portal-2' }] });
        for (const v of [true, true, true, false]) await importItem(h, steamItem({ votedUp: v }));
        let page = await req(h, 'GET', `/e/${e.slug}`);
        assert.deepStrictEqual(jsonLd(page.text).map((x) => x['@type']), ['BreadcrumbList'], 'Steam\'s 75% of the reviews read is not this page\'s rating');
        assert.ok(!/AggregateRating|ratingValue/.test(page.text));
        assert.match(noScripts(page.text), /Steam: <strong>75%<\/strong> of 4 reviews read recommend · 4 bought on Steam/);
        assert.ok(!/★/.test(page.text));

        // Two members review it: the page's rating is theirs (1–5, their count), with Steam's share still beside it.
        const body = 'The puzzles build on each other well, the co-op levels are the best part, and it still runs fine.';
        for (const [name, rating] of [['ana', '5'], ['ben', '4']]) {
            const r = await req(h, 'POST', `/e/${e.slug}/reviews`, { cookie: cookieFor(userToken({ subject: subject(), username: name })), form: { rating, title: 'Worth it', body } });
            assert.strictEqual(r.status, 303, r.text);
        }
        page = await req(h, 'GET', `/e/${e.slug}`);
        const ld = jsonLd(page.text);
        const games = ld.filter((x) => x['@type'] === 'VideoGame');
        assert.strictEqual(games.length, 1);
        assert.deepStrictEqual(games[0].aggregateRating, { '@type': 'AggregateRating', ratingValue: 4.5, ratingCount: 2, bestRating: 5, worstRating: 1 });
        assert.strictEqual((page.text.match(/"AggregateRating"/g) || []).length, 1, 'one rating, and not Steam\'s');
        assert.ok(!/"ratingValue":75|"bestRating":100/.test(page.text));
        assert.match(noScripts(page.text), /Steam: <strong>75%<\/strong> of 4 reviews read recommend · 4 bought on Steam/, 'the Steam share is still shown, with its source');
    } finally { await h.stop(); }
});

t('every public page reads without JavaScript; sitemaps, feeds and robots follow the gate', async () => {
    const h = await boot({ community: fakeCommunity() });
    try {
        const home0 = await req(h, 'GET', '/');
        assert.match(noScripts(home0.text), /Nothing yet\./, 'nothing seeded');
        const e = await createEntity(h, { name: 'Portal 2', kind: 'game', description: 'A puzzle game.', aliases: [{ type: 'source', value: 'steam-reviews-portal-2' }] });
        for (const v of [true, false]) await importItem(h, steamItem({ votedUp: v }));
        const sig = await h.db.prepare('SELECT id, recommended FROM review_signals').all();
        let sm = await req(h, 'GET', '/sitemaps/entities-1.xml');
        assert.ok(!sm.text.includes(`/e/${e.slug}`), 'thin: not in the sitemap');
        await req(h, 'POST', `/api/v1/entities/${e.slug}/summary/revisions`, { token: editorToken(), body: {
            overview: 'In the small recent sample Reviews has read, opinion is split evenly between players who recommend it and players who do not, which says more about the sample than the game.',
            overview_signals: sig.map((s) => s.id),
            pros: [{ text: 'Half of the sample recommends it', signals: sig.filter((s) => s.recommended).map((s) => s.id) }],
            cons: [{ text: 'Half does not', signals: sig.filter((s) => !s.recommended).map((s) => s.id) }], publish: true,
        } });
        const page = await req(h, 'GET', `/e/${e.slug}`);
        assert.strictEqual(robots(page.text), 'index, follow');
        assert.strictEqual(page.headers.get('cache-control'), 'public, max-age=60, stale-while-revalidate=3600');
        const text = noScripts(page.text);
        for (const needle of ['Portal 2', 'Steam: <strong>50%</strong> of 2 reviews read recommend', 'Half of the sample recommends it', 'Steam · read', 'Steam', 'How this score was worked out', '/history', '/correct', 'Discussion']) assert.ok(text.includes(needle), needle);
        assert.ok(jsonLd(page.text).some((x) => x['@type'] === 'Review'));
        sm = await req(h, 'GET', '/sitemaps/entities-1.xml');
        assert.ok(sm.text.includes(`http://reviews.test/e/${e.slug}`));
        assertSitemapLastmods(sm.text);
        const entityRow = await h.db.prepare('SELECT updated_at FROM review_entities WHERE id = ?').get(e.id);
        assert.ok(sm.text.includes(`<lastmod>${new Date(entityRow.updated_at).toISOString().slice(0, 10)}</lastmod>`));
        const idx = await req(h, 'GET', '/sitemap.xml');
        assert.match(idx.text, /sitemaps\/entities-1\.xml/);
        assertSitemapLastmods(idx.text, 'sitemap');
        const ownPages = (await req(h, 'GET', '/sitemaps/pages.xml')).text;
        assertSitemapLastmods(ownPages);
        // 12-15: Updates, Everywhere and each kind page with something in it are listed, each under its own address.
        for (const p of ['/updates', '/everywhere', '/k/game']) assert.ok(ownPages.includes(`/${p.slice(1)}</loc>`), `${p} in the pages sitemap`);
        assert.ok(!ownPages.includes('/k/landlord</loc>'), 'not a kind with nothing in it');
        const atom = await req(h, 'GET', '/feed.atom');
        assert.strictEqual(atom.status, 200);
        assert.match(atom.text, /Portal 2: summary/);
        const rss = await req(h, 'GET', '/feed.xml');
        assert.strictEqual(rss.status, 200);
        assert.match(rss.text, /<item><title>Portal 2: summary<\/title><link>[^<]*\/e\/[^<]+#summary<\/link>/);
        assert.match(rss.text, /<description>[^<]+<\/description><pubDate>/);
        const feed = await req(h, 'GET', '/feed.json');
        assert.strictEqual(JSON.parse(feed.text).items.length, 1);
        const rb = await req(h, 'GET', '/robots.txt');
        assert.match(rb.text, /Sitemap: http:\/\/reviews\.test\/sitemap\.xml/);
        assert.match(rb.text, /Disallow: \/editor/);
        const llmsText = (await req(h, 'GET', '/llms.txt')).text;
        assert.match(llmsText, /OpenVibe\.Reviews/);
        assert.ok(llmsText.includes('(http://reviews.test/index.md)'), 'home link points at its Markdown twin');
        assert.ok(llmsText.includes('\n## Optional\n'), 'llms.txt has an Optional section');
        for (const p of ['/', '/about', `/e/${e.slug}/history`, `/e/${e.slug}/summary/1`, '/search?q=portal']) {
            const r = await req(h, 'GET', p);
            assert.strictEqual(r.status, 200, p);
            assert.ok(noScripts(r.text).includes('<main id="main"'), p);
        }
        assert.match(noScripts((await req(h, 'GET', '/search?q=portal')).text), /Portal 2/);
        assert.match(noScripts((await req(h, 'GET', '/')).text), /Portal 2/);

        // Discussion through Community: a person comments with a plain form post.
        const c = await req(h, 'POST', `/e/${e.slug}/discuss`, { cookie: cookieFor(readerToken()), form: { message: 'Is the co-op counted here?' } });
        assert.strictEqual(c.status, 303);
        const after = await req(h, 'GET', `/e/${e.slug}`, { cookie: cookieFor(readerToken()) });
        assert.match(after.text, /Is the co-op counted here\?/);
        // Referenced, not duplicated: the comment text exists in Community only.
        for (const { name } of await h.db.prepare("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema()").all()) {
            for (const row of await h.db.prepare(`SELECT * FROM "${name}"`).all()) assert.ok(!JSON.stringify(row).includes('co-op counted'), `comment text copied into ${name}`);
        }
    } finally { await h.stop(); }
});

t('/llms-full.txt carries only indexable reviews and the home page an AI summary', async () => {
    const h = await boot();
    try {
        const e = await createEntity(h, { name: 'Portal 2', kind: 'game', aliases: [{ type: 'source', value: 'steam-reviews-portal-2' }] });
        await importItem(h, steamItem({ votedUp: true }));
        const thin = await createEntity(h, { name: 'Thin Widget', kind: 'product' });
        const sig = await h.db.prepare('SELECT id FROM review_signals').all();
        const pub = await req(h, 'POST', `/api/v1/entities/${e.slug}/summary/revisions`, { token: editorToken(), body: {
            overview: 'One recent review recommends it, which is the whole sample Reviews has read so far and says nothing about the game beyond that.',
            overview_signals: sig.map((s) => s.id),
            publish: true,
        } });
        assert.strictEqual(pub.status, 201, pub.text.slice(0, 300));

        const full = await req(h, 'GET', '/llms-full.txt');
        assert.strictEqual(full.status, 200);
        assert.match(full.headers.get('content-type'), /^text\/plain/);
        assert.strictEqual(full.headers.get('cache-control'), 'public, max-age=3600, stale-while-revalidate=3600');
        assert.ok(full.text.includes('OpenVibe.Reviews'), 'the llms.txt header');
        assert.ok(full.text.length >= 500, `real content, not a stub (${full.text.length} characters)`);
        for (const p of ['/', '/about', '/updates', '/everywhere', '/review', '/e/:slug', '/k/:kind', '/terms', '/privacy', '/dmca']) {
            assert.ok(full.text.includes(`http://reviews.test${p}`), `llms-full.txt names the public route ${p}`);
        }
        assert.ok(full.text.includes(`http://reviews.test/e/${e.slug}`), 'an indexable review is listed');
        assert.match(full.text, /One recent review recommends it/, 'its short summary is the text');
        assert.ok(!full.text.includes(`/e/${thin.slug}`), 'a thin, non-indexable review is never listed');
        assert.ok(Buffer.byteLength(full.text) <= 512 * 1024, 'stays within maxBytes');

        const home = await req(h, 'GET', '/');
        assert.match(home.text, /<meta name="ai-summary" content="Reviews and ratings for employers/);
        assert.match(home.text, /"@type":"WebPage"/, 'the home WebPage JSON-LD');
        // Parity: the JSON-LD descriptions, the ai-summary meta and the llms.txt summary line are one text.
        const { SITE_SUMMARY } = require('../server/render/layout');
        const blocks = jsonLd(home.text).flatMap((b) => (b['@graph'] || [b]));
        for (const type of ['WebSite', 'WebPage']) {
            const node = blocks.find((b) => b['@type'] === type);
            assert.ok(node, `${type} JSON-LD node present`);
            assert.strictEqual(node.description, SITE_SUMMARY, `${type} description is the shared summary`);
        }
        const aiSummary = (home.text.match(/<meta name="ai-summary" content="([^"]*)"/) || [])[1];
        assert.strictEqual(aiSummary, SITE_SUMMARY, 'ai-summary meta is the shared summary');
        const llms = await req(h, 'GET', '/llms.txt');
        // The quote belongs in the introduction, immediately after the title — a matching
        // quote buried under Optional (or duplicated there) must fail, not pass on includes.
        const llmsLines = llms.text.split('\n');
        const titleIdx = llmsLines.findIndex((l) => l.startsWith('# '));
        assert.ok(titleIdx >= 0, 'llms.txt opens with its title');
        const introLine = llmsLines.slice(titleIdx + 1).find((l) => l.trim() !== '');
        assert.strictEqual(introLine, `> ${SITE_SUMMARY}`, 'llms.txt introduction line right after the title is the shared summary');
        assert.strictEqual(llmsLines.filter((l) => l === `> ${SITE_SUMMARY}`).length, 1, 'the shared summary quote appears once, in the introduction');
    } finally { await h.stop(); }
});

t('editors work with plain forms: create, resolve an ambiguous item, summarise, merge, split, correct', async () => {
    const h = await boot();
    try {
        const ed = cookieFor(editorToken());
        // Readers do not get the editor desk.
        assert.strictEqual((await req(h, 'GET', '/editor', { cookie: cookieFor(readerToken()) })).status, 403);
        assert.strictEqual((await req(h, 'GET', '/editor')).status, 401);

        const made = await req(h, 'POST', '/editor/entities/new', { cookie: ed, form: { name: 'Widget 3000', kind: 'product', alias_gtin: '0012345678905' } });
        assert.strictEqual(made.status, 303);
        assert.strictEqual(made.headers.get('location'), '/e/widget-3000/edit');
        // A shop item that names the product but carries no identifier Reviews knows: name only → ambiguous.
        const it = productItem({ url: 'https://another.example/w3000', title: 'Widget 3000', source: 'another-shop' });
        const imp = await importItem(h, it);
        assert.strictEqual(imp.item.resolution, 'ambiguous');
        assert.strictEqual(imp.item.resolution_rule, 'name_only');
        const desk = await req(h, 'GET', '/editor', { cookie: ed });
        assert.match(noScripts(desk.text), new RegExp(it.id));
        const form = await req(h, 'GET', `/editor/items/${it.id}`, { cookie: ed });
        assert.match(form.text, /<form method="post" action="\/editor\/items\//);
        const res = await req(h, 'POST', `/editor/items/${it.id}`, { cookie: ed, form: { action: 'resolve', entity: 'widget-3000', add_alias: 'url' } });
        assert.strictEqual(res.status, 303);
        const sig = await h.db.prepare("SELECT id FROM review_signals WHERE status = 'active'").get();
        assert.ok(sig, 'confirmed → signal');
        assert.strictEqual((await h.db.prepare('SELECT resolution_rule, resolved_by FROM review_source_items WHERE id = ?').get(it.id)).resolution_rule, 'editor');

        const edit = await req(h, 'GET', '/e/widget-3000/edit', { cookie: ed });
        assert.match(edit.text, new RegExp(`<option value="${sig.id}"`));
        const saved = await req(h, 'POST', '/e/widget-3000/summary', { cookie: ed, form: { overview: 'One shop listing rates it.', overview_signals: sig.id, pro_text_0: 'Well rated at one shop', pro_signals_0: sig.id, expected_revision: '0', publish: '1' } });
        assert.strictEqual(saved.status, 303, saved.text.slice(0, 300));
        assert.match(noScripts((await req(h, 'GET', '/e/widget-3000')).text), /Well rated at one shop/);

        const other = await createEntity(h, { name: 'Widget 3000 (2024)', kind: 'product' });
        const m = await req(h, 'POST', `/e/${other.slug}/merge`, { cookie: ed, form: { into: 'widget-3000', note: 'same product' } });
        assert.strictEqual(m.status, 303);
        assert.strictEqual((await req(h, 'GET', `/e/${other.slug}`)).status, 301);
        const s = await req(h, 'POST', `/e/${other.slug}/split`, { cookie: ed, form: { note: 'not the same after all' } });
        assert.strictEqual(s.status, 303);
        assert.strictEqual((await req(h, 'GET', `/e/${other.slug}`)).status, 200);

        // Rename keeps the old address working.
        const rn = await req(h, 'POST', '/e/widget-3000/edit', { cookie: ed, form: { action: 'details', name: 'Widget 3000', slug: 'widget-3000-classic', kind: 'product', description: '' } });
        assert.strictEqual(rn.status, 303);
        const old = await req(h, 'GET', '/e/widget-3000/history');
        assert.strictEqual(old.status, 301);
        assert.strictEqual(old.headers.get('location'), '/e/widget-3000-classic/history');

        // A reader sends a correction with a form; anonymous people are asked to sign in.
        assert.strictEqual((await req(h, 'GET', '/e/widget-3000-classic/correct')).status, 401);
        const cor = await req(h, 'POST', '/e/widget-3000-classic/correct', { cookie: cookieFor(readerToken()), form: { target_type: 'signal', target_id: sig.id, body: 'That listing is for the older model.' } });
        assert.strictEqual(cor.status, 201);
        assert.strictEqual((await h.db.prepare("SELECT COUNT(*) AS n FROM review_corrections WHERE status = 'open'").get()).n, 1);
        // Cross-site posts are refused.
        const xs = await req(h, 'POST', '/e/widget-3000-classic/correct', { cookie: cookieFor(readerToken()), headers: { Origin: 'https://evil.example' }, form: { target_type: 'entity', body: 'cross-site attempt here' } });
        assert.strictEqual(xs.status, 403);
    } finally { await h.stop(); }
});
