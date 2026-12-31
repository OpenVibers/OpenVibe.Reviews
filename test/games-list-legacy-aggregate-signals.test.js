'use strict';
// The Games list recovers an older aggregate's bare input IDs from the signals, as a game's own page and its JSON
// twin do. Without it a row shows a plain figure with no source and nothing about what was read: a bare "5 / 5".
const assert = require('assert');
const views = require('../server/render/views');
const { boot, req, baseItem, importItem, createEntity, suite } = require('./helpers');

const t = suite('games-list-legacy-aggregate-signals');

const steamName = 'Steam user review signals: Vampire Survivors (app 1794680)';
const sources = [{ key: 'steam-reviews-1794680', name: steamName }, { key: 'dummy-ratings', name: 'Dummy Ratings: game scores' }];
const signals = [
    { signal_id: 'sig_a', type: 'rating', source_key: 'steam-reviews-1794680' },
    { signal_id: 'sig_b', type: 'rating', source_key: 'dummy-ratings' },
];
// An aggregate written before inputs carried their type and source: two ratings read, both at the top of the scale.
const legacy = {
    components: { rating: { percent: 100, count: 2, on_scale: { value: 5, best: 5 }, inputs: ['sig_a', 'sig_b'] } },
    inputs: ['sig_a', 'sig_b'],
    sources: ['dummy-ratings', 'steam-reviews-1794680'],
};
const row = (over) => ({ id: 'ent_1', slug: 'vampire-survivors', name: 'Vampire Survivors', kind: 'game', member_count: 0, member_avg: null, ...over });
// The row's score line: the span after the member line. The row must be there, or a missing score would pass for nothing.
const rowOf = (html, slug) => {
    const found = (html.match(new RegExp(`<li\\b[^>]*><a href="/e/${slug}">[\\s\\S]*?</li>`)) || [])[0];
    assert.ok(found, `the Games list has a row for ${slug}`);
    return found;
};
const lineOf = (html, slug) => ((rowOf(html, slug).match(/ · <span class="rv-muted">([^<]*)<\/span>/) || [])[1] || '').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

t('a list row built from the stored aggregate names each source and says the ratings were read', () => {
    const page = String(views.kindPage({ kind: 'game', page: 1, total: 1,
        entities: [row({ aggregate_result: legacy, aggregate_sources: sources, aggregate_signals: signals })] }));
    assert.strictEqual(lineOf(page, 'vampire-survivors'), 'Steam, Dummy Ratings: 5 / 5 average of 2 ratings read');
    assert.ok(!page.includes('app 1794680') && !page.includes('user review signals'), 'never the ingest name');
    // An input whose signal is gone keeps the plain words it had: nothing is invented for it.
    const partial = String(views.kindPage({ kind: 'game', page: 1, total: 1,
        entities: [row({ aggregate_result: legacy, aggregate_sources: sources, aggregate_signals: [signals[0]] })] }));
    assert.strictEqual(lineOf(partial, 'vampire-survivors'), '5 / 5 average of 2 ratings');
});

t('the real /k/game route recovers an older aggregate row, word for word as the game page', async () => {
    const h = await boot();
    try {
        h.sources.addSource({ key: 'steam-reviews-portal-2', name: 'Steam user review signals: Portal 2 (app 620)', homepage_url: 'https://store.steampowered.com/app/620/', category: 'reviews' });
        h.sources.addSource({ key: 'dummy-ratings', name: 'Dummy Ratings: game scores', homepage_url: 'https://ratings.example/', category: 'reviews' });
        const e = await createEntity(h, { name: 'Portal 2', kind: 'game', aliases: [{ type: 'source', value: 'steam-reviews-portal-2' }, { type: 'source', value: 'dummy-ratings' }] });
        const rating = (source, identity) => baseItem({ source, kind: 'review', identity, fields: { rating: { value: 5, best: 5, worst: 1 } } });
        await importItem(h, rating('steam-reviews-portal-2', 'review-1'));
        await importItem(h, rating('dummy-ratings', 'review-2'));
        // The current aggregate, rewritten in the shape older revisions were stored in: bare signal IDs.
        const cur = await h.db.prepare('SELECT revision, result FROM review_aggregates WHERE entity_id = ? ORDER BY revision DESC LIMIT 1').get(e.id);
        const old = JSON.parse(cur.result);
        old.inputs = old.inputs.map((i) => i.signal_id);
        await h.db.prepare('INSERT INTO review_aggregates (entity_id, revision, computed_at, trigger, inputs_hash, result) VALUES (?, ?, ?, ?, ?, ?)')
            .run(e.id, Number(cur.revision) + 1, Date.now(), 'test_old_shape', 'old', JSON.stringify(old));

        const list = await req(h, 'GET', '/k/game');
        assert.strictEqual(list.status, 200, list.text);
        const line = lineOf(list.text, e.slug);
        assert.strictEqual(line, 'Steam, Dummy Ratings: 5 / 5 average of 2 ratings read');
        // The game's own page says the same words (its aggregate box, tags removed).
        const page = (await req(h, 'GET', `/e/${e.slug}`)).text;
        const box = ((page.match(/<div class="rv-agg-box">([\s\S]*?)<\/div>/) || [])[1] || '').replace(/<[^>]+>/g, '');
        assert.ok(box.includes(line), `the list and the page agree: ${box}`);
        assert.ok(!list.text.includes('steam-reviews-portal-2') && !list.text.includes('dummy-ratings'), 'the raw source keys stay off the page');
    } finally { await h.stop(); }
});
