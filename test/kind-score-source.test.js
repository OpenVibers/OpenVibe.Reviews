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
console.log('kind-score-source: ok');
