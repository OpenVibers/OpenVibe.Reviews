'use strict';
const assert = require('assert');
const views = require('../server/render/views');
const base = { signal_id: 'sig_1', status: 'active', type: 'recommendation_tally', fields: { positive: 19, total: 20 },
  source_key: 'steam app 1794680', source_item_id: 'app 1794680', item_revision: 3,
  provenance: { source_name: 'Steam', source_homepage: 'https://store.steampowered.com/', retrieved_at: '2026-12-01T00:00:00Z', license_note: 'Public page' } };
const item = String(views.signalRow({ ...base, canonical_url: 'https://store.steampowered.com/app/1794680/' }));
assert.ok(item.includes('Steam') && item.includes('>item</a>'), 'friendly source and item link');
assert.ok(item.includes('store.steampowered.com/app/1794680'), 'validated item URL retained');
assert.ok(!item.includes('app 1794680') && !item.includes('r3'), 'raw IDs hidden');
const fallback = String(views.signalRow({ ...base, canonical_url: 'javascript:alert(1)' }));
assert.ok(fallback.includes('>source</a>'), 'fallback homepage is labelled source, not item');
assert.ok(fallback.includes('store.steampowered.com'), 'fallback URL retained');
assert.ok(!fallback.includes('javascript:alert'), 'unsafe URL rejected');
