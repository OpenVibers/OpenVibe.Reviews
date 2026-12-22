'use strict';
/**
 * The search results page shows one search form (plan 209, a 390 px walk saw two): the page's own form keeps the
 * query, and the header search box is left out there. Other pages keep the header search.
 */
const assert = require('assert');
const { boot, req, suite, createEntity } = require('./helpers');

const t = suite('search-page');

const forms = (html) => (html.match(/<form[^>]*action="\/search"/g) || []).length;

t('/search: one search form, the page\'s own, holding the query', async () => {
    const h = await boot();
    try {
        await createEntity(h, { name: 'Widget 3000', kind: 'product', aliases: [{ type: 'url', value: 'https://shop.example/p/widget' }] });
        for (const path of ['/search', '/search?q=widget']) {
            const r = await req(h, 'GET', path);
            assert.strictEqual(r.status, 200, `${path} → ${r.status}`);
            assert.strictEqual(forms(r.text), 1, `${path}: one search form`);
            assert.ok(!r.text.includes('<form class="rv-search"'), `${path}: no header search box`);
            assert.ok(r.text.includes('<form action="/search" method="get" class="rv-form" role="search">'), `${path}: the page form is the search`);
        }
        const r = await req(h, 'GET', '/search?q=widget');
        assert.ok(r.text.includes('name="q" type="search" placeholder="An employer, landlord, restaurant or host" value="widget"'), 'the query stays in the box');
        assert.ok(r.text.includes('Widget 3000'), 'the result is listed');
        const about = await req(h, 'GET', '/about');
        assert.ok(about.text.includes('<form class="rv-search"'), 'other pages keep the header search');
    } finally { await h.stop(); }
});
