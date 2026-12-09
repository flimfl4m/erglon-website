<?php
// GET /api/post.php?slug=x&lang=fr: one news post in one page language (PostData with its four HTML blocks), for a post
// address the publisher has not written and for client navigation. A malformed slug or lang -> 400; unknown, draft,
// trashed or reserved -> 404 {"ok":false,"error":"not_found"}; an old slug of a published post ->
// {"redirect":"<current slug>"}; the news tables missing or the database down -> 503
// {"ok":false,"error":"unavailable"}, never a 404 then.
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

allow_methods('GET');
$lang = valid_lang($_GET['lang'] ?? ERG_DEFAULT_LANG);
if ($lang === '') {
    fail('invalid_lang', 400);
}
$slug = is_string($_GET['slug'] ?? null) ? $_GET['slug'] : '';
if (!post_slug_ok($slug)) {
    fail('invalid_slug', 400);
}
// The site's own pages and folders have these names: never a post, whatever the database holds.
if (post_slug_reserved($slug)) {
    fail('not_found', 404);
}
// The tables missing or the database gone -> 503. ErrorException is the database gone too: mysqlnd reports a
// connection MySQL 8 has closed (idle too long) as a warning, which bootstrap's error handler throws.
try {
    $view = News::viewForSlug($slug, $lang);
    // The slug column ignores case and trailing spaces: only the post published at exactly this address counts.
    if ($view !== null && $view['slug'] !== $slug) {
        $view = null;
    }
    $to = $view === null ? News::redirectFor($slug) : null;
} catch (NewsUnavailable | PDOException | ErrorException $e) {
    erg_log('post', $e);
    fail('unavailable', 503);
}
if ($view === null) {
    if ($to !== null && $to !== $slug) {
        json_out(['redirect' => $to]);
    }
    fail('not_found', 404);
}
json_out(['ok' => true, 'post' => Render::postData($view, Render::postBlocks($view))]);
