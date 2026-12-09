<?php
// GET ?form=&status=&q=&page=    the inbox (status: new | handled | spam | all)
// GET ?id=N                      one enquiry
// GET ?export=csv&form=&status=  CSV download
// POST action=handled | reopen | spam | note {id, note} | delete {id}
// Enquiries older than settings.enquiry_retention_months are purged (at most once a day, on any inbox read).
declare(strict_types=1);
require dirname(__DIR__) . '/bootstrap.php';
Admin::start();
$u = Admin::user();
$uid = (int) $u['id'];

function purge_old(): void
{
    $last = setting('enquiry_purged_on', '');
    if ($last === gmdate('Y-m-d')) {
        return;
    }
    $months = (int) (setting('enquiry_retention_months', '24') ?? '24');
    if ($months >= 1) {
        $n = db_exec('DELETE FROM enquiries WHERE created_at < NOW() - INTERVAL ' . $months . ' MONTH');
        if ($n > 0) {
            Audit::log(null, 'purge', 'enquiry', null, ['deleted' => $n, 'months' => $months]);
        }
    }
    setting_set('enquiry_purged_on', gmdate('Y-m-d'));
}

function enquiry_out(array $r, bool $full): array
{
    $o = [
        'id' => (int) $r['id'],
        'form' => (string) $r['form'],
        'form_label' => Forms::FORM_LABELS[$r['form']] ?? $r['form'],
        'status' => (string) $r['status'],
        'name' => (string) $r['name'],
        'email' => (string) $r['email'],
        'company' => $r['company'],
        'topic' => $r['topic'],
        'topic_label' => $r['topic'] !== null ? (Forms::TOPIC_LABELS[$r['topic']] ?? $r['topic']) : null,
        'product_name' => $r['product_name'],
        'locale' => (string) $r['locale'],
        'created_at' => (string) $r['created_at'],
        'mail_sent' => (int) $r['mail_sent'] === 1,
        'excerpt' => mb_substr(trim(preg_replace('~\s+~u', ' ', (string) $r['message'])), 0, 140),
    ];
    if ($full) {
        $o += [
            'phone' => $r['phone'],
            'country' => $r['country'],
            'product_id' => $r['product_id'] === null ? null : (int) $r['product_id'],
            'message' => $r['message'],
            'extra' => (object) json_decode_array($r['extra']),
            'page_path' => $r['page_path'],
            'consent_at' => $r['consent_at'],
            'admin_note' => $r['admin_note'],
            'handled_at' => $r['handled_at'],
            'handled_by' => $r['handled_by'] === null ? null : db_val('SELECT name FROM admin_users WHERE id = ?', [(int) $r['handled_by']]),
        ];
    }
    return $o;
}

function filters(): array
{
    $where = [];
    $params = [];
    $status = (string) ($_GET['status'] ?? 'new');
    if (in_array($status, ['new', 'handled', 'spam'], true)) {
        $where[] = 'status = ?';
        $params[] = $status;
    }
    $form = (string) ($_GET['form'] ?? '');
    if (in_array($form, Forms::KINDS, true)) {
        $where[] = 'form = ?';
        $params[] = $form;
    }
    $q = trim(mb_substr((string) ($_GET['q'] ?? ''), 0, 100));
    if ($q !== '') {
        $like = Admin::like($q);
        $where[] = '(name LIKE ? OR email LIKE ? OR company LIKE ? OR message LIKE ? OR product_name LIKE ?)';
        array_push($params, $like, $like, $like, $like, $like);
    }
    return [$where ? ' WHERE ' . implode(' AND ', $where) : '', $params];
}

