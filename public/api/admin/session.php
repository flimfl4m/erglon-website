<?php
// GET: who is signed in (+ CSRF token), whether first-time setup is needed.
// POST action=login {email, password} | action=logout
declare(strict_types=1);
require dirname(__DIR__) . '/bootstrap.php';
Admin::start();

if (!Admin::isPost()) {
    $u = Auth::user();
    json_out([
        'ok' => true,
        'user' => Auth::publicUser($u),
        'csrf' => $u['csrf_token'] ?? null,
        'setupRequired' => Auth::setupRequired(),
    ]);
}

$in = Admin::post(null);
switch (Admin::action($in)) {
    case 'login':
        $u = Auth::attempt(field($in, 'email', 190), is_string($in['password'] ?? null) ? $in['password'] : '');
        if ($u === null) {
            fail('login_failed', 401);
        }
        $csrf = Auth::login($u);
        Audit::log((int) $u['id'], 'login', 'user', (int) $u['id']);
        $u['must_change_password'] = (int) $u['must_change_password'] === 1;
        json_out(['ok' => true, 'user' => Auth::publicUser($u), 'csrf' => $csrf]);
    case 'logout':
        $u = Auth::user();
        if ($u !== null) {
            $sent = (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
            if (!hash_equals((string) $u['csrf_token'], $sent)) {
                fail('csrf', 403);
            }
            Audit::log((int) $u['id'], 'logout', 'user', (int) $u['id']);
        }
        Auth::logout();
        json_out(['ok' => true]);
    default:
        fail('bad_action', 400);
}
