'use strict';
// Task BD: Reviews MCP discovery, command-line recipes executed on fixtures, and llms agent links.
const assert = require('assert');
const { execFileSync } = require('child_process');
const { boot, req, steamItem, importItem, createEntity, editorToken } = require('./helpers');

const jq = (selector, body) => JSON.parse(execFileSync('jq', ['-c', selector], { input: body, encoding: 'utf8' }).trim());

let failures = 0;
async function check(name, fn) {
    try { await fn(); process.stdout.write(`  ✓ ${name}\n`); }
    catch (e) { failures++; process.stdout.write(`  ✗ ${name}\n      ${(e.stack || String(e)).split('\n').slice(0, 6).join('\n      ')}\n`); }
}

(async () => {
    const h = await boot();
    try {
        const entity = await createEntity(h, { name: 'Portal 2', kind: 'game', aliases: [{ type: 'source', value: 'steam-reviews-portal-2' }] });
        await importItem(h, steamItem({ votedUp: true }));
        const sigs = await h.db.prepare("SELECT id FROM review_signals WHERE status = 'active' ORDER BY id").all();
        const published = await req(h, 'POST', `/api/v1/entities/${entity.slug}/summary/revisions`, {
            token: editorToken(),
            body: {
                overview: 'One recent review recommends it, which is the whole sample Reviews has read so far and says nothing about the game beyond that.',
                overview_signals: sigs.map((s) => s.id),
                publish: true,
            },
        });
        assert.strictEqual(published.status, 201, published.text);

        await check('MCP card and agent descriptor advertise the network MCP server', async () => {
            const agent = await req(h, 'GET', '/.well-known/agent.json');
            assert.strictEqual(agent.status, 200);
            assert.strictEqual(agent.json.id, 'reviews');
            assert.deepStrictEqual(agent.json.mcp, { transport: 'streamable-http', url: 'https://openvibe.services/mcp' });

            for (const path of ['/.well-known/mcp.json', '/.well-known/mcp']) {
                const mcp = await req(h, 'GET', path);
                assert.strictEqual(mcp.status, 200, path);
                assert.match(mcp.headers.get('content-type') || '', /^application\/json/);
                assert.strictEqual(mcp.headers.get('cache-control'), 'public, max-age=3600');
                assert.strictEqual(mcp.json.site, 'openvibe.reviews');
                assert.ok(mcp.json.servers.some((s) => s.url === 'https://openvibe.services/mcp' && s.transport === 'streamable-http'), path);
                assert.strictEqual(mcp.json.agentCard, 'https://openvibe.reviews/.well-known/agent.json');
                assert.strictEqual(mcp.json.llms, 'https://openvibe.reviews/llms.txt');
                assert.strictEqual(mcp.json.network_map, 'https://openvibe.network/llms.txt');
            }
        });

        await check('documented CLI recipes run on feed and OpenAPI fixtures plus home Markdown', async () => {
            const feedRes = await req(h, 'GET', '/feed.json');
            assert.strictEqual(feedRes.status, 200);
            const feed = feedRes.json;
            const listed = jq('.items | map({title, url})', feedRes.text);
            assert.deepStrictEqual(listed, feed.items.map(({ title, url }) => ({ title, url })), 'feed map selector matches fixture');
            assert.ok(listed.some((i) => i.title === 'Portal 2: summary'), 'published summary is in the JSON feed');
            const count = jq('.items | length', feedRes.text);
            assert.strictEqual(count, feed.items.length, 'feed length selector matches fixture');
            assert.ok(count >= 1);

            const open = await req(h, 'GET', '/openapi.json');
            assert.strictEqual(open.status, 200);
            const pathCount = jq('.paths | keys | length', open.text);
            assert.strictEqual(pathCount, Object.keys(open.json.paths || {}).length, 'OpenAPI selector matches fixture');
            assert.ok(pathCount > 0);

            const md = await req(h, 'GET', '/', { headers: { accept: 'text/markdown' } });
            assert.strictEqual(md.status, 200);
            assert.match(md.headers.get('content-type') || '', /^text\/markdown/);
            assert.ok(md.text.includes('# OpenVibe.Reviews:'), 'home Markdown twin answers with the public page');
            const html = await req(h, 'GET', '/');
            assert.strictEqual(html.status, 200);
            assert.match(html.headers.get('content-type') || '', /^text\/html/);
        });

        await check('llms.txt has one Command line block, agent links and Optional last; llms-full keeps recipes first', async () => {
            const r = await req(h, 'GET', '/llms.txt');
            assert.strictEqual(r.status, 200);
            const text = r.text;
            assert.strictEqual((text.match(/## Command line/g) || []).length, 1, 'one Command line section');
            assert.ok(text.includes('curl -fsS "http://reviews.test/feed.json" | jq \'.items | map({title, url})\''), 'feed map recipe');
            assert.ok(text.includes('curl -fsS "http://reviews.test/feed.json" | jq \'.items | length\''), 'feed count recipe');
            assert.ok(text.includes('curl -fsS "http://reviews.test/openapi.json" | jq \'.paths | keys | length\''), 'OpenAPI path recipe');
            assert.ok(text.includes('curl -fsS -H "Accept: text/markdown" "http://reviews.test/" | head -20'), 'Markdown recipe');
            assert.ok(text.includes('http://reviews.test/.well-known/agent.json'), 'agent descriptor linked');
            assert.ok(text.includes('http://reviews.test/.well-known/mcp.json'), 'MCP card linked');
            assert.ok(text.includes('http://reviews.test/openapi.json'), 'OpenAPI linked');
            assert.ok(text.includes('https://openvibe.network/agents'), 'network front door linked');
            assert.ok(text.includes('```\n\n## Optional\n'), 'Command line ends before Optional');
            assert.ok(text.includes('\n## Optional\n') && text.lastIndexOf('\n## ') === text.indexOf('\n## Optional\n'), 'Optional remains last');
            for (const p of ['http://reviews.test/auth/', 'http://reviews.test/editor', 'http://reviews.test/internal/', 'http://reviews.test/api/']) {
                assert.ok(!text.includes(p), `private path absent: ${p}`);
            }

            const full = await req(h, 'GET', '/llms-full.txt');
            assert.strictEqual(full.status, 200);
            assert.ok(Buffer.byteLength(full.text, 'utf8') <= 512 * 1024, 'within maxBytes');
            assert.strictEqual((full.text.match(/## Command line/g) || []).length, 1, 'one Command line section in full text');
            assert.ok(full.text.indexOf('## Command line') < full.text.indexOf('## Pages'), 'recipes come before page content');
            assert.ok(full.text.indexOf('## Command line') < full.text.indexOf('## Reviews'), 'recipes come before reviews');
            assert.ok(full.text.includes('curl -fsS "http://reviews.test/feed.json" | jq \'.items | map({title, url})\''), 'full text carries recipes');
            assert.ok(full.text.includes(`http://reviews.test/e/${entity.slug}`), 'indexable review remains in full text');
            assert.ok(full.text.includes('One recent review recommends it'), 'review summary text is in full text');
        });
    } finally {
        await h.stop();
    }
    if (failures) { process.stdout.write(`\n${failures} failed\n`); process.exit(1); }
    process.stdout.write('\nall passed\n');
})().catch((e) => { console.error(e); process.exit(1); });
