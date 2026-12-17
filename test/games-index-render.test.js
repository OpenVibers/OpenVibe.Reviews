'use strict';
const assert = require('assert');
const views = require('../server/render/views');
const ent = { id: 'ent_game', slug: 'game', name: 'Game', kind: 'games', description: 'A game', member_count: 0, member_avg: null,
    aggregate_result: { components: { recommendation: { percent: 95, positive: 19, total: 20 } } } };
const games = String(views.kindPage({ kind: 'games', page: 1, total: 1, entities: [ent] }));
assert.ok(games.includes('From sources:'), 'Games index shows imported score');
assert.ok(games.includes('95% recommend'), 'imported recommendation is rendered');
const apps = String(views.kindPage({ kind: 'apps', page: 1, total: 1, entities: [{ ...ent, kind: 'apps' }] }));
assert.ok(!apps.includes('From sources:'), 'other kinds do not render Games-only score');
