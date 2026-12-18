'use strict';
const assert = require('node:assert/strict');
const { suite, boot, req, createEntity, steamItem, importItem, editorToken, readerToken, cookieFor } = require('./helpers');

suite('public provenance')('reader HTML and JSON keep signal anchors, not private Sources identifiers', async () => {
    const h = await boot();
    try {
        const key = 'origin-sentinel-493814';
        const e = await createEntity(h, { name: 'Public Game', kind: 'game', aliases: [{ type: 'source', value: key }] });
        // An unnamed source must not borrow its internal key for the description or card.
        const item = steamItem({ source: key, canonicalUrl: 'https://example.org/a-review' });
        item.revision = 898761;
        await importItem(h, item);
        await importItem(h, h.sources.revise(item.id, { voted_up: false }));

        const page = '/e/' + e.slug;
        const cleared = text => {
            for (const sentinel of [key, key.replace(/-/g, ' '), item.id, '898761', '898762']) assert.ok(!text.includes(sentinel), sentinel);
            assert.doesNotMatch(text, /data-item-(id|revision)=|"(source_key|source_item_id|item_revision)":/);
        };
        for (const path of [page, page + '/history', page + '.json']) {
            const guest = await req(h, 'GET', path);
            assert.equal(guest.status, 200, path);
            cleared(guest.text);
        }
        const json = (await req(h, 'GET', page + '.json', { cookie: cookieFor(readerToken()) })).json;
        cleared(JSON.stringify(json));
        assert.equal(json.signals.length, 1);
        assert.equal(json.inactive_signals[0].status_reason, 'Source item revised');
        assert.equal(json.aggregate.result.inputs[0].signal_id, json.signals[0].signal_id);
        assert.equal(json.signals[0].provenance.canonical_url, item.canonical_url);
        const html = (await req(h, 'GET', page)).text;
        assert.ok(html.includes(`id="${json.signals[0].signal_id}"`), 'the citation anchor still works');

        for (const path of [page + '.json', '/api/v1/entities/' + e.slug + '/history']) {
            const editor = await req(h, 'GET', path, { cookie: cookieFor(editorToken()) });
            assert.equal(editor.status, 200);
            const live = editor.json.signals.find(s => s.status === 'active');
            assert.equal(live.provenance.source_item_id, item.id);
            assert.equal(live.provenance.source_key, key);
            assert.equal(live.provenance.item_revision, 898762);
        }
    } finally { await h.stop(); }
});
