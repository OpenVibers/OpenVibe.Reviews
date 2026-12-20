'use strict';
/**
 * Searched titles (M6-1): the home title names what people search for (employer, restaurant and landlord
 * reviews) in place of the generic "reviews, ratings and public records"; the fallback description and
 * the llms summary lead with those same words; a long entity title keeps its full name in the title
 * fields instead of losing the site suffix to the 60-char clip. Per-entity titles live in the held
 * pages.js/views.js (Reviews #502) and are unchanged here.
 */
delete process.env.NODE_USE_ENV_PROXY;
process.env.NO_PROXY = '127.0.0.1,localhost';
const assert = require('assert');
const { boot, req } = require('./helpers');
const { renderPage, SITE_SUMMARY } = require('../server/render/layout');

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const titleOf = (html) => decode((html.match(/<title>([^<]*)<\/title>/) || [])[1] || '');
const metaOf = (html, name) => decode((html.match(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`)) || [])[1] || '');

const config = { baseUrl: 'https://openvibe.reviews' };
const page = (o) => String(renderPage({ config, robots: 'index, follow', actor: { kind: 'anonymous' }, body: '<p>x</p>', ...o }));

(async () => {
    let failed = 0;
    const check = async (name, fn) => {
        try { await fn(); console.log(`  ✓ ${name}`); }
        catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e.message}`); }
    };

    await check('the home fallback title carries the searched entity words', () => {
        const html = page({ path: '/' });
        assert.strictEqual(titleOf(html), 'OpenVibe.Reviews: employer, restaurant and landlord reviews');
        assert.ok(titleOf(html).length <= 60, `home title too long (${titleOf(html).length})`);
        assert.strictEqual(metaOf(html, 'og:title'), titleOf(html));
        assert.strictEqual(metaOf(html, 'twitter:title'), titleOf(html));
    });

    await check('the fallback description leads with the searched entity words', () => {
        const html = page({ path: '/about', title: 'How it works' });
        const desc = metaOf(html, 'description');
        assert.ok(desc.startsWith('Reviews and ratings for employers, landlords, restaurants and hosts'), desc);
        assert.ok(desc.length <= 160, `fallback description too long (${desc.length})`);
    });

    await check('a short title still carries the site suffix', () => {
        const html = page({ path: '/about', title: 'How it works' });
        assert.strictEqual(titleOf(html), 'How it works · OpenVibe.Reviews');
    });

    const LONG = 'A Very Long Named Restaurant And Catering Company LLC';
    assert.ok(LONG.length > 43 && LONG.length <= 60, `fixture entity name ${LONG.length} chars: suffix cannot fit but the name itself can`);
    await check('a long entity title keeps the full name instead of a clipped suffix', () => {
        const html = page({ path: '/e/x', title: LONG });
        assert.strictEqual(titleOf(html), LONG);
        assert.strictEqual(metaOf(html, 'og:title'), LONG);
        assert.strictEqual(metaOf(html, 'twitter:title'), LONG);
        assert.ok(titleOf(html).length <= 60, 'long title within 60 chars');
    });

    await check('the llms summary leads with the searched entity words', () => {
        assert.ok(SITE_SUMMARY.startsWith('Reviews and ratings for employers, landlords, restaurants and hosts'), SITE_SUMMARY);
    });

    const h = await boot();
    try {
        await check('served home title and llms.txt carry the searched words', async () => {
            const home = await req(h, 'GET', '/');
            assert.strictEqual(home.status, 200);
            assert.strictEqual(titleOf(home.text), 'OpenVibe.Reviews: employer, restaurant and landlord reviews');
            const llms = await req(h, 'GET', '/llms.txt');
            assert.strictEqual(llms.status, 200);
            assert.ok(llms.text.includes(`> ${SITE_SUMMARY}`), 'served summary is the layout summary verbatim');
            assert.ok(llms.text.includes('every reviewed employer, landlord, restaurant and host'), 'Start here Entities link carries a searched note');
        });
    } finally { await h.stop(); }

    await check('the AI summary fits 160 with the no-signal qualifier intact', async () => {
        assert.ok(SITE_SUMMARY.length <= 160, `ai-summary too long (${SITE_SUMMARY.length})`);
        assert.ok(SITE_SUMMARY.includes('aggregates only when signals exist'), 'qualifier present in the summary');
        const html = page({ path: '/', summary: SITE_SUMMARY });
        assert.strictEqual(metaOf(html, 'ai-summary'), SITE_SUMMARY, 'served ai-summary meta is the full summary, unclipped');
    });

    if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
    console.log('\nall passed');
})().catch((e) => { console.error(e); process.exit(1); });
