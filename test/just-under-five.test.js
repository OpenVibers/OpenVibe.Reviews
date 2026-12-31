'use strict';
// Older page aggregates store just the signal IDs. Only the inputs to the displayed score count.
const assert = require('node:assert/strict');
const { aggregateSection } = require('../server/render/views');

function line(value, { perfect = true, inputs = ['a', 'b'], percent = false } = {}) {
    const rating = { count: 2, inputs: ['a', 'b'], percent: perfect ? 100 : 96,
        on_scale: percent ? null : { value: perfect ? 5 : 4.8, best: 5 } };
    const result = { inputs, components: { rating }, sources: ['demo'], observed: {}, computation: [], excluded: [] };
    const signal = (id, v) => ({ signal_id: id, type: 'rating', source_key: 'demo',
        provenance: { source_name: 'Demo' }, rating_value: v, rating_best: 5 });
    const html = String(aggregateSection({ aggregate: { revision: 1, computed_at: '2026-12-30', result },
        signals: [signal('other', 1), signal('b', 5), signal('a', value)], inactive_signals: [] }));
    return html.match(/<p class="rv-agg">(.+?)<\/p>/)[1].replace(/<[^>]+>/g, '');
}

assert.equal(line(4.9), 'Demo: just under 5 / 5 average of 2 ratings read');
assert.equal(line(5), 'Demo: 5 / 5 average of 2 ratings read');
assert.equal(line(4.6, { perfect: false }), 'Demo: 4.8 / 5 average of 2 ratings read');
assert.equal(line(4.9, { percent: true }), 'Demo: just under 100% average of 2 ratings read');
assert.equal(line(4.9, { inputs: [{ signal_id: 'a', rating_value: 5, rating_best: 5 }, 'b'] }),
    'Demo: 5 / 5 average of 2 ratings read', 'a recorded input takes precedence over the fallback');
console.log('just-under-five: ok');
