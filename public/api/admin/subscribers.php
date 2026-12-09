<?php
// Owners only. GET ?q=&status=&page= | ?export=csv ; POST action=remove {id}
declare(strict_types=1);
require dirname(__DIR__) . '/bootstrap.php';
Admin::start();
$u = Admin::user('owner');
$uid = (int) $u['id'];

if (!Admin::isPost()) {
    $where = [];
    $params = [];
    $status = (string) ($_GET['status'] ?? 'subscribed');
    if (in_array($status, ['subscribed', 'unsubscribed'], true)) {
        $where[] = 'status = ?';
        $params[] = $status;
    }
    $q = trim(mb_substr((string) ($_GET['q'] ?? ''), 0, 100));
    if ($q !== '') {
        $where[] = 'email LIKE ?';
        $params[] = Admin::like($q);
    }
    $w = $where ? ' WHERE ' . implode(' AND ', $where) : '';
    if (($_GET['export'] ?? '') === 'csv') {
        Audit::log($uid, 'export', 'subscriber', null);
        $rows = db_all('SELECT email, locale, status, consent_at, created_at FROM newsletter_subscribers' . $w . ' ORDER BY created_at', $params);
        Admin::csvOut('erglon-subscribers-' . gmdate('Y-m-d') . '.csv', ['email', 'language', 'status', 'consent (UTC)', 'signed up (UTC)'],
            array_map('array_values', $rows));
    }
    [$page, $per, $offset] = Admin::paging(50);
    $total = (int) db_val('SELECT COUNT(*) FROM newsletter_subscribers' . $w, $params);
    $rows = db_all('SELECT id, email, locale, status, consent_at, created_at, updated_at FROM newsletter_subscribers' . $w . ' ORDER BY created_at DESC LIMIT ' . $per . ' OFFSET ' . $offset, $params);
    $counts = db_one("SELECT SUM(status = 'subscribed') AS subscribed, SUM(status = 'unsubscribed') AS unsubscribed FROM newsletter_subscribers") ?? [];
    json_out(['ok' => true, 'items' => array_map(static fn ($r) => ['id' => (int) $r['id']] + $r, $rows), 'total' => $total, 'page' => $page, 'per' => $per, 'counts' => array_map('intval', $counts)]);
}

$in = Admin::post($u);
if (Admin::action($in) !== 'remove') {
    fail('bad_action', 400);
}
$id = Admin::id($in);
if (db_exec('DELETE FROM newsletter_subscribers WHERE id = ?', [$id]) === 0) {
    fail('not_found', 404);
}
Audit::log($uid, 'delete', 'subscriber', $id);
json_out(['ok' => true]);
