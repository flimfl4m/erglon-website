<?php
// Owners only. GET: the admin users.
// POST action=create {name, email, role, password} (a temporary password: the user must change it)
//      | role {id, role} | disable {id} | enable {id} | temp_password {id, password}
// The last active owner can't be demoted or disabled; nobody disables themselves.
declare(strict_types=1);
require dirname(__DIR__) . '/bootstrap.php';
Admin::start();
$u = Admin::user('owner');
$uid = (int) $u['id'];

function user_out(array $r): array
{
    return [
        'id' => (int) $r['id'],
        'name' => (string) $r['name'],
        'email' => (string) $r['email'],
        'role' => (string) $r['role'],
        'disabled' => $r['disabled_at'] !== null,
        'must_change_password' => (int) $r['must_change_password'] === 1,
        'last_login_at' => $r['last_login_at'],
        'created_at' => $r['created_at'],
    ];
}

function active_owners(): int
{
    return (int) db_val("SELECT COUNT(*) FROM admin_users WHERE role = 'owner' AND disabled_at IS NULL");
}

if (!Admin::isPost()) {
    [$page, $per, $offset] = Admin::paging(50);
    $total = (int) db_val('SELECT COUNT(*) FROM admin_users');
    $rows = db_all('SELECT * FROM admin_users ORDER BY disabled_at IS NOT NULL, name LIMIT ' . $per . ' OFFSET ' . $offset);
    json_out(['ok' => true, 'items' => array_map('user_out', $rows), 'total' => $total, 'page' => $page, 'per' => $per, 'me' => $uid]);
}

$in = Admin::post($u);
$action = Admin::action($in);
if ($action === 'create') {
    $e = [];
    $name = field($in, 'name', 101);
    if (mb_strlen($name) < 2 || mb_strlen($name) > 100) {
        $e['name'] = $name === '' ? 'required' : 'invalid';
    }
    $email = mb_strtolower(field($in, 'email', 191));
    if (filter_var($email, FILTER_VALIDATE_EMAIL) === false || !Mailer::validAddress($email)) {
        $e['email'] = 'invalid_email';
    } elseif (db_val('SELECT id FROM admin_users WHERE email = ?', [$email]) !== null) {
        $e['email'] = 'email_taken';
    }
    $role = field($in, 'role', 10);
    if (!in_array($role, ['owner', 'editor'], true)) {
        $e['role'] = 'invalid';
    }
    $password = is_string($in['password'] ?? null) ? $in['password'] : '';
    if (($p = Auth::passwordProblem($password, $email)) !== '') {
        $e['password'] = $p;
    }
    if ($e) {
        json_out(['ok' => false, 'errors' => $e], 422);
    }
    $id = db_insert(
        'INSERT INTO admin_users (email, name, password_hash, role, must_change_password, created_at) VALUES (?, ?, ?, ?, 1, NOW())',
        [$email, $name, password_hash($password, PASSWORD_DEFAULT), $role]
    );
    Audit::log($uid, 'create', 'user', $id, ['email' => $email, 'role' => $role]);
    json_out(['ok' => true, 'user' => user_out((array) db_one('SELECT * FROM admin_users WHERE id = ?', [$id]))]);
}

$id = Admin::id($in);
$row = db_one('SELECT * FROM admin_users WHERE id = ?', [$id]);
if ($row === null) {
    fail('not_found', 404);
}
$isActiveOwner = $row['role'] === 'owner' && $row['disabled_at'] === null;
switch ($action) {
    case 'role':
        $role = field($in, 'role', 10);
        if (!in_array($role, ['owner', 'editor'], true)) {
            json_out(['ok' => false, 'errors' => ['role' => 'invalid']], 422);
        }
        if ($role === 'editor' && $isActiveOwner && active_owners() <= 1) {
            fail('last_owner', 409);
        }
        db_exec('UPDATE admin_users SET role = ? WHERE id = ?', [$role, $id]);
        Audit::log($uid, 'role', 'user', $id, ['role' => $role]);
        break;
    case 'disable':
        if ($id === $uid) {
            fail('cannot_disable_self', 409);
        }
        if ($isActiveOwner && active_owners() <= 1) {
            fail('last_owner', 409);
        }
        db_exec('UPDATE admin_users SET disabled_at = NOW() WHERE id = ?', [$id]);
        Auth::endAllSessions($id);
        Audit::log($uid, 'disable', 'user', $id);
        break;
    case 'enable':
        db_exec('UPDATE admin_users SET disabled_at = NULL WHERE id = ?', [$id]);
        Audit::log($uid, 'enable', 'user', $id);
        break;
    case 'temp_password':
        $password = is_string($in['password'] ?? null) ? $in['password'] : '';
        if (($p = Auth::passwordProblem($password, (string) $row['email'])) !== '') {
            json_out(['ok' => false, 'errors' => ['password' => $p]], 422);
        }
        db_exec('UPDATE admin_users SET password_hash = ?, must_change_password = 1 WHERE id = ?', [password_hash($password, PASSWORD_DEFAULT), $id]);
        if ($id !== $uid) {
            Auth::endAllSessions($id);
        }
        Audit::log($uid, 'temp_password', 'user', $id);
        break;
    default:
        fail('bad_action', 400);
}
json_out(['ok' => true, 'user' => user_out((array) db_one('SELECT * FROM admin_users WHERE id = ?', [$id]))]);
