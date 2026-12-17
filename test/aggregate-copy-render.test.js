'use strict';
const assert = require('assert');
const views = require('../server/render/views');
const sig = { signal_id: 'sig_1', source_key: 'app 1794680', provenance: { source_name: 'Steam', source_homepage: 'https://store.steampowered.com/' } };
const excludedSig = { signal_id: 'srcsig_1', source_key: 'app 1794680', provenance: { source_name: 'App Store', source_homepage: 'https://apps.apple.com/' } };
const html = String(views.aggregateSection({
  aggregate: { revision: 2, computed_at: '2026-12-01T00:00:00Z', result: {
    components: { recommendation: { percent: 95, positive: 19, total: 20, inputs: ['sig_1'] } },
    inputs: ['sig_1'], sources: ['steam'], observed: { earliest: '2025-01-01T00:00:00Z', latest: '2026-01-01T00:00:00Z' }, method: 'weighted',
    computation: ['recommendation: 19 / 20'], excluded: [{ signal_id: 'srcsig_1', reason: 'low_trust', note: '' }],
  } }, signals: [sig, excludedSig], inactive_signals: [],
}));
assert.ok(html.includes('How this score was worked out'), 'friendly heading');
assert.ok(!html.includes('Computation'), 'internal heading removed');
assert.ok(html.includes('Steam'), 'friendly source name');
assert.ok(!html.includes('app 1794680'), 'internal source key hidden');