if (!Admin::isPost()) {
    purge_old();
    if (isset($_GET['id'])) {
        $r = db_one('SELECT * FROM enquiries WHERE id = ?', [Admin::intQuery('id', 0, 0, PHP_INT_MAX)]);
        if ($r === null) {
            fail('not_found', 404);
        }
        json_out(['ok' => true, 'enquiry' => enquiry_out($r, true)]);
    }
    [$where, $params] = filters();
    if (($_GET['export'] ?? '') === 'csv') {
        Audit::log($uid, 'export', 'enquiry', null);
        $rows = db_all('SELECT * FROM enquiries' . $where . ' ORDER BY created_at DESC LIMIT 20000', $params);
        Admin::csvOut('erglon-enquiries-' . gmdate('Y-m-d') . '.csv',
            ['id', 'received (UTC)', 'form', 'status', 'name', 'email', 'phone', 'company', 'country', 'topic', 'product', 'message', 'details', 'language', 'page', 'note'],
            (static function () use ($rows) {
                foreach ($rows as $r) {
                    yield [$r['id'], $r['created_at'], Forms::FORM_LABELS[$r['form']] ?? $r['form'], $r['status'], $r['name'], $r['email'], $r['phone'], $r['company'],
                        $r['country'], $r['topic'], $r['product_name'], $r['message'], $r['extra'], $r['locale'], $r['page_path'], $r['admin_note']];
                }
            })());
    }
    [$page, $per, $offset] = Admin::paging(25);
    $total = (int) db_val('SELECT COUNT(*) FROM enquiries' . $where, $params);
    $rows = db_all('SELECT * FROM enquiries' . $where . ' ORDER BY created_at DESC, id DESC LIMIT ' . $per . ' OFFSET ' . $offset, $params);
    $counts = db_one("SELECT SUM(status = 'new') AS new, SUM(status = 'handled') AS handled, SUM(status = 'spam') AS spam FROM enquiries") ?? [];
    json_out([
        'ok' => true,
        'items' => array_map(static fn ($r) => enquiry_out($r, false), $rows),
        'total' => $total,
        'page' => $page,
        'per' => $per,
        'counts' => array_map('intval', $counts),
        'forms' => Forms::FORM_LABELS,
    ]);
}

$in = Admin::post($u);
$id = Admin::id($in);
$row = db_one('SELECT * FROM enquiries WHERE id = ?', [$id]);
if ($row === null) {
    fail('not_found', 404);
}
switch (Admin::action($in)) {
    case 'handled':
        db_exec("UPDATE enquiries SET status = 'handled', handled_by = ?, handled_at = NOW() WHERE id = ?", [$uid, $id]);
        Audit::log($uid, 'handled', 'enquiry', $id);
        break;
    case 'reopen':
        db_exec("UPDATE enquiries SET status = 'new', handled_by = NULL, handled_at = NULL WHERE id = ?", [$id]);
        Audit::log($uid, 'reopen', 'enquiry', $id);
        break;
    case 'spam':
        db_exec("UPDATE enquiries SET status = 'spam', handled_by = ?, handled_at = NOW() WHERE id = ?", [$uid, $id]);
        Audit::log($uid, 'spam', 'enquiry', $id);
        break;
    case 'note':
        $note = trim(str_replace("\r\n", "\n", is_string($in['note'] ?? null) ? $in['note'] : ''));
        if (mb_strlen($note) > 5000) {
            json_out(['ok' => false, 'errors' => ['note' => 'too_long']], 422);
        }
        db_exec('UPDATE enquiries SET admin_note = ? WHERE id = ?', [$note === '' ? null : $note, $id]);
        Audit::log($uid, 'note', 'enquiry', $id);
        break;
    case 'delete':
        db_exec('DELETE FROM enquiries WHERE id = ?', [$id]);
        Audit::log($uid, 'delete', 'enquiry', $id, ['form' => $row['form']]);
        json_out(['ok' => true]);
    default:
        fail('bad_action', 400);
}
json_out(['ok' => true, 'enquiry' => enquiry_out((array) db_one('SELECT * FROM enquiries WHERE id = ?', [$id]), true)]);
