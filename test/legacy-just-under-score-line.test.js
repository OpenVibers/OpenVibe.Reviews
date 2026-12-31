'use strict';
// An older aggregate stored its inputs as bare signal IDs. The Games list and /e/:slug.json recover each input's type
// and source from the signals; they must recover its rating and scale too, or an average that rounds to the top of the
// scale reads as a plain "5 / 5" while the game's own page says "just under 5 / 5".
const assert = require('assert');
const views = require('../server/render/views');
const { boot, req, baseItem, importItem, createEntity, suite } = require('./helpers');

const t = suite('legacy-just-under-score-line');

const sources = [{ key: 'steam-reviews-portal-2', name: 'Steam user review signals: Portal 2 (app 620)' }, { key: 'dummy-ratings', name: 'Dummy Ratings: game scores' }];
// Three ratings read on a 5-point scale, one just below the top: the average rounds to 5 / 5.
const legacy = {
    components: { rating: { percent: 99.9, count: 3, on_scale: { value: 5, best: 5 }, inputs: ['sig_a', 'sig_b', 'sig_c'] } },
    inputs: ['sig_a', 'sig_b', 'sig_c'],
    sources: ['dummy-ratings', 'steam-reviews-portal-2'],
};
const signal = (id, value, over) => ({ signal_id: id, type: 'rating', source_key: 'steam-reviews-portal-2', rating_value: value, rating_best: 5, ...over });
const TOP = 'Steam, Dummy Ratings: 5 / 5 average of 3 ratings read';
const UNDER = 'Steam, Dummy Ratings: just under 5 / 5 average of 3 ratings read';
// The row's score line: the span after the member line. The row must be there, or a missing score would pass for nothing.
const lineOf = (html, slug) => {
    const row = (html.match(new RegExp(`<li\\b[^>]*><a href="/e/${slug}">[\\s\\S]*?</li>`)) || [])[0];
    assert.ok(row, `the Games list has a row for ${slug}`);
    return ((row.match(/ · <span class="rv-muted">([^<]*)<\/span>/) || [])[1] || '').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
};

t('a row built from an older aggregate says the game page\'s words: just under the top of the scale', () => {
    const signals = [signal('sig_a', 4.99), signal('sig_b', 5), signal('sig_c', 5, { source_key: 'dummy-ratings' })];
    assert.strictEqual(views.kindScoreText(legacy, sources, signals), UNDER);
    // Every rating at the top: nothing to say.
    assert.strictEqual(views.kindScoreText(legacy, sources, signals.map((s) => ({ ...s, rating_value: 5 }))), TOP);
    // A signal that states no scale: nothing is invented for it.
    assert.strictEqual(views.kindScoreText(legacy, sources, signals.map((s) => ({ ...s, rating_best: null }))), TOP);
    // An input that already records its own rating keeps it.
    const recorded = [{ signal_id: 'sig_a', type: 'rating', source_key: 'steam-reviews-portal-2', rating_value: 5, rating_best: 5 }, 'sig_b', 'sig_c'];
    assert.strictEqual(views.kindScoreText({ ...legacy, inputs: recorded }, sources, signals), TOP);
});

t('the real /k/game list and /e/:slug.json say what the game page says', async () => {
    const h = await boot();
    try {
        h.sources.addSource({ key: 'steam-reviews-portal-2', name: 'Steam user review signals: Portal 2 (app 620)', homepage_url: 'https://store.steampowered.com/app/620/', category: 'reviews' });
        h.sources.addSource({ key: 'dummy-ratings', name: 'Dummy Ratings: game scores', homepage_url: 'https://ratings.example/', category: 'reviews' });
        const e = await createEntity(h, { name: 'Portal 2', kind: 'game', aliases: [{ type: 'source', value: 'steam-reviews-portal-2' }, { type: 'source', value: 'dummy-ratings' }] });
        const rating = (source, identity, value) => baseItem({ source, kind: 'review', identity, fields: { rating: { value, best: 5, worst: 1 } } });
        await importItem(h, rating('steam-reviews-portal-2', 'review-1', 4.99));
        await importItem(h, rating('steam-reviews-portal-2', 'review-2', 5));
        await importItem(h, rating('dummy-ratings', 'review-3', 5));
        // The current aggregate, rewritten in the shape older revisions were stored in: bare signal IDs.
        const cur = await h.db.prepare('SELECT revision, result FROM review_aggregates WHERE entity_id = ? ORDER BY revision DESC LIMIT 1').get(e.id);
        const old = JSON.parse(cur.result);
        old.inputs = old.inputs.map((i) => i.signal_id);
        await h.db.prepare('INSERT INTO review_aggregates (entity_id, revision, computed_at, trigger, inputs_hash, result) VALUES (?, ?, ?, ?, ?, ?)')
            .run(e.id, Number(cur.revision) + 1, Date.now(), 'test_old_shape', 'old', JSON.stringify(old));

        const page = (await req(h, 'GET', `/e/${e.slug}`)).text;
        const box = ((page.match(/<div class="rv-agg-box">([\s\S]*?)<\/div>/) || [])[1] || '').replace(/<[^>]+>/g, '');
        assert.ok(box.includes('just under 5 / 5 average of 3 ratings read'), `the game page says it: ${box}`);
        const list = await req(h, 'GET', '/k/game');
        assert.strictEqual(list.status, 200, list.text);
        assert.strictEqual(lineOf(list.text, e.slug), UNDER);
        const json = (await req(h, 'GET', `/e/${e.slug}.json`)).json;
        assert.strictEqual(json.aggregate.score_line, UNDER, JSON.stringify(json.aggregate && json.aggregate.score_line));
        assert.ok(!list.text.includes('steam-reviews-portal-2') && !list.text.includes('dummy-ratings'), 'the raw source keys stay off the page');
    } finally { await h.stop(); }
});
