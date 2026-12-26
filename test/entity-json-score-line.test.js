'use strict';
// The game page's JSON twin (/e/:slug.json) says the score in the Games list's words: the same source and "of N
// reviews read", where before it named the source "Source" and gave only the numbers. A source's own tally keeps its
// count, an older aggregate's bare input IDs take type and source from the signals, and a withdrawn score is null.
const assert = require('assert');
const { boot, req, steamItem, importItem, createEntity, deliver, sourcesEvent, suite } = require('./helpers');

const t = suite('entity-json-score-line');
// The game's row in the Games list (its <li> may carry attributes, such as the views ref). The row must be there: a
// missing row would read as "no score" and let the withdrawn check below pass for nothing.
const listRow = (html, slug) => {
    const row = (html.match(new RegExp(`<li\\b[^>]*><a href="/e/${slug}">[\\s\\S]*?</li>`)) || [])[0];
    assert.ok(row, `the Games list has a row for ${slug}`);
    return row;
};
const scoreOf = (row) => ((row.match(/ · <span class="rv-muted">([^<]*)<\/span>/) || [])[1] || '').replace(/&#39;/g, '\'').replace(/&amp;/g, '&');
const listLine = (html, slug) => scoreOf(listRow(html, slug));

t('the JSON twin names the source and says "of N reviews read", word for word as the Games list', async () => {
    const h = await boot();
    try {
        // A source with no recorded name: the list says "Steam" (from its key), so the JSON must not say "Source".
        const e = await createEntity(h, { name: 'Portal 2', kind: 'game', aliases: [{ type: 'source', value: 'steam-reviews-portal-2' }] });
        const items = [];
        for (const v of [true, true, true, false]) { const it = steamItem({ votedUp: v }); items.push(it); await importItem(h, it); }
        const json = (await req(h, 'GET', `/e/${e.slug}.json`)).json;
        assert.strictEqual(json.aggregate.score_line, 'Steam: 75% of 4 reviews read recommend', JSON.stringify(json.aggregate.score_line));
        assert.strictEqual(listLine((await req(h, 'GET', '/k/game')).text, e.slug), json.aggregate.score_line, 'the list and the JSON agree');
        assert.ok(!JSON.stringify(json).includes('steam-reviews-portal-2'), 'the source key stays out of the public JSON');

        // A named source: its short name, never the ingest name with its app id.
        h.sources.addSource({ key: 'steam-reviews-vampire', name: 'Steam user review signals: Vampire Survivors (app 1794680)', homepage_url: 'https://store.steampowered.com/app/1794680/', category: 'reviews' });
        const v = await createEntity(h, { name: 'Vampire Survivors', kind: 'game', aliases: [{ type: 'source', value: 'steam-reviews-vampire' }] });
        await importItem(h, steamItem({ votedUp: true, source: 'steam-reviews-vampire' }));
        const vj = (await req(h, 'GET', `/e/${v.slug}.json`)).json;
        assert.strictEqual(vj.aggregate.score_line, 'Steam: 100% of 1 review read recommend', JSON.stringify(vj.aggregate.score_line));
        assert.strictEqual(listLine((await req(h, 'GET', '/k/game')).text, v.slug), vj.aggregate.score_line);

        // An aggregate written before inputs carried their type and source (bare signal IDs) reads the same.
        const cur = await h.db.prepare('SELECT revision, result FROM review_aggregates WHERE entity_id = ? ORDER BY revision DESC LIMIT 1').get(e.id);
        const old = JSON.parse(cur.result);
        old.inputs = old.inputs.map((i) => i.signal_id);
        await h.db.prepare('INSERT INTO review_aggregates (entity_id, revision, computed_at, trigger, inputs_hash, result) VALUES (?, ?, ?, ?, ?, ?)')
            .run(e.id, Number(cur.revision) + 1, Date.now(), 'test_old_shape', 'old', JSON.stringify(old));
        const bare = (await req(h, 'GET', `/e/${e.slug}.json`)).json;
        assert.strictEqual(bare.aggregate.score_line, 'Steam: 75% of 4 reviews read recommend', JSON.stringify(bare.aggregate.score_line));

        // Every input withdrawn: a later aggregate with no score, and no line.
        for (const it of items) await deliver(h, sourcesEvent('sources.item.removed', h.sources.remove(it.id, 'takedown'), { reason: 'takedown' }));
        const gone = (await req(h, 'GET', `/e/${e.slug}.json`)).json;
        assert.ok(!gone.aggregate || gone.aggregate.score_line == null, JSON.stringify(gone.aggregate));
        const goneRow = listRow((await req(h, 'GET', '/k/game')).text, e.slug);
        assert.ok(!scoreOf(goneRow).includes('recommend'), goneRow);
        // The check can fail: the same row with a score put back into it is caught.
        const planted = goneRow.replace(/<\/li>$/, ' · <span class="rv-muted">Steam: 75% of 4 reviews read recommend</span></li>');
        assert.ok(scoreOf(planted).includes('recommend'), planted);
        assert.throws(() => listRow('<ul class="rv-kind-list"></ul>', e.slug), /has a row/);
    } finally { await h.stop(); }
});
