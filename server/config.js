'use strict';
/**
 * OpenVibe.Reviews configuration. load(env) is pure so tests build their own config; the process
 * entry calls load() with process.env after dotenv.
 */

function list(value, fallback) {
    return String(value == null || value === '' ? fallback : value).split(',').map((s) => s.trim()).filter(Boolean);
}
const trim = (u) => String(u || '').replace(/\/+$/, '');
const int = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };
const bool = (v, d) => (v == null || v === '' ? d : v === 'true' || v === '1');

function load(env = process.env) {
    const nodeEnv = env.NODE_ENV || 'development';
    const isProduction = nodeEnv === 'production';
    const port = int(env.PORT, 4830);
    const baseUrl = trim(env.BASE_URL || (isProduction ? 'https://openvibe.reviews' : `http://localhost:${port}`));
    const networkUrl = trim(env.OV_NETWORK_URL || 'https://openvibe.network');
    return {
        serviceId: 'reviews',
        nodeEnv,
        isProduction,
        // The home's counts and lists, kept this long (server/reviews/home.js); off outside production unless set.
        homeCacheMs: Math.max(0, int(env.REVIEWS_HOME_CACHE_MS, isProduction ? 5 * 60 * 1000 : 0)),
        port,
        host: env.HOST || '127.0.0.1',
        baseUrl,
        trustProxy: env.TRUST_PROXY != null && env.TRUST_PROXY !== '' ? Number(env.TRUST_PROXY) : 2,
        // Per-actor limits (server/http/actor-limits.js, roadmap WS-R task 4): the API reads one caller
        // may make per minute and per hour. Edits, summaries and corrections set tighter numbers there.
        limits: {
            minute: Math.max(1, int(env.REVIEWS_LIMITS_MINUTE, 120)),
            hour: Math.max(1, int(env.REVIEWS_LIMITS_HOUR, 3000)),
        },
        // PostgreSQL (ADR-035): DATABASE_URL serves (PgBouncer), DATABASE_DIRECT_URL migrates (owner role).
        // Non-production without DATABASE_URL: the embedded PGlite database in data/pglite
        // (REVIEWS_PGLITE_DIR, tests: an isolated directory of their own).
        db: { url: env.DATABASE_URL || '', directUrl: env.DATABASE_DIRECT_URL || '', pgliteDir: env.REVIEWS_PGLITE_DIR || '' },
        valkey: { url: env.VALKEY_URL || '', prefix: env.VALKEY_PREFIX || 'ov:reviews:' },

        // Identity: OpenVibe.Network signs user JWTs (SSO) and service tokens (client credentials).
        networkUrl,
        networkInternalUrl: trim(env.OV_NETWORK_INTERNAL_URL || 'http://127.0.0.1:4000'),
        networkIssuer: trim(env.OV_NETWORK_ISSUER || networkUrl),
        networkPublicKey: env.OV_NETWORK_PUBLIC_KEY ? String(env.OV_NETWORK_PUBLIC_KEY).replace(/\\n/g, '\n') : null,
        userAudiences: list(env.REVIEWS_USER_AUDIENCES, 'openvibe.reviews,openvibe.network'),
        audience: 'openvibe.reviews',

        // Editors: Network staff (admin, global_mod) plus these usr_ subjects.
        editors: list(env.REVIEWS_EDITORS, ''),

        // OAuth client `reviews` (browser sign-in) and service principal `svc:reviews` (same credentials).
        oauth: {
            clientId: env.OV_OAUTH_CLIENT_ID || 'reviews',
            clientSecret: env.OV_OAUTH_CLIENT_SECRET || '',
            redirectUri: env.OV_OAUTH_REDIRECT_URI || `${baseUrl}/auth/callback`,
            scope: 'profile theme',
        },
        cookies: { secure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : isProduction },
        // Request analytics (openvibe-sdk analytics.forService, server/app.js): off unless ANALYTICS_INGEST_URL is set, with a
        // 32-byte ANALYTICS_VISITOR_KEY and the client secret; never on in a restore drill (REVIEWS_DRILL=1).
        analytics: { ingestUrl: String(env.ANALYTICS_INGEST_URL || '').trim(), visitorKey: String(env.ANALYTICS_VISITOR_KEY || '') },
        drill: /^(1|true|yes|on)$/i.test(String(env.REVIEWS_DRILL || '').trim()),

        // IndexNow (openvibe-shared/indexnow): a key makes search engines recrawl an entity page the
        // moment it appears, changes or leaves the index (the key file is served at /<key>.txt). Unset →
        // off: no key file, nothing sent. Tests and drills never set it.
        indexnow: { key: String(env.INDEXNOW_KEY || '').trim() },

        // Other services (all optional: each integration degrades to an explicit failure state).
        eventsUrl: trim(env.EVENTS_URL || ''),
        eventsRelayIntervalMs: int(env.EVENTS_RELAY_INTERVAL_MS, 2000),
        // HMAC secrets of Reviews' OpenVibe.Events subscription (sources.item.*); comma-separated for rotation.
        eventsWebhookSecrets: list(env.REVIEWS_EVENTS_SECRET, ''),
        communityUrl: trim(env.OV_COMMUNITY_URL || 'https://openvibe.community'),
        communityInternalUrl: trim(env.OV_COMMUNITY_INTERNAL_URL || ''),

        // OpenVibe.Sources: the reviews items Reviews ingests (category=reviews). Reads need
        // sources.item.read (and, optionally, sources.source.read for source names and health). The
        // client, the change cursor and the pull loop are the ingest chassis (openvibe-publishing/ingest).
        sources: {
            internalUrl: trim(env.OV_SOURCES_INTERNAL_URL || ''),
            category: 'reviews',
            timeoutMs: int(env.REVIEWS_SOURCES_TIMEOUT_MS, 10000),
        },

        // Pulling review items from OpenVibe.Sources (sources.item.read) in change order.
        sync: {
            enabled: bool(env.REVIEWS_SOURCES_SYNC, true),
            intervalMs: int(env.REVIEWS_SOURCES_SYNC_INTERVAL_MS, 5 * 60 * 1000),
            pageSize: Math.min(500, Math.max(1, int(env.REVIEWS_SOURCES_PAGE_SIZE, 200))),
            maxPages: Math.max(1, int(env.REVIEWS_SOURCES_MAX_PAGES, 25)),
            queueIntervalMs: int(env.REVIEWS_IMPORT_QUEUE_INTERVAL_MS, 15000),
        },

        // The sitemaps' list of every active entity with its gate decision is built at most once in this window and
        // shared (one build serves concurrent readers either way). Building it reads every entity's page view, so
        // each crawler fetch of /sitemap.xml rebuilt it: ~30,000 queries a time on 2026-10-23. 0 = no reuse.
        sitemapTtlMs: int(env.REVIEWS_SITEMAP_TTL_MS, isProduction ? 10 * 60 * 1000 : 0),

        // The indexability gate policy for entity pages (openvibe-publishing/seo).
        gate: {
            minWords: int(env.REVIEWS_GATE_MIN_WORDS, 60),
            requireSources: true,
            minSources: Math.max(1, int(env.REVIEWS_GATE_MIN_SIGNALS, 1)),
        },
    };
}

module.exports = { load };
