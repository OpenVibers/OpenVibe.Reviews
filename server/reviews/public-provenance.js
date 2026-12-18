'use strict';

// A page has public signal anchors, but a Sources item and its revision are for the
// provenance API and editors. Project the page at the boundary, not the shared service model.
const pick = (obj, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(obj, k)).map(k => [k, obj[k]]));
const values = ['signal_id', 'entity_id', 'type', 'observed_at', 'recommended', 'positive_count', 'total_count',
    'rating_value', 'rating_best', 'rating_worst', 'rating_count'];

function publicStatusReason(s) {
    // The stored history reason includes both internal revision numbers for the editor.
    return s.status === 'superseded' ? 'Source item revised' : s.status_reason;
}

function publicSignal(s) {
    return {
        ...pick(s, [...values, 'canonical_entity_id', 'source_published_at', 'canonical_url', 'license_note',
            'status', 'status_at', 'superseded_by', 'trust', 'editor_trust', 'created_at']),
        status_reason: publicStatusReason(s),
        provenance: pick(s.provenance, ['source_name', 'source_homepage', 'item_kind', 'retrieved_at',
            'last_seen_at', 'canonical_url', 'license_note', 'terms_note', 'item_state']),
    };
}

function publicAggregate(a, names) {
    if (!a) return null;
    const r = a.result;
    return {
        ...pick(a, ['revision', 'computed_at', 'trigger']),
        result: { ...pick(r, ['method', 'components', 'excluded', 'observed', 'computation']),
            inputs: r.inputs.map(i => ({ ...pick(i, [...values, 'weight']), source_name: names.get(i.source_key) || 'Source' })),
            sources: r.sources.map(key => names.get(key) || 'Source') },
    };
}

function publicEntityPage(p) {
    const names = new Map(p.sources.map(s => [s.key, s.name]));
    return {
        ...pick(p, ['entity', 'merged_from', 'links', 'aggregate_revision', 'entity_trust', 'summary', 'open_corrections', 'editor']),
        // Source aliases also contain the internal source key. Only reader-facing aliases are published here.
        aliases: p.aliases.filter(a => a.type !== 'source').map(a => pick(a, ['id', 'type', 'value'])),
        signals: p.signals.map(publicSignal), inactive_signals: p.inactive_signals.map(publicSignal),
        sources: p.sources.map(s => pick(s, ['name', 'homepage_url', 'license_note', 'terms_note', 'status', 'stale', 'last_success_at', 'trust'])),
        aggregate: publicAggregate(p.aggregate, names),
    };
}

module.exports = { publicEntityPage, publicStatusReason };
