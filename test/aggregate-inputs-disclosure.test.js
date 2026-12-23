'use strict';
// The "Signal IDs" disclosure keeps a visible closed/open cue and a 44px tap target on every pointer,
// long IDs wrap, and each listed ID is an in-page anchor to a signal row that exists (no JavaScript).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const views = require('../server/render/views');
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'reviews.css'), 'utf8');

const esc = (s) => s.replace(/[.[\]()>+~*]/g, '\\$&');
const rule = (sel) => { const m = css.match(new RegExp(`(?:^|\\n)${esc(sel)} \\{([^}]*)\\}`)); return m ? m[1] : ''; };

assert.ok(/display: flex/.test(rule('.rv-agg-inputs summary')), 'summary is a row');
assert.ok(/content: '\\25B8'/.test(rule('.rv-agg-inputs summary::before')), 'closed cue is drawn outside any touch-only media query');
assert.ok(/content: '\\25BE'/.test(rule('.rv-agg-inputs details[open] > summary::before')), 'open cue differs from closed');
assert.ok(/outline:/.test(rule('.rv-agg-inputs summary:focus-visible')), 'keyboard focus is visible');
const coarse = css.match(/@media \(pointer: coarse\) \{ \.rv-agg-inputs summary \{([^}]*)\} \}/);
assert.ok(coarse && /min-height: 44px/.test(coarse[1]), 'tap target is 44px on touch');
assert.ok(!/display:/.test(coarse[1]), 'the cue does not depend on a touch-only display change');
assert.ok(/overflow-wrap: anywhere/.test(rule('.rv-agg-inputs details p')), 'long IDs wrap');

const long = 'sig_' + 'x'.repeat(120);
const mk = (id) => ({ signal_id: id, type: 'recommendation', status: 'active', source_key: 'steam-reviews-1', provenance: {}, value: { recommend: true } });
const signals = [mk(long), mk('sig_b')];
const inputs = signals.map((s) => s.signal_id);
const html = String(views.aggregateSection({
    aggregate: { revision: 1, computed_at: '2026-10-22T00:00:00Z', result: {
        components: { recommendation: { percent: 100, positive: 2, total: 2, inputs } }, inputs, sources: ['steam-reviews-1'],
        observed: { earliest: '2026-10-14T00:00:00Z', latest: '2026-10-22T00:00:00Z' }, method: 'reviews-aggregate@1',
        computation: ['recommendation: 2 of 2'], excluded: [] } },
    signals, inactive_signals: [],
}));
assert.ok(/<details><summary>Signal IDs<\/summary>/.test(html), 'a closed details with a text summary, no script needed');
assert.ok(!/<script/.test(html), 'no script');
for (const id of inputs) {
    assert.ok(html.includes(`<a href="#${id}">${id}</a>`), `${id} is shown whole and linked`);
    const row = String(views.signalRow({ ...mk(id), type: 'recommendation_tally', fields: { positive: 1, total: 1 }, provenance: { source_name: 'Steam', retrieved_at: '2026-12-01T00:00:00Z' } }));
    assert.ok(row.includes(`id="${id}"`), `${id} has a signal row to land on`);
}
console.log('aggregate inputs disclosure: ok');
