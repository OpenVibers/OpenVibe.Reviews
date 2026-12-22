'use strict';
/**
 * The account export's row limit (ADR-033, plan card 02 W3-RIGHTS-02): each of Reviews' own export sections keeps at
 * most the SDK's 5,000 rows, reads one more to know, and a file the limit cut is named in the part's truncated list,
 * so the person's README says which file is incomplete. Below and exactly at the limit is complete and names nothing;
 * one over names the file. Equal timestamps cut the same row every time; other people's rows never count or appear;
 * an empty section has no file; a section that fails to read sends nothing, and the redelivery sends the part.
 * Synthetic rows through the real create() handle.
 */
const assert = require('assert');
const { create } = require('../server/reviews/account-data');
const { testDb } = require('./db');
const { subject, suite } = require('./helpers');

const t = suite('account-data-cap');
const CAP = 5000;
const AT = 1767225600000; // one instant for every row: the tie key decides the cut
const quiet = { log() {}, warn() {}, error() {} };
const ids = (file) => file.content.map((r) => r.id);
const fileOf = (part, name) => part.files.find((f) => f.name === name);

t('below, at and one over the limit: only the cut files are named, the same cut every time', async () => {
    const store = await testDb();
    const db = store.db;
    try {
        const ola = subject(); // one over
        const ada = subject(); // exactly at
        const bea = subject(); // one below
        const uli = subject(); // someone else, with newer rows
        const nob = subject(); // nothing here
        // 5,001 things Ola added, and 10 that stay authorless after someone else's deletion (never anyone's export).
        await db.exec(`INSERT INTO review_entities (id, slug, name, kind, created_by, created_at, updated_at)
            SELECT 'rve_' || lpad(g::text, 5, '0'), 'thing-' || g, 'Thing ' || g, 'product', $1, $2, $2 FROM generate_series(1, ${CAP + 1}) g`, [ola, AT]);
        await db.exec(`INSERT INTO review_entities (id, slug, name, kind, created_by, created_at, updated_at)
            SELECT 'rve_x' || lpad(g::text, 4, '0'), 'kept-' || g, 'Kept ' || g, 'product', 'deleted', $1, $1 FROM generate_series(1, 10) g`, [AT + 5000]);
        const review = (who, tag, n, at) => db.exec(`INSERT INTO review_member_reviews (id, entity_id, author, rating, title, body, created_at, updated_at)
            SELECT 'rvr_${tag}_' || lpad(g::text, 5, '0'), 'rve_' || lpad(g::text, 5, '0'), $1, 4, 'Synthetic ${tag} ' || g, 'A synthetic review body.', $2, $2
            FROM generate_series(1, ${n}) g`, [who, at]);
        await review(ola, 'ola', CAP + 1, AT);
        await review(ada, 'ada', CAP, AT);
        await review(uli, 'uli', 50, AT + 1000);
        await db.exec(`INSERT INTO review_seen_ratings (id, entity_id, site, page_url, rating_value, rating_best, seen_by, seen_at)
            SELECT 'rvs_bea_' || lpad(g::text, 5, '0'), 'rve_' || lpad(g::text, 5, '0'), 'yelp', 'https://www.yelp.example/biz/' || g, 4, 5, $1, $2
            FROM generate_series(1, ${CAP - 1}) g`, [bea, AT]);
        await db.exec(`INSERT INTO review_corrections (id, entity_id, target_type, body, submitted_by, created_at)
            VALUES ('rvc_ola_1', 'rve_00001', 'entity', 'The name is spelt wrong.', $1, $2)`, [ola, AT]);
        // The editorial audit log names Ola and is kept: never an export file.
        await db.exec(`INSERT INTO review_audit (at, actor, action, entity_id) SELECT $1, $2, 'entity.create', 'rve_' || lpad(g::text, 5, '0') FROM generate_series(1, 20) g`, [AT, ola]);

        const handle = create({ db, svc: { syncIndex: async () => {} }, log: quiet });

        const over = await handle.exportPart(ola);
        assert.deepStrictEqual(over.truncated, ['reviews.json', 'added-to-review.json'], 'every cut file is named, and only those');
        const reviews = fileOf(over, 'reviews.json');
        assert.strictEqual(reviews.content.length, CAP);
        assert.strictEqual(ids(reviews)[0], `rvr_ola_${String(CAP + 1).padStart(5, '0')}`, 'newest first, the highest id first on a tie');
        assert.ok(!ids(reviews).includes('rvr_ola_00001'), 'the lowest id is the row the limit cut');
        assert.ok(ids(reviews).every((id) => id.startsWith('rvr_ola_')), 'only her own reviews');
        const added = fileOf(over, 'added-to-review.json');
        assert.strictEqual(added.content.length, CAP);
        assert.ok(ids(added).every((id) => /^rve_\d{5}$/.test(id)) && !ids(added).includes('rve_00001'), 'what she added, cut at the oldest id; no authorless rows');
        assert.strictEqual(fileOf(over, 'corrections.json').content.length, 1, 'a complete section beside cut ones');
        assert.ok(!over.files.some((f) => /audit/.test(f.name)), 'the kept audit log is no file');
        assert.ok(over.files.every((f) => !('truncated' in f)), 'the marker travels in the part, not in a file');
        assert.deepStrictEqual(ids(fileOf(await handle.exportPart(ola), 'reviews.json')), ids(reviews), 'the same cut every time');

        const at = await handle.exportPart(ada);
        assert.deepStrictEqual(at.truncated, [], 'exactly 5,000 rows is complete');
        assert.strictEqual(fileOf(at, 'reviews.json').content.length, CAP);
        assert.ok(ids(fileOf(at, 'reviews.json')).every((id) => id.startsWith('rvr_ada_')), "Uli's newer reviews neither count nor appear");

        const below = await handle.exportPart(bea);
        assert.deepStrictEqual(below.truncated, []);
        assert.deepStrictEqual(below.files.filter((f) => f.name !== 'telemetry.json').map((f) => [f.name, f.content.length]), [['ratings-from-other-sites.json', CAP - 1]], 'empty sections have no file');

        const empty = await handle.exportPart(nob);
        assert.deepStrictEqual([empty.files.length, empty.truncated], [0, []]);
    } finally { await store.close(); }
});

