'use strict';
/**
 * Plan 208 (12-05 check at 390/1280): My reviews needed plain words for "you deleted it" versus "an editor removed it".
 * Each review you can still see has its own Delete on /mine; deleting from there comes back to /mine and says it took;
 * a review an editor removed has no Delete, says others no longer see it, and the page explains the difference.
 */
const assert = require('assert');
const { boot, req, suite, userToken, editorToken, cookieFor, subject } = require('./helpers');

const t = suite('my-reviews-delete');
const BODY = 'Managers listened, the pay was on time, and the on-call rota was fair. Promotions were slow though.';

t('My reviews: delete your own from the list; an editor removal is marked and has no Delete', async () => {
    const h = await boot();
    try {
        const ana = cookieFor(userToken({ subject: subject(), username: 'ana' }));
        const ben = cookieFor(userToken({ subject: subject(), username: 'ben' }));
        const editor = cookieFor(editorToken());
        for (const [kind, name] of [['employer', 'Acme Corp'], ['hosting', 'Fast Host']]) {
            const add = await req(h, 'POST', '/review', { cookie: ana, form: { kind, name } });
            assert.strictEqual(add.status, 303, add.text);
        }
        assert.strictEqual((await req(h, 'POST', '/e/acme-corp/reviews', { cookie: ana, form: { rating: '4', title: 'Solid place', body: BODY } })).status, 303);
        assert.strictEqual((await req(h, 'POST', '/e/fast-host/reviews', { cookie: ana, form: { rating: '2', title: 'Slow support', body: BODY } })).status, 303);
        assert.strictEqual((await req(h, 'POST', '/e/acme-corp/reviews', { cookie: ben, form: { rating: '1', title: 'Off topic', body: BODY } })).status, 303);

        // Two of ana's, each with its own Delete, and the note on what Delete and an editor's removal each do.
        const list = await req(h, 'GET', '/mine', { cookie: ana });
        assert.strictEqual(list.status, 200);
        const forms = [...list.text.matchAll(/<form method="post" action="(\/e\/[a-z-]+\/reviews\/mrv_[0-9A-Z]{26}\/remove)" class="rv-mine-del"><input type="hidden" name="back" value="mine"><button type="submit" class="rv-link-button" aria-label="Delete my review of ([^"]+)">Delete my review<\/button><\/form>/g)];
        assert.deepStrictEqual(forms.map((m) => m[2]).sort(), ['Acme Corp', 'Fast Host'], 'one Delete per review you can see');
        assert.match(list.text, /takes it down at once, for everyone, and it leaves this list/);
        assert.match(list.text, /An editor can remove a review that breaks the rules/);

        // Someone else cannot use ana's Delete.
        const acme = forms.find((m) => m[2] === 'Acme Corp')[1];
        assert.strictEqual((await req(h, 'POST', acme, { cookie: ben, form: { back: 'mine' } })).status, 403);

        // From /mine, the delete comes back to /mine and says so; the review is gone from the list and the page.
        const del = await req(h, 'POST', acme, { cookie: ana, form: { back: 'mine' } });
        assert.strictEqual(del.status, 303, del.text);
        assert.strictEqual(del.headers.get('location'), '/mine?deleted=1');
        const after = await req(h, 'GET', '/mine?deleted=1', { cookie: ana });
        assert.match(after.text, /class="rv-notice rv-ok" role="status">Your review is deleted\. No one sees it now, and it is gone from this list\./);
        assert.strictEqual((after.text.match(/class="rv-mine-row"/g) || []).length, 1, 'only Fast Host left');
        assert.ok(!after.text.includes('Solid place'));
        assert.ok(!(await req(h, 'GET', '/e/acme-corp')).text.includes('Solid place'), 'gone from the page');

        // From its own page, an author's delete says it took there too.
        const host = /action="(\/e\/fast-host\/reviews\/mrv_[0-9A-Z]{26}\/remove)"/.exec(after.text)[1];
        const own = await req(h, 'POST', host, { cookie: ana });
        assert.strictEqual(own.headers.get('location'), '/e/fast-host?deleted=1#member-reviews');
        assert.match((await req(h, 'GET', '/e/fast-host?deleted=1', { cookie: ana })).text, /Your review is deleted\. No one sees it now\./);

        // An editor removes ben's: back to the page with no "your review" notice, even if the form asked for /mine.
        const benId = /id="(mrv_[0-9A-Z]{26})"/.exec((await req(h, 'GET', '/e/acme-corp', { cookie: editor })).text)[1];
        const ed = await req(h, 'POST', `/e/acme-corp/reviews/${benId}/remove`, { cookie: editor, form: { reason: 'Not about this employer', back: 'mine' } });
        assert.strictEqual(ed.headers.get('location'), '/e/acme-corp#member-reviews');

        // Ben's list keeps it, marked, with no Delete and no word of his own delete.
        const bens = await req(h, 'GET', '/mine', { cookie: ben });
        assert.match(bens.text, /<span class="rv-tag">removed by an editor<\/span> <span class="rv-muted">Others no longer see it\.<\/span>/);
        assert.ok(!bens.text.includes('class="rv-mine-del"'), 'nothing to delete');
        assert.ok(!bens.text.includes('Your review is deleted'));
    } finally { await h.stop(); }
});

