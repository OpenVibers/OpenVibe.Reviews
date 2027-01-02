'use strict';
/**
 * The site's own list for the one OpenVibe feed (openvibe-shared/feed-source; plan feed coverage v2): Network's reader
 * polls GET /api/v1/feed/public on every open site, and until this list Reviews answered 404 there, so nothing written
 * here reached the feed (Reviews #500 was the first draft of it).
 *
 * The list is the home page's own "newest reviews" (svc.recentMemberReviews: published member reviews of active
 * entities, newest first), so the feed never shows more than the site itself does: a removed review, or one of a
 * deleted or merged entity, is not in it. Each row is
 *   id        the review's id, type review, kind post (the feed's kinds have no review; the type carries it)
 *   title     "<entity>: <review title>"; text: the stars and the review's words (feed-source cuts it to 500)
 *   url       the review itself on its entity page (/e/<slug>#<id>, the anchor the home page links to)
 *   picture   the site's share card, the same picture the entity page shares (openvibe-shared/social)
 *   view_ref  reviews:review:<id>, the ref the review's card already counts its views under
 *   actor     the author's shown name only: a review's public view carries no account id
 *   at        when it was written
 * Paged as every site's list is: ?limit=1..100 (feed-source), newest first. The query has no filter after it, so a
 * list shorter than the limit is every public review: it says complete, and Network removes what it no longer names.
 */
const { refOf } = require('openvibe-sdk/views');
const social = require('openvibe-shared/social');

/** The review's view ref as the view store names it (reviews:review:<id>), or null when the id is not one it accepts. */
function reviewViewRef(id) {
    try {
        const ref = refOf({ service: 'reviews', kind: 'review', id });
        return `${ref.service}:${ref.kind}:${ref.id}`;
    } catch {
        return null;
    }
}

/** list({ limit }) for createFeedSource. origin: this site's public origin (config.baseUrl). */
function createFeedList({ svc, origin }) {
    const base = String(origin || '').replace(/\/+$/, '');
    const picture = social.url('reviews', `${base}/shared`);
    return async ({ limit }) => {
        const rows = await svc.recentMemberReviews(limit);
        const items = rows.map((r) => {
            const ref = reviewViewRef(r.id);
            return {
                id: r.id, type: 'review', kind: 'post',
                title: `${r.entity.name}: ${r.title}`,
                text: `${r.rating} of 5 stars. ${r.body}`,
                url: `${base}/e/${encodeURIComponent(r.entity.slug)}#${encodeURIComponent(r.id)}`,
                ...(picture ? { picture } : {}),
                ...(ref ? { view_ref: ref } : {}),
                actor: { name: r.author_name },
                at: r.created_at,
            };
        });
        return { items, complete: rows.length < limit };
    };
}

module.exports = { createFeedList, reviewViewRef };
