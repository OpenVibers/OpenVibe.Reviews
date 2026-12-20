'use strict';
/**
 * Page shell: every page is server-rendered through openvibe-publishing/layout (openvibe-shared/shell
 * page()). Robots is always explicit (from the indexability gate for entity pages, noindex for
 * editing surfaces); the document carries the SEO head, the app icon, the feed links, the OpenVibe
 * Frame (SSR footer, a <noscript> navigation) plus the Network's navbar.js/footer.js as progressive
 * enhancement.
 * Nothing on the page needs JavaScript to be read, navigated, corrected or edited.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const layout = require('openvibe-publishing/layout');
const frame = require('openvibe-shared/frame');
const seo = require('openvibe-shared/seo');
const { foldBlock } = require('./short');
const { escapeHtml: esc } = require('openvibe-publishing/ssr');

const SITE_NAME = 'OpenVibe.Reviews';
const NETWORK_URL = 'https://openvibe.network';
const SITE_SUMMARY = 'Reviews and ratings for employers, landlords, restaurants and hosts, resolved from named sources to the right entity, with provenance for every number, aggregates only when signals exist, and editor-reviewed summaries.';
const DEFAULT_DESCRIPTION = 'Reviews and ratings for employers, landlords, restaurants and hosts — every score with its source, provenance and history. Part of the OpenVibe network.';
const PUBLIC_DIR = path.join(__dirname, '..', '..', 'public');

const hashes = new Map();
function asset(rel) {
    if (!hashes.has(rel)) {
        let v = 'dev';
        try { v = crypto.createHash('sha256').update(fs.readFileSync(path.join(PUBLIC_DIR, rel))).digest('hex').slice(0, 10); } catch { /* missing asset */ }
        hashes.set(rel, v);
    }
    return `/${rel}?v=${hashes.get(rel)}`;
}
/** The ?v= this process renders for a public/ file (the static route caches only that one as immutable). */
function assetVersion(rel) { asset(rel); return hashes.get(rel); }

// The deployed release (app.js sets it from openvibe-shared/release): openvibe-shared/boost swaps a page in place only
// between pages of the same release, and does a normal load across a deploy.
let RELEASE = 'dev';
function setRelease(id) { if (id) RELEASE = String(id); }

const LINKS = [
    { label: 'Reviews', href: '/', key: 'home' },
    { label: 'Write a review', href: '/review', key: 'review' },
    { label: 'My reviews', href: '/mine', key: 'mine' },
    { label: 'Every review site', href: '/everywhere', key: 'everywhere' },
    { label: 'How it works', href: '/about', key: 'about' },
];

function navConfig(o, config) {
    return {
        service: 'reviews',
        apiBase: NETWORK_URL,
        links: LINKS.map((l) => ({ label: l.label, href: l.href, active: o.active === l.key })),
        history: { type: 'page', title: o.title || SITE_NAME },
        silentLogin: `${config.baseUrl}/auth/login?silent=1&next={url}`,
        sessionUrl: '/auth/me',
        loginUrl: '/auth/login?next={path}',   // filled from the current page (boost moves between pages)
        logoutUrl: '/auth/logout?next={path}',   // Sign out in the shared navbar ends this site's session too
        notificationsRealtime: true,   // the bell hears new notifications over OpenVibe.Events (Shared 1.22.0)
    };
}

/**
 * o: title, description, path (canonical path), canonical (absolute, defaults to the path on this
 * site), robots or decision (the indexability gate's; one is required, there is no default that makes
 * a page indexable), head (extra head HTML), jsonLd [], body, active, actor, config, editor
 */
