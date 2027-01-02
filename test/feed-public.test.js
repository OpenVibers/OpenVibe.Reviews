'use strict';
/**
 * The site's newest things in the one OpenVibe feed (plan feed coverage v2; carries over Reviews #500): GET
 * /api/v1/feed/public lists the newest published member reviews through openvibe-shared/feed-source, each with a
 * picture and a link to the review itself, newest first, paged by ?limit, so Network's reader picks Reviews up with no
 * change there. Before it the address answered 404. Only what the site shows everyone is in it.
 */
const assert = require('assert');
const { ids } = require('openvibe-contracts');
const { normaliseItem } = require('openvibe-shared/feed-source');
const { boot, req, suite, userToken, editorToken, cookieFor, subject } = require('./helpers');

const t = suite('feed-public');
// feed-source keeps only https addresses on the site's own origin, as production's is.
const ORIGIN = 'https://reviews.test';
const BODY = 'Managers listened, the pay was on time, and the on-call rota was fair. Promotions were slow though.';

async function write(h, cookie, slug, rating, title) {
    const r = await req(h, 'POST', `/e/${slug}/reviews`, { cookie, form: { rating: String(rating), title, body: BODY } });
    assert.strictEqual(r.status, 303, r.text.slice(0, 300));
}
const idOf = async (h, title) => (await h.db.prepare('SELECT id FROM review_member_reviews WHERE title = ?').get(title)).id;

t('published reviews are listed to an anon, newest first, with a picture and a link; removed ones are not', async () => {
    const h = await boot({ env: { BASE_URL: ORIGIN } });
    try {
        const ana = cookieFor(userToken({ subject: subject(), username: 'ana' }));
        const ben = cookieFor(userToken({ subject: subject(), username: 'ben' }));
        const cy = cookieFor(userToken({ subject: subject(), username: 'cy' }));
        assert.strictEqual((await req(h, 'POST', '/review', { cookie: ana, form: { kind: 'employer', name: 'Acme Corp' } })).status, 303);
        await write(h, ana, 'acme-corp', 4, 'Solid place to work');
        await new Promise((r) => setTimeout(r, 5));
        await write(h, ben, 'acme-corp', 2, 'Burned out');
        await new Promise((r) => setTimeout(r, 5));
        await write(h, cy, 'acme-corp', 1, 'Withdrawn words');
        const cyId = await idOf(h, 'Withdrawn words');
        assert.strictEqual((await req(h, 'POST', `/e/acme-corp/reviews/${cyId}/remove`, { cookie: cy })).status, 303);

        const r = await req(h, 'GET', '/api/v1/feed/public');
        assert.strictEqual(r.status, 200, r.text.slice(0, 300));
        assert.strictEqual(r.headers.get('access-control-allow-origin'), '*');
        assert.strictEqual(r.headers.get('set-cookie'), null, 'a public list starts no session');
        assert.strictEqual(r.json.site, 'reviews');
        assert.deepStrictEqual(r.json.items.map((i) => i.title), ['Acme Corp: Burned out', 'Acme Corp: Solid place to work'], 'newest first; the removed review is not listed');
        assert.ok(!r.text.includes('Withdrawn words'));
        assert.strictEqual(r.json.complete, true, 'fewer than the limit: every public review, so Network can drop what leaves');
        assert.strictEqual(r.json.total, 2);

        const benId = await idOf(h, 'Burned out');
        const [item] = r.json.items;
        assert.strictEqual(item.id, benId);
        assert.strictEqual(item.type, 'review');
        assert.strictEqual(item.kind, 'post');
        assert.strictEqual(item.url, `${ORIGIN}/e/acme-corp#${benId}`, 'the link is the review itself on its page');
        assert.strictEqual(item.view_ref, `reviews:review:${benId}`, 'the ref its card counts views under');
        assert.strictEqual(item.text, `2 of 5 stars. ${BODY}`, 'the stars and the words');
        assert.deepStrictEqual(item.actor, { name: 'ben' }, 'the shown name only, never the account id');
        assert.ok(Number.isFinite(Date.parse(item.at)), item.at);
        assert.deepStrictEqual(normaliseItem(item, { origin: ORIGIN }), item, 'the item is what Network reads, unchanged');

        // The picture is the site's share card, served by this site.
        const pic = new URL(item.picture);
        assert.strictEqual(pic.origin, ORIGIN);
        assert.ok(r.json.items.every((i) => i.picture === item.picture), 'every item has the picture');
        const img = await req(h, 'GET', pic.pathname + pic.search);
        assert.strictEqual(img.status, 200, `${pic.pathname} answers`);
        assert.match(img.headers.get('content-type'), /^image\/jpeg/);

        // Paged like every site's list: ?limit cuts it, newest first, and a cut list never claims to be whole.
        const one = await req(h, 'GET', '/api/v1/feed/public?limit=1');
        assert.deepStrictEqual(one.json.items.map((i) => i.id), [benId]);
        assert.strictEqual(one.json.complete, false);

        const etag = r.headers.get('etag');
        assert.ok(etag);
        assert.strictEqual((await req(h, 'GET', '/api/v1/feed/public', { headers: { 'if-none-match': etag } })).status, 304);
    } finally { await h.stop(); }
});

