'use strict';
const assert = require('assert');
const views = require('../server/render/views');
const aggregate = { components: { recommendation: { percent: 95, positive: 19, total: 20 } } };
const rows = [
  { id: 'ent_1', slug: 'game', name: 'Game', kind: 'game', member_count: 12, member_avg: 4.4, aggregate_result: aggregate },
  { id: 'ent_2', slug: 'withdrawn', name: 'Withdrawn', kind: 'game', member_count: 0, member_avg: null, aggregate_result: null },
];
const games = String(views.kindPage({ kind: 'game', page: 1, total: 2, entities: rows }));
assert.ok(games.includes('95% recommend'), 'imported score renders');
assert.ok(games.includes('12 reviews') && games.includes('4.4'), 'member score is separate');
assert.ok(!games.includes('Withdrawn</b></a><br><span class="rv-muted">No member reviews yet</span> · <span'), 'withdrawn source score stays hidden');
const apps = String(views.kindPage({ kind: 'app', page: 1, total: 1, entities: [{ ...rows[0], kind: 'app' }] }));
assert.ok(!apps.includes('From sources:'), 'other kinds do not show Games scores');