// The Markdown twin of this page (openvibe-shared/agent-layer): the head names it, so a reader that
// already has the HTML finds the twin from it. The twin's address is this page's own address + '.md'.
const agentHeadTags = (o) => {
    const canonical = o.canonical || (o.config && o.config.baseUrl ? `${o.config.baseUrl}${String(o.path || '/').split('?')[0]}` : null);
    return canonical ? require('openvibe-shared/agent-layer').linkHeaderTags(canonical, '/llms.txt').head : '';
};
function renderPage(o) {
    const { config } = o;
    if (!o.robots && !o.decision) throw new TypeError('renderPage needs explicit robots (or the gate decision)');
    // The front page's title says what the site is (search results show it); every other page is "<page> · OpenVibe.Reviews".
    // The site suffix is appended only when the whole title fits the 60-char budget the shared head enforces:
    // a long entity name keeps its full name instead of a clipped suffix.
    const title = o.title ? (o.title.length + SITE_NAME.length + 3 <= 60 ? `${o.title} · ${SITE_NAME}` : o.title) : o.path === '/' ? `${SITE_NAME}: employer, restaurant and landlord reviews` : SITE_NAME;
    const feedLinks = [
        seo.feedLinkTags({ rss: '/feed.xml', title: `${SITE_NAME}: published summaries (RSS)` }),
        seo.feedLinkTags({ atom: '/feed.atom', title: `${SITE_NAME}: published summaries (Atom)` }),
    ].join('\n');
    const feeds = [
        { type: 'json', title: `${SITE_NAME}: published summaries (JSON Feed)`, href: '/feed.json' },
    ];
    const actor = o.actor || { kind: 'anonymous' };
    const who = actor.kind === 'user'
        ? `<span class="rv-who">Signed in as ${esc((actor.user && (actor.user.display_name || actor.user.username)) || 'you')}</span>${o.editor ? ' · <a href="/editor">Editor desk</a>' : ''} · <a href="/auth/logout?next=${encodeURIComponent(o.path || '/')}">Sign out</a>`
        : `<a href="/auth/login?next=${encodeURIComponent(o.path || '/')}">Sign in with OpenVibe</a>`;
    return layout.renderDocument({
        site: 'reviews',
        siteName: SITE_NAME,
        lang: 'en',
        title,
        description: o.description || DEFAULT_DESCRIPTION,
        // The one-line AI summary: on the home page it becomes the ai-summary meta and the WebPage
        // JSON-LD (openvibe-publishing 1.3.0 forwards it to the shell). Other pages leave it out.
        summary: o.summary,
        canonical: o.canonical || `${config.baseUrl}${o.path || '/'}`,
        decision: o.decision,
        robots: o.robots,
        type: o.ogType || 'website',
        jsonLd: [].concat(o.jsonLd || []),
        feeds,
        iconSite: 'network',
        navbar: navConfig(o, config),
        footer: { service: 'reviews', variant: 'auto', path: o.path, mount: '#ov-footer', brandName: SITE_NAME, updates: '/updates' },   // full on the front page only (Shared 4.19)
        navLinks: LINKS.map((l) => ({ label: l.label, href: l.href })),
        home: '/',
        css: asset('css/reviews.css'),
        styles: o.styles,   // openvibe-shared stylesheet names (the home page's showcase.css)
        // This service's own extra stylesheets for one page (/everywhere's css/everywhere.css).
        // The extra head HTML: the page's own stylesheets, whatever the page passed, and the link that
        // names this page's Markdown twin (openvibe-shared/agent-layer).
        // The rules that show the picked block of a pick block are written for the page, because there is one per block.
        head: [feedLinks, o.head, (o.localStyles || []).map((rel) => `<link rel="stylesheet" href="${asset(rel)}">`).join('\n'),
            ...(o.inlineStyles || []).map((css) => `<style>${css}</style>`),
            agentHeadTags({ canonical: o.canonical || `${config.baseUrl}${o.path || '/'}` })].filter(Boolean).join('\n'),
        release: RELEASE,
        mainClass: 'rv-main',
        // The site's name is in the navbar above; this row is the site's search, and says the name only where there is no
        // navbar (without JavaScript). A page that is a search of its own (/everywhere) leaves it out: two boxes side by side
        // looked interchangeable (UI note #59, 12-08).
        header: `<header class="rv-bar"><noscript><a class="rv-brand" href="/">${SITE_NAME}</a></noscript>${o.noSearch ? '' : `<form class="rv-search" action="/search" method="get" role="search"><label for="rv-q" class="rv-sr">Search employers, landlords, restaurants and hosts</label><input id="rv-q" name="q" type="search" placeholder="An employer, landlord, restaurant or host" value="${esc(o.query || '')}"${searchTrending(o)}><button type="submit">Search</button></form>`}<noscript><span class="rv-account">${who}</span></noscript></header>`,
        body: o.body,
        // The shipped list is a part a reader rarely needs: a fold on a phone, the section it was where there is room.
        shipped: o.path === '/' ? foldBlock({ id: 'shipped', head: `<h2 id="rv-shipped-h">Recently shipped on ${SITE_NAME}</h2>`, html: frame.shipped({ service: 'reviews', title: `Recently shipped on ${SITE_NAME}` }) }) : '',
    });
}

/**
 * What the header's search box rotates (openvibe-shared ov-trending.js), so it fits the page (12-16, UI note #1270: the
 * Landlords page suggested "Good Friends Restaurant" and Updates a date): a page's own examples (a kind page: its
 * subjects' names), off where nothing fits (o.searchTrending === false), else the site's trending searches.
 */
function searchTrending(o) {
    const list = Array.isArray(o.searchExamples) ? [...new Set(o.searchExamples.map((x) => String(x || '').trim()).filter((x) => x && x.length <= 32))].slice(0, 12) : [];
    if (list.length >= 2) return ` data-ov-trending-items="${esc(JSON.stringify(list))}"`;
    return o.searchTrending === false ? ' data-ov-trending="off"' : '';
}

module.exports = { renderPage, asset, assetVersion, setRelease, SITE_NAME, SITE_SUMMARY, DEFAULT_DESCRIPTION, NETWORK_URL };
