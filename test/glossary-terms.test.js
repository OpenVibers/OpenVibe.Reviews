'use strict';
/**
 * /glossary (plan-link-graph-1218 piece 7, Reviews): the per-site glossary page rendered from the
 * network term registry. The registry client caches by TTL, serves its last good entry when a refresh
 * fails, and propagates the failure when it has nothing — the page then answers an honest 503.
 * Entries without a label or an https target never reach the page.
 */
const assert = require('assert');
const http = require('http');
const { boot, req, suite } = require('./helpers');
const { createTermsClient, cleanTerm, MAX_ALIASES } = require('../server/reviews/terms');
const views = require('../server/render/views');

const TERMS = {
    version: '2026-12-19.1',
    terms: [
        { id: 't1', label: 'OpenVibe.Live', url: 'https://openvibe.live/', summary: 'Watch streams live.', site: 'live', kind: 'site', aliases: ['Live'] },
        { id: 't2', label: 'WebRTC', url: 'https://openvibe.wiki/s/openvibe/webrtc', summary: 'Real-time media in the browser.', site: 'wiki', kind: 'concept', aliases: [] },
        { id: 't3', label: 'javascript:alert(1)', url: 'javascript:alert(1)', kind: 'concept' },
        { id: 't4', label: '', url: 'https://openvibe.live/no-label', kind: 'site' },
        'not-an-object',
    ],
};
const jsonRes = (body, ok = true, status = 200) => ({ ok, status, json: async () => body });

const t = suite('glossary-terms');

t('cleanTerm and the TTL client: filter, cache, stale-on-error, propagate-with-nothing', async () => {
    assert.equal(cleanTerm(null), null);
    assert.equal(cleanTerm({ label: 'X', url: 'javascript:alert(1)' }), null);
    assert.equal(cleanTerm({ label: 'X', url: 'http://openvibe.live/' }), null, 'http targets are not linked');
    assert.equal(cleanTerm({ label: ' ', url: 'https://openvibe.live/' }), null);
    assert.deepStrictEqual(cleanTerm(TERMS.terms[0]).aliases, ['Live']);

    let now = 1000000;
    let calls = 0;
    let fail = false;
    const client = createTermsClient({
        networkUrl: 'https://network.test', ttlMs: 60000, now: () => now,
        fetchImpl: async () => { calls++; if (fail) throw new Error('registry down'); return jsonRes(TERMS); },
    });
    const first = await client.list();
    assert.equal(first.version, '2026-12-19.1');
    assert.deepStrictEqual(first.terms.map((x) => x.id), ['t1', 't2'], 'bad entries filtered');
    await client.list();
    assert.equal(calls, 1, 'fresh cache serves without fetching');
    now += 61000;
    await client.list();
    assert.equal(calls, 2, 'expired cache refetches');
    fail = true;
    now += 61000;
    assert.equal((await client.list()).terms.length, 2, 'failed refresh serves the last good entry');
    const empty = createTermsClient({ networkUrl: 'https://network.test', fetchImpl: async () => { throw new Error('down'); } });
    await assert.rejects(empty.list(), /down/);
    const badStatus = createTermsClient({ networkUrl: 'https://network.test', fetchImpl: async () => jsonRes({}, false, 503) });
    await assert.rejects(badStatus.list(), /503/);
});

