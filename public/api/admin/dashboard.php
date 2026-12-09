<?php
// GET: counts (products, categories, news), publishing status, server capabilities. POST action=republish: bump the
// catalogue and news revisions and rewrite every published page.
// news is null while the database has no news tables (set up before the news change, until Apply runs).
declare(strict_types=1);
require dirname(__DIR__) . '/bootstrap.php';
Admin::start();
$u = Admin::user();

if (!Admin::isPost()) {
    $p = db_one(
        "SELECT SUM(deleted_at IS NULL AND status = 'published') AS published, SUM(deleted_at IS NULL AND status = 'draft') AS draft,
                SUM(deleted_at IS NOT NULL) AS trash FROM products"
    ) ?? [];
    $news = null;
    if (NewsAdmin::ready()) {
        // News must never take the dashboard down: it is where pages are republished from.
        try {
            $news = NewsAdmin::dashboardCounts();
        } catch (RuntimeException $e) {
            erg_log('dashboard', $e);
        }
    }
    $uploads = Publisher::siteRoot() . '/uploads';
    json_out([
        'ok' => true,
        'products' => array_map('intval', $p),
        'categories' => (int) db_val('SELECT COUNT(*) FROM categories'),
        'news' => $news,
        'enquiries_new' => (int) db_val("SELECT COUNT(*) FROM enquiries WHERE status = 'new'"),
        'subscribers' => (int) db_val("SELECT COUNT(*) FROM newsletter_subscribers WHERE status = 'subscribed'"),
        'publisher' => Publisher::status(),
        'server' => Uploads::gdStatus() + [
            'php' => PHP_VERSION,
            'uploads_writable' => is_dir($uploads) ? is_writable($uploads) : is_writable(Publisher::siteRoot()),
            'upload_limit' => Admin::uploadLimit(),
            'curl' => function_exists('curl_init'),
        ],
        'translator' => Translator::mode(),
        'recent' => array_map(static fn ($r) => [
            'at' => (string) $r['created_at'], 'user' => $r['user_name'], 'action' => (string) $r['action'],
            'entity' => $r['entity'], 'entity_id' => $r['entity_id'] === null ? null : (int) $r['entity_id'],
        ], db_all('SELECT a.*, u.name AS user_name FROM audit_log a LEFT JOIN admin_users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 8')),
    ]);
}

$in = Admin::post($u);
if (Admin::action($in) !== 'republish') {
    fail('bad_action', 400);
}
// Both revisions change, so the ETags of catalog.php and news.php change with the rewritten pages.
bump_catalog_revision();
if (NewsAdmin::ready()) {
    bump_news_revision();
}
$r = Publisher::publishAll(true);
Audit::log((int) $u['id'], 'republish', 'site', null, $r);
json_out(['ok' => $r['ok'], 'publish' => $r, 'publisher' => Publisher::status()], $r['ok'] ? 200 : 503);
