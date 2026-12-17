'use strict';
const assert = require('assert');
const views = require('../server/render/views');
const sig = { signal_id: 'srcsig_1', source_key: 'app 1794680' };
const html = String(views.aggregateSection({
  aggregate: { revision: 2, computed_at: '2026-12-01T00:00:00Z', result: {
    components: { recommendation: { percent: 95, positive: 19, total: 20 } },
    inputs: [{ signal_id: 'sig_1' }], sources: ['steam'], observed: { earliest: '2025-01-01T00:00:00Z', latest: '2026-01-01T00:00:00Z' }, method: 'weighted',
    computation: ['recommendation: 19 / 20'], excluded: [{ signal_id: 'srcsig_1', reason: 'low_trust', note: '' }],
  } },
  signals: [sig], inactive_signals: [],
}));
assert.ok(html.includes('How this score was worked out'), 'public wording replaces Computation');
assert.ok(!html.includes('Computation'), 'internal heading removed');
assert.ok(!html.includes('app 1794680'), 'source app id not shown in excluded inputs');
