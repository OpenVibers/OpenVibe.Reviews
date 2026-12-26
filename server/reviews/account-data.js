'use strict';
/**
 * Account export and deletion → Reviews (ADR-033; openvibe-sdk/account-data). What Reviews holds about a person:
 *
 *   their own, deleted       the reviews they wrote here (review_member_reviews) and the ratings of other sites they
 *                            saved (review_seen_ratings); the pages they were on are re-sent to Search without them,
 *                            in the same transaction
 *   their additions, kept    what they added to review (review_entities.created_by), the aliases and links they
 *                            added and the corrections they sent (review_corrections.submitted_by) stay, made
 *                            authorless ('deleted'): other people's reviews and the editors' answers hang under them
 *   theirs, deleted          an unpublished summary draft (review_summary_drafts.owner) is theirs alone
 *   kept                     the editorial audit log (review_audit): who decided what is the record editors answer for;
 *                            the summary revisions an editor wrote (review_summary_revisions.author): immutable, the
 *                            published record, shown to readers as "an editor"
 */
const { createAccountData } = require('openvibe-sdk/account-data');

const TABLES = [
    { table: 'review_audit', subject: 'actor', file: null, erase: { keep: 'the editorial record editors answer for' } },
    { table: 'review_summary_revisions', subject: 'author', file: null, erase: { keep: 'published summary revisions are immutable: the editorial record editors answer for' } },
];

// The rows extraExport and extraErase handle: their reviews (deleted), what the person added to an entity (stays with
// the entity made authorless) and their draft (deleted); the guard needs their names and the owner columns that code
// finds a person's rows by (since openvibe-sdk 0.252.0 a bare name is refused).
const GUARDED = [
    { table: 'review_member_reviews', handles: ['author'] },
    { table: 'review_entities', handles: ['created_by'] },
    { table: 'review_entity_aliases', handles: ['created_by', 'removed_by'] },
    { table: 'review_entity_links', handles: ['created_by', 'ended_by'] },
    { table: 'review_summary_drafts', handles: ['owner'] },
];

// The person's sections of an export, one file each, newest first; the record's own key breaks a tie, so a cut at
// the cap is the same cut every time.
const SECTIONS = [
    { file: 'reviews.json', sql: `SELECT id, entity_id, rating, title, body, relation, status, created_at, updated_at FROM review_member_reviews
        WHERE author = $1 ORDER BY created_at DESC, id DESC` },
    { file: 'ratings-from-other-sites.json', sql: `SELECT id, entity_id, site, page_url, rating_value::float8 AS rating_value, rating_best::float8 AS rating_best, rating_count, seen_at, via, status
        FROM review_seen_ratings WHERE seen_by = $1 ORDER BY seen_at DESC, id DESC` },
    { file: 'added-to-review.json', sql: 'SELECT id, slug, name, kind, description, created_at FROM review_entities WHERE created_by = $1 ORDER BY created_at DESC, id DESC' },
    { file: 'corrections.json', sql: `SELECT id, entity_id, target_type, target_id, body, evidence_url, status, resolution_note, created_at FROM review_corrections
        WHERE submitted_by = $1 ORDER BY created_at DESC, id DESC` },
    { file: 'aliases.json', sql: `SELECT id, entity_id, type, value, created_at, removed_at FROM review_entity_aliases
        WHERE created_by = $1 ORDER BY created_at DESC, id DESC` },
    { file: 'links.json', sql: `SELECT id, from_entity, to_entity, type, note, created_at, ended_at FROM review_entity_links
        WHERE created_by = $1 ORDER BY created_at DESC, id DESC` },
    { file: 'summary-drafts.json', sql: `SELECT entity_id, base_revision, content, fields, created_at, updated_at FROM review_summary_drafts
        WHERE owner = $1 ORDER BY updated_at DESC, entity_id DESC` },
];

/**
 * The person's part of an account export. Each section reads one row more than the SDK's row limit: the extra row
 * only proves the limit cut it, so the file keeps `rowLimit` rows and says it was cut (the SDK names it in the part's
 * truncated list and the README). Exactly `rowLimit` rows is complete; no rows, no file. A section that fails to read
 * throws, so the export is retried instead of sent without it.
 */
async function extraExport(db, subject, { rowLimit = 5000 } = {}) {
    const cap = Number(rowLimit);
    const files = [];
    for (const s of SECTIONS) {
        const rows = await db.many(`${s.sql} LIMIT ${cap + 1}`, [subject]);
        if (rows.length) files.push({ name: s.file, content: rows.slice(0, cap), truncated: rows.length > cap });
    }
    return files;
}

/** The account-data handle over Reviews' database; `svc.syncIndex` re-sends a page (it joins the erase transaction). */
function create({ db, svc, log = console } = {}) {
    async function extraErase(t, subjects, counts) {
        const pages = (await t.many(`SELECT entity_id FROM review_member_reviews WHERE author = ANY($1::text[])
            UNION SELECT entity_id FROM review_seen_ratings WHERE seen_by = ANY($1::text[])`, [subjects])).map((r) => r.entity_id);
        counts.add(counts.erased, 'review_member_reviews', await t.exec('DELETE FROM review_member_reviews WHERE author = ANY($1::text[])', [subjects]));
        counts.add(counts.erased, 'review_seen_ratings', await t.exec('DELETE FROM review_seen_ratings WHERE seen_by = ANY($1::text[])', [subjects]));
        counts.add(counts.retained, 'tombstones', await t.exec("UPDATE review_entities SET created_by = 'deleted' WHERE created_by = ANY($1::text[])", [subjects]));
        counts.add(counts.retained, 'tombstones', await t.exec("UPDATE review_corrections SET submitted_by = 'deleted' WHERE submitted_by = ANY($1::text[])", [subjects]));
        // The aliases and links they added stay part of the entity, without their name; one only they removed or
        // ended loses the remover, never its author.
        counts.add(counts.retained, 'tombstones', await t.exec(`UPDATE review_entity_aliases SET
            created_by = CASE WHEN created_by = ANY($1::text[]) THEN 'deleted' ELSE created_by END,
            removed_by = CASE WHEN removed_by = ANY($1::text[]) THEN 'deleted' ELSE removed_by END
            WHERE created_by = ANY($1::text[]) OR removed_by = ANY($1::text[])`, [subjects]));
        counts.add(counts.retained, 'tombstones', await t.exec(`UPDATE review_entity_links SET
            created_by = CASE WHEN created_by = ANY($1::text[]) THEN 'deleted' ELSE created_by END,
            ended_by = CASE WHEN ended_by = ANY($1::text[]) THEN 'deleted' ELSE ended_by END
            WHERE created_by = ANY($1::text[]) OR ended_by = ANY($1::text[])`, [subjects]));
        // An editor's unpublished summary draft is theirs alone.
        counts.add(counts.erased, 'review_summary_drafts', await t.exec('DELETE FROM review_summary_drafts WHERE owner = ANY($1::text[])', [subjects]));
        for (const id of pages) await svc.syncIndex(id);
    }
    return createAccountData({
        db, service: 'reviews', tables: TABLES, extraExport, extraErase, log,
        note: 'Your reviews, the ratings you saved and an unpublished summary draft are deleted. What you added to review, its aliases and links, and the corrections you sent stay without your name.',
    });
}

module.exports = { create, TABLES, GUARDED };
