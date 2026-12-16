'use strict';
// The header's search box rotates examples that fit the page (12-16, Codex's UI note #1270: the Landlords page suggested
// "Good Friends Restaurant", a network trending search, and Updates rotated a date from its own headings). A kind page
// gives its subjects' names (data-ov-trending-items, read by openvibe-shared ov-trending.js); Updates switches it off;
// other pages keep the site's trending searches.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { renderPage } = require('../server/render/layout');
const box = (o) => (/<input id="rv-q"[^>]*>/.exec(renderPage({ config: {}, actor: { kind: 'anonymous' }, path: '/x', title: 'T', robots: 'noindex, follow', body: '', ...o })) || [''])[0];
const kind = box({ searchExamples: ['Acme Lettings', 'Harbor "Homes"', 'Acme Lettings', ''] });
assert.match(kind, / data-ov-trending-items="\[&quot;Acme Lettings&quot;,&quot;Harbor \\&quot;Homes\\&quot;&quot;\]"/, kind);
assert.match(box({ searchTrending: false }), / data-ov-trending="off"/);
assert.doesNotMatch(box({}), /data-ov-trending/, 'the home page keeps the site\'s trending searches');
assert.doesNotMatch(box({ searchExamples: ['Only one'] }), /data-ov-trending-items/, 'one name is not a rotation');
const pages = fs.readFileSync(path.join(__dirname, '..', 'server', 'http', 'pages.js'), 'utf8');
assert.ok(pages.includes('searchExamples: (data.entities || []).map((x) => x.name),'), 'kind pages give their subjects');
assert.ok(pages.includes("path: '/updates', searchTrending: false }"), 'Updates is off');
console.log('search-examples-fit: the search box suggests what fits the page');
