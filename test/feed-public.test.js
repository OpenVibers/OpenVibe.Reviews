'use strict';
/**
 * The site's own feed list (plan §10c feed coverage v2): GET /api/v1/feed/public serves the newest
 * published member reviews through openvibe-shared/feed-source, so Network's one reader picks Reviews
 * up with no change there. Removed reviews never appear; the list is public, ETag-cached.
 */
const assert = require('assert');
const { boot, req, suite, createEntity } = require('./helpers');

const t = suite('feed-public');

t('newest published member review is listed anonymously; a removed one is not; ETag answers 304', async () => {
    const h = await boot();
    try {
        const e = await createEntity(h, { name: 'Portal 2', kind: 'game' });
        const now = Date.now();
        const insert = (id, author, title, status, ago) => h.db.prepare(
            `INSERT INTO review_member_reviews (id, entity_id, author, author_name, rating, title, body, relation, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(id, e.id, author, 'Feed Author', 5, title, 'Still the co-op standard years later.', null, status, now - ago, now - ago);
        await insert('rev_feed00000000000000000001', 'usr_feedauthor000000000001', 'Co-op aged perfectly', 'published', 2 * 86_400_000);
        await insert('rev_feed00000000000000000002', 'usr_feedauthor000000000002', 'Withdrawn praise', 'removed', 86_400_000);

        const r = await req(h, 'GET', '/api/v1/feed/public');
        assert.strictEqual(r.status, 200, r.text.slice(0, 300));
        assert.strictEqual(r.headers.get('access-control-allow-origin'), '*');
        assert.strictEqual(r.json.site, 'reviews');
        assert.strictEqual(r.json.items.length, 1, JSON.stringify(r.json.items.map((i) => i.id)));
        const [item] = r.json.items;
        assert.strictEqual(item.id, 'rev_feed00000000000000000001');
        assert.strictEqual(item.type, 'review');
        assert.strictEqual(item.kind, 'post'); // KINDS has no 'review'; type carries it
        assert.strictEqual(item.title, 'Co-op aged perfectly');
        assert.strictEqual(item.url, `https://openvibe.reviews/e/${e.slug}`);
        assert.strictEqual(item.actor?.name, 'Feed Author');
        assert.ok(Number.isFinite(Date.parse(item.at)), item.at);
        assert.ok(!r.text.includes('Withdrawn praise'), 'removed reviews are not feed items');

        const etag = r.headers.get('etag');
        assert.ok(etag, 'an ETag rides the list (Network re-reads it every pass)');
        const again = await req(h, 'GET', '/api/v1/feed/public', { headers: { 'if-none-match': etag } });
        assert.strictEqual(again.status, 304);
    } finally { await h.stop(); }
});

t('withdrawal after syndication: removed, deactivated and erased reviews leave the list by id', async () => {
    const h = await boot();
    try {
        const e = await createEntity(h, { name: 'Half-Life 2', kind: 'game' });
        const now = Date.now();
        const insert = (id, author, title, ago) => h.db.prepare(
            `INSERT INTO review_member_reviews (id, entity_id, author, author_name, rating, title, body, relation, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?)`,
        ).run(id, e.id, author, 'Feed Author', 5, title, 'words', null, now - ago, now - ago);
        await insert('rev_feed00000000000000000011', 'usr_feedauthor000000000009', 'Oldest praise', 3 * 86_400_000);
        await insert('rev_feed00000000000000000012', 'usr_feedauthor000000000008', 'Middle praise', 2 * 86_400_000);
        await insert('rev_feed00000000000000000013', 'usr_feedauthor000000000007', 'Newest praise', 86_400_000);
        const ids = async () => (await req(h, 'GET', '/api/v1/feed/public')).json.items.map((i) => i.id).sort();
        assert.deepStrictEqual(await ids(), ['rev_feed00000000000000000011', 'rev_feed00000000000000000012', 'rev_feed00000000000000000013']);
        // Middle-of-window takedown (author/editor removal flips status): only that id leaves.
        h.db.prepare("UPDATE review_member_reviews SET status = 'removed' WHERE id = 'rev_feed00000000000000000012'").run();
        assert.deepStrictEqual(await ids(), ['rev_feed00000000000000000011', 'rev_feed00000000000000000013'], 'middle review retracts by id');
        // The oldest entry leaving moves the window's lower bound: it must still leave.
        h.db.prepare("UPDATE review_member_reviews SET status = 'removed' WHERE id = 'rev_feed00000000000000000011'").run();
        assert.deepStrictEqual(await ids(), ['rev_feed00000000000000000013'], 'oldest review retracts');
        // Entity deactivation drops its remaining reviews from the syndicated list.
        h.db.prepare("UPDATE review_entities SET state = 'deleted' WHERE id = ?").run(e.id);
        assert.deepStrictEqual(await ids(), [], 'deactivated entity syndications retract');
        // Erasure deletes the rows outright; nothing resurrects.
        h.db.prepare("UPDATE review_entities SET state = 'active' WHERE id = ?").run(e.id);
        h.db.prepare('DELETE FROM review_member_reviews WHERE author = ?').run('usr_feedauthor000000000007');
        assert.deepStrictEqual(await ids(), [], 'erased reviews stay gone');
    } finally { await h.stop(); }
});