t('a section that fails to read sends no part; the redelivery sends it whole', async () => {
    const store = await testDb();
    const db = store.db;
    try {
        const ana = subject();
        await db.exec(`INSERT INTO review_entities (id, slug, name, kind, created_by, created_at, updated_at)
            VALUES ('rve_a', 'a', 'A', 'product', $1, $2, $2), ('rve_b', 'b', 'B', 'product', $1, $2, $2)`, [ana, AT]);
        await db.exec(`INSERT INTO review_entity_links (id, from_entity, to_entity, type, created_by, created_at)
            VALUES ('rvl_1', 'rve_a', 'rve_b', 'related', $1, $2)`, [ana, AT]);
        const sent = [];
        const send = async (path, body) => { sent.push({ path, body }); return { ok: true, status: 201 }; };
        // Inject only the failing read. The PostgreSQL fixture's runtime role cannot rename tables.
        const linksFailure = new Error('synthetic links read failure');
        let linksUnavailable = true;
        const reader = {
            ...db,
            many(sql, params) {
                if (linksUnavailable && /\bFROM review_entity_links\b/.test(sql)) throw linksFailure;
                return db.many(sql, params);
            },
        };
        const handle = create({ db: reader, svc: { syncIndex: async () => {} }, log: quiet });
        const ev = {
            event_id: 'evt_01JZ0000000000000000000E01', event_type: 'network.account.export_requested', source: 'network', version: 1,
            timestamp: new Date(AT).toISOString(), payload: { export_id: 'exp_01JZ0000000000000000000EX1', subject: ana },
        };
        await assert.rejects(() => handle.apply(ev, { send }), (err) => err === linksFailure);
        assert.strictEqual(sent.length, 0, 'no part without the links file');
        linksUnavailable = false;
        assert.strictEqual(await handle.apply(ev, { send }), 'exported');
        assert.strictEqual(sent.length, 1);
        assert.deepStrictEqual(sent[0].body.files.map((f) => f.name).filter((n) => n !== 'telemetry.json'), ['added-to-review.json', 'links.json']);
        assert.deepStrictEqual(sent[0].body.truncated, []);
    } finally { await store.close(); }
});