t('reviews written in the same millisecond keep one stable order between polls, so the ETag holds', async () => {
    const h = await boot({ env: { BASE_URL: ORIGIN } });
    try {
        const ana = cookieFor(userToken({ subject: subject(), username: 'ana' }));
        assert.strictEqual((await req(h, 'POST', '/review', { cookie: ana, form: { kind: 'employer', name: 'Tie Corp' } })).status, 303);
        const entity = await h.db.prepare("SELECT id FROM review_entities WHERE slug = 'tie-corp'").get();
        // Three reviews in the very same millisecond, stored smallest id first. ORDER BY created_at
        // alone leaves their order to the database; the id tiebreaker must put them id-descending,
        // the same on every poll, or the feed's order (and its ETag) flaps for anons polling it.
        const at = 1700000000000;
        const reviewIds = Array.from({ length: 3 }, () => `mrv_${ids.ulid(at)}`).sort();
        for (const [i, id] of reviewIds.entries()) {
            await h.db.prepare(`INSERT INTO review_member_reviews (id, entity_id, author, author_name, rating, title, body, created_at, updated_at)
                                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
                id, entity.id, subject(), `author${i}`, 4, `Same millisecond ${i}`, BODY, at, at);
        }
        const first = await req(h, 'GET', '/api/v1/feed/public');
        assert.strictEqual(first.status, 200, first.text.slice(0, 300));
        assert.deepStrictEqual(first.json.items.map((i) => i.id), [...reviewIds].reverse(), 'same-millisecond reviews come id-descending, not in storage order');
        const etag = first.headers.get('etag');
        assert.ok(etag);
        const second = await req(h, 'GET', '/api/v1/feed/public', { headers: { 'if-none-match': etag } });
        assert.strictEqual(second.status, 304, 'an unchanged list answers 304 to an anon polling with its ETag');
    } finally { await h.stop(); }
});

t('a deleted entity takes its reviews out of the list, and an empty list says it is whole', async () => {
    const h = await boot({ env: { BASE_URL: ORIGIN } });
    try {
        const ana = cookieFor(userToken({ subject: subject(), username: 'ana' }));
        assert.strictEqual((await req(h, 'POST', '/review', { cookie: ana, form: { kind: 'employer', name: 'Gone Corp' } })).status, 303);
        await write(h, ana, 'gone-corp', 5, 'Great until it closed');
        assert.strictEqual((await req(h, 'GET', '/api/v1/feed/public')).json.items.length, 1);

        const del = await req(h, 'DELETE', '/api/v1/entities/gone-corp', { token: editorToken(), body: { reason: 'closed for good' } });
        assert.strictEqual(del.status, 200, del.text.slice(0, 300));
        const after = await req(h, 'GET', '/api/v1/feed/public');
        assert.deepStrictEqual(after.json.items, []);
        assert.strictEqual(after.json.complete, true);
        assert.strictEqual(after.json.total, 0);
    } finally { await h.stop(); }
});