t('My reviews: a review of a merged entity is listed under the one it lives on, and its Delete works', async () => {
    const h = await boot();
    try {
        const ana = cookieFor(userToken({ subject: subject(), username: 'ana' }));
        const ben = cookieFor(userToken({ subject: subject(), username: 'ben' }));
        for (const name of ['Acme Corp', 'Acme Inc']) assert.strictEqual((await req(h, 'POST', '/review', { cookie: ana, form: { kind: 'employer', name } })).status, 303);
        assert.strictEqual((await req(h, 'POST', '/e/acme-inc/reviews', { cookie: ana, form: { rating: '4', title: 'Solid place', body: BODY } })).status, 303);
        assert.strictEqual((await req(h, 'POST', '/e/acme-inc/reviews', { cookie: ben, form: { rating: '3', title: 'Fine enough', body: BODY } })).status, 303);
        // ben's list, loaded before the merge, still names the old slug.
        const stale = /action="(\/e\/acme-inc\/reviews\/mrv_[0-9A-Z]{26}\/remove)"/.exec((await req(h, 'GET', '/mine', { cookie: ben })).text)[1];
        const m = await req(h, 'POST', '/api/v1/entities/acme-inc/merge', { token: editorToken(), body: { into: 'acme-corp', note: 'duplicate' } });
        assert.strictEqual(m.status, 200, m.text);
        assert.match((await req(h, 'GET', '/e/acme-corp')).text, /Solid place/, 'shown on the entity it was merged into');

        // The list names the entity the review now lives on; its Delete posts there, not to the slug that 301s.
        const list = await req(h, 'GET', '/mine', { cookie: ana });
        assert.ok(!list.text.includes('/e/acme-inc'), 'no merged slug in the list');
        const form = /action="(\/e\/acme-corp\/reviews\/mrv_[0-9A-Z]{26}\/remove)" class="rv-mine-del">.*?aria-label="Delete my review of Acme Corp"/.exec(list.text);
        assert.ok(form, list.text);
        const del = await req(h, 'POST', form[1], { cookie: ana, form: { back: 'mine' } });
        assert.strictEqual(del.status, 303, del.text);
        assert.strictEqual(del.headers.get('location'), '/mine?deleted=1');
        assert.ok(!(await req(h, 'GET', '/mine', { cookie: ana })).text.includes('Solid place'), 'gone from the list');
        assert.ok(!(await req(h, 'GET', '/e/acme-corp')).text.includes('Solid place'), 'gone from the page');

        // A form from before the merge still deletes, instead of a 301 the browser would turn into a GET.
        const old = await req(h, 'POST', stale, { cookie: ben, form: { back: 'mine' } });
        assert.strictEqual(old.status, 303, old.text);
        assert.strictEqual(old.headers.get('location'), '/mine?deleted=1');
        assert.ok(!(await req(h, 'GET', '/e/acme-corp')).text.includes('Fine enough'), 'ben\'s is gone too');
        // Other forms on a merged slug still redirect as before.
        assert.strictEqual((await req(h, 'POST', '/e/acme-inc/reviews', { cookie: ben, form: { rating: '3', title: 'Again', body: BODY } })).status, 301);
    } finally { await h.stop(); }
});

t('"Your review is deleted" is shown only to a signed-in person with no review there; deleting the last one reads right', async () => {
    const h = await boot();
    try {
        const ana = cookieFor(userToken({ subject: subject(), username: 'ana' }));
        const ben = cookieFor(userToken({ subject: subject(), username: 'ben' }));
        assert.strictEqual((await req(h, 'POST', '/review', { cookie: ana, form: { kind: 'hosting', name: 'Fast Host' } })).status, 303);
        assert.strictEqual((await req(h, 'POST', '/e/fast-host/reviews', { cookie: ana, form: { rating: '2', title: 'Slow support', body: BODY } })).status, 303);
        assert.strictEqual((await req(h, 'POST', '/e/fast-host/reviews', { cookie: ben, form: { rating: '5', title: 'Quick support', body: BODY } })).status, 303);

        const anon = await req(h, 'GET', '/e/fast-host?deleted=1');
        assert.strictEqual(anon.status, 200);
        assert.ok(!anon.text.includes('Your review is deleted'), 'not to someone signed out');
        assert.ok(!(await req(h, 'GET', '/e/fast-host?deleted=1', { cookie: ben })).text.includes('Your review is deleted'), 'not while your review is still up');

        // ana deletes her only review from My reviews: no "not written a review yet" under the notice, and the note stays.
        const action = /action="(\/e\/fast-host\/reviews\/mrv_[0-9A-Z]{26}\/remove)"/.exec((await req(h, 'GET', '/mine', { cookie: ana })).text)[1];
        assert.strictEqual((await req(h, 'POST', action, { cookie: ana, form: { back: 'mine' } })).headers.get('location'), '/mine?deleted=1');
        const after = await req(h, 'GET', '/mine?deleted=1', { cookie: ana });
        assert.match(after.text, /Your review is deleted\. No one sees it now, and it is gone from this list\./);
        assert.ok(!after.text.includes('You have not written a review yet'), after.text);
        assert.match(after.text, /<p class="rv-lede">You have no other reviews here now\.<\/p>/);
        assert.match(after.text, /class="rv-muted rv-mine-note"><b>Delete my review<\/b> takes it down at once/);
        assert.match((await req(h, 'GET', '/e/fast-host?deleted=1', { cookie: ana })).text, /Your review is deleted\. No one sees it now\./, 'still told on the page');
        // Someone who never wrote one still reads the plain empty state.
        const none = await req(h, 'GET', '/mine', { cookie: cookieFor(userToken({ subject: subject(), username: 'cy' })) });
        assert.match(none.text, /You have not written a review yet\./);
        assert.ok(!none.text.includes('rv-mine-note'));
    } finally { await h.stop(); }
});
