'use strict';
const assert = require('assert');
const views = require('../server/render/views');
const row = String(views.signalRow({
  signal_id: 'sig_1', status: 'active', type: 'recommendation_tally', fields: { positive: 19, total: 20 },
  source_key: 'steam app 1794680', canonical_url: 'https://store.steampowered.com/app/1794680/', source_item_id: 'app 1794680', item_revision: 3,
  provenance: { source_name: 'Steam', source_homepage: 'https://store.steampowered.com/', retrieved_at: '2026-12-01T00:00:00Z', license_note: 'Public page' },
}));
assert.ok(row.includes('Steam'), 'source name still shown');
assert.ok(row.includes('store.steampowered.com/app/1794680'), 'canonical item link still shown');
assert.ok(!row.includes('steam app 1794680'), 'internal source key hidden');
assert.ok(!row.includes('r3'), 'internal item revision hidden');
