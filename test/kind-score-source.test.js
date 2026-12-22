'use strict';
// The Games list names the source of an imported score and says the share covers only the reviews read:
// "Steam: 93.7% of 159 reviews read recommend", never "From sources:" or the ingest name with its app id.
const assert = require('assert');
const views = require('../server/render/views');

const steamName = 'Steam user review signals: Vampire Survivors (app 1794680)';
const ids = Array.from({ length: 159 }, (_, i) => `sig_${i}`);
const single = {
    components: { recommendation: { percent: 93.7, positive: 149, total: 159, inputs: ids } },
    inputs: ids.map((id) => ({ signal_id: id, type: 'recommendation', source_key: 'steam-reviews-1794680' })),
    sources: ['steam-reviews-1794680'],
};
const row = (over) => ({ id: 'ent_1', slug: 'vampire-survivors', name: 'Vampire Survivors', kind: 'game', member_count: 0, member_avg: null, ...over });
const render = (entities) => String(views.kindPage({ kind: 'game', page: 1, total: entities.length, entities }));

const page = render([row({ aggregate_result: single, aggregate_sources: [{ key: 'steam-reviews-1794680', name: steamName }] })]);
assert.ok(page.includes('Steam: 93.7% of 159 reviews read recommend'), 'the source is named and the share is scoped to what was read');
assert.ok(!page.includes('From sources'), 'no unnamed "From sources:" label');
assert.ok(!page.includes('app 1794680') && !page.includes('user review signals'), 'the ingest name never reaches the list');

// A source's own totals are its count, not reviews this site read.
const tally = {
    components: { recommendation: { percent: 97.1, positive: 971, total: 1000, inputs: ['sig_t'] } },
    inputs: [{ signal_id: 'sig_t', type: 'recommendation_tally', source_key: 'steam-reviews-1794680' }],
    sources: ['steam-reviews-1794680'],
};
const tallyPage = render([row({ aggregate_result: tally, aggregate_sources: [{ key: 'steam-reviews-1794680', name: steamName }] })]);
assert.ok(tallyPage.includes('Steam: 97.1% of 1,000 reviews recommend'), tallyPage.match(/Steam:[^<]*/));
assert.ok(!tallyPage.includes('reviews read'), 'a source tally is not called reviews read');

// A rating, and a source with no recorded name: the plain label from its key, never the key itself.
const rated = {
    components: { rating: { percent: 84, count: 2, on_scale: { value: 4.2, best: 5 }, inputs: ['sig_a', 'sig_b'] } },
    inputs: [{ signal_id: 'sig_a', type: 'rating' }, { signal_id: 'sig_b', type: 'rating' }],
    sources: ['steam-reviews-42'],
};
const ratedPage = render([row({ aggregate_result: rated })]);
assert.ok(ratedPage.includes('Steam: 4.2 / 5 average of 2 ratings read'), ratedPage.match(/Steam:[^<]*/));
assert.ok(!ratedPage.includes('steam-reviews-42'), 'the raw source key stays off the page');

// No score: nothing is shown, and member reviews stay their own line.
const none = render([row({ aggregate_result: null })]);
assert.ok(!none.includes('read recommend') && none.includes('No member reviews yet'));
// per-component-provenance: a share from one source and an average from another each name only their own source.
const mixed = {
    components: {
        recommendation: { percent: 75, positive: 3, total: 4, inputs: ['r1', 'r2', 'r3', 'r4'] },
        rating: { percent: 80, count: 2, on_scale: { value: 4, best: 5 }, inputs: ['g1', 'g2'] },
    },
    inputs: [
        ...['r1', 'r2', 'r3', 'r4'].map((id) => ({ signal_id: id, type: 'recommendation', source_key: 'steam-reviews-1794680' })),
        ...['g1', 'g2'].map((id) => ({ signal_id: id, type: 'rating', source_key: 'dummy-ratings', rating_value: 4, rating_best: 5, rating_count: 1 })),
    ],
    sources: ['dummy-ratings', 'steam-reviews-1794680'],
};
const mixedPage = render([row({ aggregate_result: mixed, aggregate_sources: [{ key: 'dummy-ratings', name: 'Dummy Ratings: game scores' }, { key: 'steam-reviews-1794680', name: steamName }] })]);
assert.ok(mixedPage.includes('Steam: 75% of 4 reviews read recommend · Dummy Ratings: 4 / 5 average of 2 ratings read'), mixedPage.match(/(Steam|Dummy)[^<]*/));
assert.ok(!mixedPage.includes('Dummy Ratings, Steam') && !mixedPage.includes('Steam, Dummy Ratings'), 'no score is labelled with a source it did not come from');

// rounded-vs-exact-endpoints: 1 or 4,999 of 5,000 round to 0% / 100% but are not none / all; exact 0 and 5,000 stay plain.
const share = (positive, percent) => {
    const rid = Array.from({ length: 3 }, (_, i) => `t${i}`);
    return {
        components: { recommendation: { percent, positive, total: 5000, inputs: rid } },
        inputs: rid.map((id) => ({ signal_id: id, type: 'recommendation_tally', source_key: 'steam-reviews-1794680' })),
        sources: ['steam-reviews-1794680'],
    };
};
const scoreOf = (result) => (render([row({ aggregate_result: result })]).match(/Steam:[^<]*/) || [''])[0];
assert.strictEqual(scoreOf(share(1, 0)), 'Steam: 1 of 5,000 reviews recommend (under 0.1%)');
assert.strictEqual(scoreOf(share(4999, 100)), 'Steam: 4,999 of 5,000 reviews recommend (over 99.9%)');
assert.strictEqual(scoreOf(share(0, 0)), 'Steam: 0% of 5,000 reviews recommend');
assert.strictEqual(scoreOf(share(5000, 100)), 'Steam: 100% of 5,000 reviews recommend');
// An average that rounds to the top of its scale without every rating there is not shown as perfect.
const top = (value) => ({
    components: { rating: { percent: 100, count: 1000, on_scale: { value: 5, best: 5 }, inputs: ['a'] } },
    inputs: [{ signal_id: 'a', type: 'rating_aggregate', source_key: 'steam-reviews-1794680', rating_value: value, rating_best: 5, rating_count: 1000 }],
    sources: ['steam-reviews-1794680'],
});
assert.strictEqual(scoreOf(top(4.998)), 'Steam: just under 5 / 5 average of 1,000 ratings');
assert.strictEqual(scoreOf(top(5)), 'Steam: 5 / 5 average of 1,000 ratings');
console.log('kind-score-source: ok');
