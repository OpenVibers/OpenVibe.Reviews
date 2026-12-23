'use strict';
// "How this score was worked out" names each source once, with its signal count, instead of
// repeating the source's full ingest name (and its app id) before every one of its signals.
const assert = require('assert');
const views = require('../server/render/views');

const steamName = 'Steam user review signals: Vampire Survivors (app 1794680)';
const steam = (i) => ({ signal_id: `sig_steam_${i}`, source_key: 'steam-reviews-1794680', provenance: { source_name: steamName } });
const other = { signal_id: 'sig_other_1', source_key: 'cfpb-complaints-by-company', provenance: {} };
const signals = [steam(1), steam(2), steam(3), other];
const inputs = signals.map((s) => s.signal_id);

const html = String(views.aggregateSection({
    aggregate: { revision: 119, computed_at: '2026-10-22T00:00:00Z', result: {
        components: { recommendation: { percent: 75, positive: 3, total: 4, inputs } },
        inputs, sources: ['steam-reviews-1794680', 'cfpb-complaints-by-company'],
        observed: { earliest: '2026-10-14T00:00:00Z', latest: '2026-10-22T00:00:00Z' }, method: 'reviews-aggregate@1',
        computation: ['recommendation: 3 of 4 recommend (75%)'],
        excluded: [{ signal_id: 'sig_gone', reason: 'superseded', note: '' }],
    } },
    signals, inactive_signals: [{ signal_id: 'sig_gone', source_key: 'steam-reviews-1794680', provenance: { source_name: steamName } }],
}));

const count = (s) => html.split(s).length - 1;
assert.strictEqual(count('app 1794680'), 0, 'the ingest name with its app id never reaches the page');
assert.strictEqual(count('user review signals'), 0, 'the ingest wording is not the public label');
assert.strictEqual(count('<b>Steam</b>'), 1, 'Steam is named once for its group');
assert.ok(html.includes('<b>Steam</b> · 3 signals'), 'the Steam group says how many signals it gave');
assert.ok(/<b>CFPB<\/b> · 1 signal\s*</.test(html), 'a source with no recorded name gets its plain label and a singular count');
for (const id of inputs) assert.strictEqual(count(`href="#${id}"`), 1, `${id} stays linked once`);
assert.ok(/Steam: sig_gone/.test(html), 'a left-out signal names its source by its plain label');
console.log('aggregate inputs grouped by source: ok');
