'use strict';
// A game's own page says what the list says: the score line at the top of the Aggregate section names its source and
// says "of N reviews read" only when every input is a single review this site read; a source's own totals keep its
// count. The figure stays large, and the purchase note stays on the line.
const assert = require('assert');
const views = require('../server/render/views');

const steamName = 'Steam user review signals: Vampire Survivors (app 1794680)';
const steam = (id, type, extra = {}) => ({ signal_id: id, type, source_key: 'steam-reviews-1794680', provenance: { source_name: steamName }, ...extra });
const section = (result, signals) => String(views.aggregateSection({
    aggregate: { revision: 1, computed_at: '2026-12-01T00:00:00Z', result: {
        inputs: [], sources: ['steam-reviews-1794680'], observed: { earliest: '2026-01-01T00:00:00Z', latest: '2026-11-01T00:00:00Z' },
        method: 'weighted', computation: ['x'], excluded: [], ...result,
    } }, signals, inactive_signals: [],
}));
const box = (page) => (page.match(/<div class="rv-agg-box">([\s\S]*?)<\/div>/) || ['', ''])[1];
const text = (s) => s.replace(/<[^>]+>/g, '');

// Single reviews read: the source, and "of 4 reviews read", with the share in large type and the purchase note kept.
const ids = ['r1', 'r2', 'r3', 'r4'];
const read = section({
    components: { recommendation: { percent: 75, positive: 3, total: 4, inputs: ids } },
    inputs: ids.map((id) => ({ signal_id: id, type: 'recommendation', source_key: 'steam-reviews-1794680' })),
}, ids.map((id) => steam(id, 'recommendation', { trust: { steam_purchase: true } })));
assert.strictEqual(text(box(read)), 'Steam: 75% of 4 reviews read recommend · 4 bought on Steam', text(box(read)));
assert.ok(box(read).includes('<strong>75%</strong>'), 'the share stays the large figure');
assert.ok(!box(read).includes('app 1794680') && !box(read).includes('user review signals'), 'never the ingest name');

// An older aggregate whose inputs are bare IDs takes the type and source from its signals.
const bare = section({
    components: { recommendation: { percent: 75, positive: 3, total: 4, inputs: ids } }, inputs: ids,
}, ids.map((id) => steam(id, 'recommendation')));
assert.strictEqual(text(box(bare)), 'Steam: 75% of 4 reviews read recommend', text(box(bare)));

// A source's own tally is its count, never "reviews read".
const tally = section({
    components: { recommendation: { percent: 97.1, positive: 971, total: 1000, inputs: ['t'] } },
    inputs: [{ signal_id: 't', type: 'recommendation_tally', source_key: 'steam-reviews-1794680' }],
}, [steam('t', 'recommendation_tally')]);
assert.strictEqual(text(box(tally)), 'Steam: 97.1% of 1,000 reviews recommend', text(box(tally)));

// Ratings read, and a share that rounds to 0% without being none: the same rules as the list.
const rated = section({
    components: { rating: { percent: 84, count: 2, on_scale: { value: 4.2, best: 5 }, inputs: ['a', 'b'] } },
    inputs: ['a', 'b'].map((id) => ({ signal_id: id, type: 'rating', source_key: 'steam-reviews-1794680', rating_value: 4, rating_best: 5 })),
}, ['a', 'b'].map((id) => steam(id, 'rating')));
assert.strictEqual(text(box(rated)), 'Steam: 4.2 / 5 average of 2 ratings read', text(box(rated)));
const near = section({
    components: { recommendation: { percent: 0, positive: 1, total: 5000, inputs: ['t'] } },
    inputs: [{ signal_id: 't', type: 'recommendation_tally', source_key: 'steam-reviews-1794680' }],
}, [steam('t', 'recommendation_tally')]);
assert.strictEqual(text(box(near)), 'Steam: 1 of 5,000 reviews recommend (under 0.1%)', text(box(near)));

// Two sources: each line names only its own.
const mixed = section({
    components: {
        recommendation: { percent: 75, positive: 3, total: 4, inputs: ids },
        rating: { percent: 80, count: 2, on_scale: { value: 4, best: 5 }, inputs: ['g1', 'g2'] },
    },
    inputs: [
        ...ids.map((id) => ({ signal_id: id, type: 'recommendation', source_key: 'steam-reviews-1794680' })),
        ...['g1', 'g2'].map((id) => ({ signal_id: id, type: 'rating', source_key: 'dummy-ratings', rating_value: 4, rating_best: 5 })),
    ],
    sources: ['dummy-ratings', 'steam-reviews-1794680'],
}, [...ids.map((id) => steam(id, 'recommendation')), ...['g1', 'g2'].map((id) => ({ signal_id: id, type: 'rating', source_key: 'dummy-ratings', provenance: { source_name: 'Dummy Ratings: game scores' } }))]);
assert.deepStrictEqual(box(mixed).match(/<p class="rv-agg">[\s\S]*?<\/p>/g).map(text),
    ['Steam: 75% of 4 reviews read recommend', 'Dummy Ratings: 4 / 5 average of 2 ratings read']);

// The list and the page agree word for word.
const listRow = String(views.kindPage({ kind: 'game', page: 1, total: 1, entities: [{ id: 'e', slug: 'v', name: 'V', kind: 'game', member_count: 0,
    aggregate_result: { components: { recommendation: { percent: 75, positive: 3, total: 4, inputs: ids } }, inputs: ids.map((id) => ({ signal_id: id, type: 'recommendation', source_key: 'steam-reviews-1794680' })), sources: ['steam-reviews-1794680'] },
    aggregate_sources: [{ key: 'steam-reviews-1794680', name: steamName }] }] }));
assert.ok(listRow.includes('Steam: 75% of 4 reviews read recommend'), 'the list wording is unchanged');
console.log('aggregate-score-line-source: ok');
