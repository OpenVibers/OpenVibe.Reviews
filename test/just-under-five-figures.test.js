'use strict';
// The home board's card figure and a source's own figure print the aggregate's stored average, which is rounded to
// two decimals: 4.99 out of 5 reads as 5 out of 5. When one of the rating's own inputs is below the top of its scale
// the figure must say "just under", as the score line beside it does; when every rating is at the top it stays plain.
const assert = require('assert');
const views = require('../server/render/views');
const { boot, req, baseItem, importItem, createEntity, suite } = require('./helpers');

const t = suite('just-under-five-figures');

const ids = ['sig_a', 'sig_b', 'sig_c'];
const input = (id, value) => ({ signal_id: id, type: 'rating', source_key: 'demo', rating_value: value, rating_best: 5, rating_count: 1 });
// Three ratings on a 5-point scale, one just below the top: the stored average rounds to 5 / 5.
const result = ({ values = [4.99, 5, 5], bare = false, recommendation = false } = {}) => ({
    components: {
        ...(recommendation ? { recommendation: { percent: 100, positive: 3, total: 3, inputs: [] } } : {}),
        rating: { percent: 99.9, count: 3, on_scale: { value: 5, best: 5 }, inputs: ids },
    },
    inputs: bare ? ids : ids.map((id, i) => input(id, values[i])),
    sources: ['demo'], observed: {}, computation: [], excluded: [],
});

const textOf = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const cardOf = (html, slug = 'demo') => ((html.match(new RegExp(`<li><a class="rv-card" href="/e/${slug}"[\\s\\S]*?</a></li>`)) || [])[0] || '');
const board = (result, row = {}) => textOf(cardOf(String(views.home({
    entities: [{ entity: { id: 'ent_1', slug: 'demo', name: 'Demo', kind: 'game' }, aggregate: { revision: 1, result }, ...row }],
    total: 1, editor: false, recent: [], kinds: {}, stats: null, sites: 16, inspections: [], hazardous: [], complaints: [],
}))));

t('a card whose average only rounds to the top says just under; a real maximum stays plain', () => {
    const under = board(result());
    assert.ok(under.includes('just under 5 out of 5'), under);
    const top = board(result({ values: [5, 5, 5] }));
    assert.ok(top.includes('5 out of 5') && !top.includes('just under'), top);
});

t('missing-value: a rating whose value cannot be read decides nothing; a known one below the top still does', () => {
    // A stored input with no value and no signal to recover it from: the two readable ratings are at the top.
    for (const missing of [null, undefined, '', 'n/a', Number.NaN]) {
        const text = board(result({ values: [missing, 5, 5] }));
        assert.ok(text.includes('5 out of 5') && !text.includes('just under'), `${String(missing)}: ${text}`);
        const beside = board(result({ recommendation: true, values: [missing, 5, 5] }));
        assert.ok(beside.includes('5 / 5 from 3 ratings') && !beside.includes('just under'), `${String(missing)} beside a share: ${beside}`);
    }
    // A recovered signal that states no value, or a scale that is not a positive finite number, decides nothing either.
    const signals = ids.map((id) => input(id, 5));
    for (const odd of [{ rating_value: null }, { rating_best: 0 }, { rating_best: -5 }, { rating_best: Infinity }]) {
        const text = board(result({ bare: true }), { aggregate_signals: signals.map((s, i) => (i === 0 ? { ...s, rating_value: 4.99, ...odd } : s)) });
        assert.ok(text.includes('5 out of 5') && !text.includes('just under'), `${JSON.stringify(odd)}: ${text}`);
    }
    // Beside an unreadable one, a known 4.99 still says so; every known rating at 5 stays plain.
    assert.ok(board(result({ values: [null, 4.99, 5] })).includes('just under 5 out of 5'));
    assert.ok(board(result({ values: ['4.99', 5, 5] })).includes('just under 5 out of 5'), 'a numeric string is a known value');
    assert.ok(!board(result({ values: [5, 5, 5] })).includes('just under'));
});

