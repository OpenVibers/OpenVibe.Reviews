'use strict';
/**
 * The network term registry read for Reviews' /glossary page (plan-link-graph-1218 piece 7):
 * Network owns the registry (GET /api/v1/terms, versioned and cached there); Reviews renders
 * the index. One in-process cache: a fresh entry serves without a fetch, a failed refresh
 * serves the last good entry rather than blanking a public page, and with no entry at all
 * the failure propagates so the route answers honestly instead of inventing terms.
 * Entries without a label or an https target URL are dropped here, never rendered.
 */
const HTTPS = /^https:\/\//;

// Bounds on what one registry answer may cost us (defense before parsing/rendering): the registry
// is a small curated list, so these caps are generous headroom, never the expected size. An
// oversized answer is treated like any other failed refresh: last good entry, or propagate.
const MAX_BYTES = 1024 * 1024;
const MAX_TERMS = 5000;
const MAX_ALIASES = 20;

function cleanTerm(t) {
    if (!t || typeof t !== 'object') return null;
    const label = typeof t.label === 'string' ? t.label.trim() : '';
    const url = typeof t.url === 'string' ? t.url.trim() : '';
    if (!label || !HTTPS.test(url)) return null;
    return {
        id: typeof t.id === 'string' ? t.id : '',
        label,
        url,
        summary: typeof t.summary === 'string' ? t.summary.trim() : '',
        site: typeof t.site === 'string' ? t.site.trim() : '',
        kind: typeof t.kind === 'string' && t.kind.trim() ? t.kind.trim() : 'concept',
        aliases: Array.isArray(t.aliases) ? t.aliases.filter((a) => typeof a === 'string' && a.trim()).map((a) => a.trim()).slice(0, MAX_ALIASES) : [],
    };
}

function createTermsClient({ networkUrl, fetchImpl = null, ttlMs = 10 * 60 * 1000, timeoutMs = 5000, maxBytes = MAX_BYTES, maxTerms = MAX_TERMS, now = Date.now } = {}) {
    let cache = null; // { at, version, terms }
    async function list() {
        if (cache && now() - cache.at < ttlMs) return cache;
        const fetchFn = fetchImpl || globalThis.fetch;
        try {
            const res = await fetchFn(`${networkUrl}/api/v1/terms`, {
                headers: { accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs),
            });
            if (!res || !res.ok) throw new Error(`terms registry answered ${res && res.status}`);
            const data = await readTermsJson(res, maxBytes);
            if (!data || !Array.isArray(data.terms)) throw new Error('terms registry answered without a terms list');
            if (data.terms.length > maxTerms) throw new Error(`terms registry answered with ${data.terms.length} terms, over the ${maxTerms} bound`);
            cache = { at: now(), version: typeof data.version === 'string' ? data.version : '',
                terms: data.terms.map(cleanTerm).filter(Boolean) };
            return cache;
        } catch (err) {
            if (cache) return cache;
            throw err;
        }
    }
    return { list };
}

/**
 * Read the registry answer under a byte bound, before any parsing: reject up front on an oversized
 * content-length, then count bytes as they stream in and stop the moment the bound is crossed.
 * Falls back to text()/json() for response doubles without a body reader (real fetch streams).
 */
async function readTermsJson(res, maxBytes) {
    const oversized = (n) => new Error(`terms registry answered oversized (${n} bytes, bound ${maxBytes})`);
    const len = Number(res.headers && res.headers.get && res.headers.get('content-length'));
    if (Number.isFinite(len) && len > maxBytes) throw oversized(len);
    if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks = [];
        let total = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > maxBytes) { await reader.cancel().catch(() => {}); throw oversized(total); }
            chunks.push(value);
        }
        return parseTermsJson(Buffer.concat(chunks).toString('utf8'));
    }
    if (typeof res.text === 'function') {
        const text = await res.text();
        if (Buffer.byteLength(text) > maxBytes) throw oversized(Buffer.byteLength(text));
        return parseTermsJson(text);
    }
    const data = await res.json();
    if (Buffer.byteLength(JSON.stringify(data)) > maxBytes) throw oversized(Buffer.byteLength(JSON.stringify(data)));
    return data;
}

function parseTermsJson(text) {
    try { return JSON.parse(text); }
    catch { throw new Error('terms registry answered invalid JSON'); }
}

module.exports = { createTermsClient, cleanTerm, MAX_BYTES, MAX_TERMS, MAX_ALIASES };