t('bounds: oversized answers and over-count lists never reach parsing or the page', async () => {
    const enc = new TextEncoder();
    const streamRes = (parts, headers = {}) => ({
        ok: true, status: 200,
        headers: { get: (k) => (k.toLowerCase() in headers ? headers[k.toLowerCase()] : null) },
        body: { getReader: () => { let i = 0; return {
            read: async () => (i < parts.length ? { done: false, value: enc.encode(parts[i++]) } : { done: true }),
            cancel: async () => {},
        }; } },
    });
    // Byte bound mid-stream: parts cross the cap before any JSON parsing happens.
    const small = createTermsClient({ networkUrl: 'https://network.test', maxBytes: 64, fetchImpl: async () => streamRes(['{"version":"v1","terms":[', 'x'.repeat(200)]) });
    await assert.rejects(small.list(), /oversized/, 'a streamed answer over the byte bound is refused');
    // Content-length fast-fail: refused without reading the body.
    let read = false;
    const heady = createTermsClient({ networkUrl: 'https://network.test', maxBytes: 64, fetchImpl: async () => { const r = streamRes(['{}'], { 'content-length': '999999' }); const orig = r.body.getReader; r.body.getReader = () => { read = true; return orig(); }; return r; } });
    await assert.rejects(heady.list(), /oversized/);
    assert.equal(read, false, 'an oversized content-length never opens the body');
    // An oversized refresh with a warm cache serves the last good entry, like any failed refresh.
    let now = 1000000;
    let big = false;
    const warm = createTermsClient({ networkUrl: 'https://network.test', ttlMs: 1000, maxBytes: 1000, now: () => now,
        fetchImpl: async () => (big ? streamRes(['{"terms":[' + 'x'.repeat(2000) + ']}']) : jsonRes(TERMS)) });
    assert.equal((await warm.list()).terms.length, 2);
    big = true; now += 2000;
    assert.equal((await warm.list()).terms.length, 2, 'oversized refresh falls back to the last good entry');
    // Term-count bound: a list over the cap is a bad registry answer, refused whole.
    const many = { version: 'v1', terms: [1, 2, 3].map((i) => ({ id: `t${i}`, label: `T${i}`, url: `https://x${i}.live/`, kind: 'concept' })) };
    const capped = createTermsClient({ networkUrl: 'https://network.test', maxTerms: 2, fetchImpl: async () => jsonRes(many) });
    await assert.rejects(capped.list(), /over the 2 bound/, 'a term list over the count bound is refused');
    // Alias-count bound: extras are dropped per term, the term itself survives.
    const aliased = cleanTerm({ label: 'X', url: 'https://x.live/', aliases: Array.from({ length: MAX_ALIASES + 5 }, (_, i) => `a${i}`) });
    assert.equal(aliased.aliases.length, MAX_ALIASES, 'aliases are capped per term');
    assert.equal(aliased.aliases[MAX_ALIASES - 1], `a${MAX_ALIASES - 1}`);
});

t('glossaryPage: kind order, escaping, aliases, version, empty state', async () => {
    const page = String(views.glossaryPage({ version: 'v9', terms: [
        { label: 'WebRTC', url: 'https://openvibe.wiki/s/openvibe/webrtc', summary: 'Real-time media.', site: 'wiki', kind: 'concept', aliases: [] },
        { label: 'OpenVibe.Live', url: 'https://openvibe.live/', summary: 'Watch streams live.', site: 'live', kind: 'site', aliases: ['Live'] },
        { label: '<script>alert(1)</script>', url: 'https://openvibe.live/x', summary: '', site: '', kind: 'site', aliases: [] },
    ] }));
    assert.ok(page.indexOf('>Sites<') > -1 && page.indexOf('>Sites<') < page.indexOf('>Concepts<'), 'plan kind order: sites before concepts');
    assert.ok(page.indexOf('&lt;script&gt;') > -1 && !page.includes('<script>alert(1)</script>'), 'labels are escaped');
    assert.match(page, /Also called: Live/);
    assert.match(page, /version v9/);
    assert.match(String(views.glossaryPage({ terms: [] })), /Nothing is in the network glossary yet/);
});

t('/glossary renders the stub registry anonymously, with JSON-LD', async () => {
    const stub = http.createServer((req, res) => {
        if (req.url.startsWith('/api/v1/terms')) {
            res.writeHead(200, { 'content-type': 'application/json', etag: `"${TERMS.version}"` });
            return res.end(JSON.stringify(TERMS));
        }
        res.writeHead(404).end();
    });
    await new Promise((r) => stub.listen(0, '127.0.0.1', r));
    const h = await boot({ env: { OV_NETWORK_URL: `http://127.0.0.1:${stub.address().port}` } });
    try {
        const r = await req(h, 'GET', '/glossary');
        assert.strictEqual(r.status, 200, r.text.slice(0, 300));
        assert.ok(r.text.includes('>OpenVibe.Live</a>'), 'site term linked by label');
        assert.ok(r.text.includes('https://openvibe.live/'), 'site target present');
        assert.ok(r.text.includes('WebRTC'), 'concept term listed');
        assert.ok(!r.text.includes('javascript:alert(1)'), 'non-https targets never render');
        assert.ok(r.text.includes('ItemList'), 'JSON-LD list rides the page');
    } finally {
        await h.stop();
        stub.close();
    }
});