t('the rating beside a recommendation share says it too', () => {
    const text = board(result({ recommendation: true }));
    assert.ok(text.includes('just under 5 / 5 from 3 ratings'), text);
    // The share is the figure there: the rating's qualifier never lands on it.
    assert.ok(text.includes('100% recommend') && !text.includes('just under 100%'), text);
    assert.ok(!board(result({ recommendation: true, values: [5, 5, 5] })).includes('just under'), 'a real maximum beside a share stays plain');
});

t('an older aggregate takes its inputs from the signals the board recovered; nothing is invented without them', () => {
    const signals = ids.map((id, i) => input(id, [4.99, 5, 5][i]));
    const recovered = board(result({ bare: true }), { aggregate_signals: signals });
    assert.ok(recovered.includes('just under 5 out of 5'), recovered);
    const stored = board(result({ bare: true }), { aggregate_signals: signals.map((s) => ({ ...s, rating_value: 5 })) });
    assert.ok(stored.includes('5 out of 5') && !stored.includes('just under'), stored);
    // A signal that states no scale, and an aggregate whose signals were not recovered: nothing is claimed.
    const noScale = board(result({ bare: true }), { aggregate_signals: signals.map((s) => ({ ...s, rating_best: null })) });
    assert.ok(noScale.includes('5 out of 5') && !noScale.includes('just under'), noScale);
    const bare = board(result({ bare: true }));
    assert.ok(bare.includes('5 out of 5') && !bare.includes('just under'), bare);
});

t('the real home page and entity page say it, for a current and for an older aggregate', async () => {
    const h = await boot();
    try {
        h.sources.addSource({ key: 'steam-reviews-portal-2', name: 'Steam user review signals: Portal 2 (app 620)', homepage_url: 'https://store.steampowered.com/app/620/', category: 'reviews' });
        const e = await createEntity(h, { name: 'Portal 2', kind: 'game', aliases: [{ type: 'source', value: 'steam-reviews-portal-2' }] });
        const rating = (identity, value) => baseItem({ source: 'steam-reviews-portal-2', kind: 'review', identity, fields: { rating: { value, best: 5, worst: 1 } } });
        await importItem(h, rating('review-1', 4.99));
        await importItem(h, rating('review-2', 5));
        await importItem(h, rating('review-3', 5));

        // The source's own figure beside the page's aggregate.
        const page = (await req(h, 'GET', `/e/${e.slug}`)).text;
        const figure = textOf(((page.match(/<p class="rv-source-figure">([\s\S]*?)<\/p>/) || [])[1] || ''));
        assert.strictEqual(figure, 'just under 5 / 5 from 3 ratings');
        const box = textOf(((page.match(/<div class="rv-agg-box">([\s\S]*?)<\/div>/) || [])[1] || ''));
        assert.ok(box.includes('just under 5 / 5 average of 3 ratings read'), `the score line beside it agrees: ${box}`);

        // The card on the home board, from the aggregate as stored now.
        const home = (await req(h, 'GET', '/')).text;
        const card = textOf(cardOf(home, e.slug));
        assert.ok(card.includes('just under 5 out of 5'), card);

        // The same card from an older aggregate, whose inputs are bare signal IDs.
        const cur = await h.db.prepare('SELECT revision, result FROM review_aggregates WHERE entity_id = ? ORDER BY revision DESC LIMIT 1').get(e.id);
        const old = JSON.parse(cur.result);
        old.inputs = old.inputs.map((i) => i.signal_id);
        await h.db.prepare('INSERT INTO review_aggregates (entity_id, revision, computed_at, trigger, inputs_hash, result) VALUES (?, ?, ?, ?, ?, ?)')
            .run(e.id, Number(cur.revision) + 1, Date.now(), 'test_old_shape', 'old', JSON.stringify(old));
        const legacyHome = (await req(h, 'GET', '/')).text;
        const legacyCard = textOf(cardOf(legacyHome, e.slug));
        assert.ok(legacyCard.includes('just under 5 out of 5'), legacyCard);
    } finally { await h.stop(); }
});
