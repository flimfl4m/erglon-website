<?php
// GET ?page=&user=&entity=   the audit log, newest first
declare(strict_types=1);
require dirname(__DIR__) . '/bootstrap.php';
Admin::start();
Admin::user();
allow_methods('GET');
[$page, $per, $offset] = Admin::paging(50);
$where = [];
$params = [];
$user = Admin::intQuery('user', 0, 0, PHP_INT_MAX);
if ($user > 0) {
    $where[] = 'a.user_id = ?';
    $params[] = $user;
}
$entity = (string) ($_GET['entity'] ?? '');
if (preg_match('/^[a-z]{2,30}$/', $entity) === 1) {
    $where[] = 'a.entity = ?';
    $params[] = $entity;
}
$w = $where ? ' WHERE ' . implode(' AND ', $where) : '';
$total = (int) db_val('SELECT COUNT(*) FROM audit_log a' . $w, $params);
$rows = db_all(
    'SELECT a.*, u.name AS user_name FROM audit_log a LEFT JOIN admin_users u ON u.id = a.user_id' . $w
    . ' ORDER BY a.id DESC LIMIT ' . $per . ' OFFSET ' . $offset,
    $params
);
json_out([
    'ok' => true,
    'items' => array_map(static fn ($r) => [
        'id' => (int) $r['id'],
        'at' => (string) $r['created_at'],
        'user' => $r['user_name'],
        'user_id' => $r['user_id'] === null ? null : (int) $r['user_id'],
        'action' => (string) $r['action'],
        'entity' => $r['entity'],
        'entity_id' => $r['entity_id'] === null ? null : (int) $r['entity_id'],
        'detail' => (object) json_decode_array($r['detail']),
    ], $rows),
    'total' => $total,
    'page' => $page,
    'per' => $per,
]);
