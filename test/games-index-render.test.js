'use strict';
const assert = require('assert');
const views = require('../server/render/views');
const { boot, req, steamItem, importItem, createEntity, deliver, sourcesEvent, suite } = require('./helpers');

const t = suite('games-index-render');
const aggregate = { components: { recommendation: { percent: 95, positive: 19, total: 20 } } };
const rows = [
  { id: 'ent_1', slug: 'game', name: 'Game', kind: 'game', member_count: 12, member_avg: 4.4, aggregate_result: aggregate },
  { id: 'ent_2', slug: 'withdrawn', name: 'Withdrawn', kind: 'game', member_count: 0, member_avg: null, aggregate_result: null },
];

t('rendered Games rows keep imported and member scores apart', () => {
  const games = String(views.kindPage({ kind: 'game', page: 1, total: 2, entities: rows }));
  assert.ok(games.includes('95% of 20 reviews recommend'), 'imported score renders');
  assert.ok(games.includes('12 reviews') && games.includes('4.4'), 'member score is separate');
  // The withdrawn game's own row (its <li> carries the views ref) must be there before its score can be missing from it.
  const withdrawn = (games.match(/<li\b[^>]*><a href="\/e\/withdrawn">[\s\S]*?<\/li>/) || [])[0];
  assert.ok(withdrawn && withdrawn.includes('No member reviews yet'), games);
  const scored = (row) => / · <span class="rv-muted">/.test(row) || row.includes('recommend');
  assert.ok(!scored(withdrawn), `withdrawn source score stays hidden: ${withdrawn}`);
  const shown = String(views.kindPage({ kind: 'game', page: 1, total: 1, entities: [{ ...rows[1], aggregate_result: aggregate }] }));
  const shownRow = (shown.match(/<li\b[^>]*><a href="\/e\/withdrawn">[\s\S]*?<\/li>/) || [])[0];
  assert.ok(shownRow && scored(shownRow), `the check catches a score rendered in the row: ${shown}`);
  const apps = String(views.kindPage({ kind: 'app', page: 1, total: 1, entities: [{ ...rows[0], kind: 'app' }] }));
  assert.ok(!apps.includes('95% of 20 reviews'), 'other kinds do not show Games scores');
});

t('the real /k/game route hides an earlier score after a later withdrawal', async () => {
  const h = await boot();
  try {
    h.sources.addSource({ key: 'steam-reviews-vampire', name: 'Steam user review signals: Vampire Survivors (app 1794680)', homepage_url: 'https://store.steampowered.com/app/1794680/', category: 'reviews' });
    const e = await createEntity(h, { name: 'Vampire Survivors', kind: 'game', aliases: [{ type: 'source', value: 'steam-reviews-vampire' }] });
    const item = steamItem({ votedUp: true, source: 'steam-reviews-vampire' });
    const imported = await importItem(h, item);
    assert.ok(imported.signal, 'the imported item carries a signal');
    let page = await req(h, 'GET', '/k/game');
    assert.strictEqual(page.status, 200, page.text);
    assert.ok(page.text.includes(e.slug), 'the game is listed');
    assert.ok(page.text.includes('Steam: 100% of 1 review read recommend'), 'the current imported score is rendered');
    await deliver(h, sourcesEvent('sources.item.removed', h.sources.remove(item.id, 'takedown'), { reason: 'takedown' }));
    page = await req(h, 'GET', '/k/game');
    assert.strictEqual(page.status, 200, page.text);
    assert.ok(!page.text.includes('read recommend'), 'the withdrawn score stays hidden after the later null aggregate');
    assert.ok(page.text.includes('No member reviews yet'));
  } finally { await h.stop(); }
});
