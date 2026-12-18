'use strict';
const assert = require('assert');
const views = require('../server/render/views');
const row = { id: 'ent_1', slug: 'restaurant', name: 'A restaurant', kind: 'restaurant', member_count: 0, member_avg: null, inspected_on: '2026-10-15', grade: 'A' };
const page = String(views.kindPage({ kind: 'restaurant', page: 1, total: 1, entities: [row] }));
assert.ok(page.includes('NYC Health inspection'), 'the list names the inspecting authority');
assert.ok(/NYC Health inspection <time datetime="2026-10-15T00:00:00\.000Z">2026-10-15<\/time>, Grade A/.test(page), 'date and grade stay beside the authority');
console.log('kind-record-authority: ok');
