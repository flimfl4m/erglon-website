<?php
// POST action=forgot {email}: always the same answer; mails a 30-minute single-use link to an existing admin.
// POST action=reset {token, password}: sets the password, ends that user's sessions.
// POST action=change {current, password} (signed in, CSRF): changes your own password.
declare(strict_types=1);
require dirname(__DIR__) . '/bootstrap.php';
Admin::start();

$action = '';
if (strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? '')) === 'POST') {
    $raw = input();
    $action = Admin::action($raw);
}
if ($action === 'change') {
    $u = Admin::user('editor', true);
    $in = Admin::post($u);
    $current = is_string($in['current'] ?? null) ? $in['current'] : '';
    $password = is_string($in['password'] ?? null) ? $in['password'] : '';
    $row = db_one('SELECT password_hash FROM admin_users WHERE id = ?', [$u['id']]);
    if ($row === null || !password_verify($current, (string) $row['password_hash'])) {
        json_out(['ok' => false, 'errors' => ['current' => 'wrong_password']], 422);
    }
    if (($p = Auth::passwordProblem($password, (string) $u['email'])) !== '') {
        json_out(['ok' => false, 'errors' => ['password' => $p]], 422);
    }
    db_exec('UPDATE admin_users SET password_hash = ?, must_change_password = 0 WHERE id = ?', [password_hash($password, PASSWORD_DEFAULT), $u['id']]);
    db_exec('DELETE FROM admin_sessions WHERE user_id = ? AND id <> ?', [$u['id'], (int) $u['sid']]);
    Audit::log($u['id'], 'password_change', 'user', $u['id']);
    json_out(['ok' => true]);
}

$in = Admin::post(null);
switch ($action) {
    case 'forgot':
        $email = mb_strtolower(field($in, 'email', 191));
        if (RateLimit::hit('forgot', ip_hash(), [[900, 5], [86400, 20]]) && $email !== '') {
            $u = db_one('SELECT * FROM admin_users WHERE email = ? AND disabled_at IS NULL', [$email]);
            if ($u !== null) {
                $token = Auth::createReset((int) $u['id']);
                $link = app_origin() . '/admin/#/reset/' . $token;
                $body = "Hello {$u['name']},\n\nSomeone (hopefully you) asked to reset the password for the ERGLON website admin.\n\n"
                    . "Choose a new password here (the link works once, for 30 minutes):\n{$link}\n\n"
                    . "If you didn't ask for this, ignore this email: your password stays the same.\n";
                Mailer::send((string) $u['email'], 'ERGLON website admin: reset your password', $body);
                Audit::log((int) $u['id'], 'password_reset_requested', 'user', (int) $u['id']);
            }
        }
        json_out(['ok' => true]);
    case 'reset':
        $password = is_string($in['password'] ?? null) ? $in['password'] : '';
        $token = field($in, 'token', 100);
        if (!RateLimit::hit('reset', ip_hash(), [[900, 10]])) {
            fail('rate_limited', 429);
        }
        if (preg_match('/^[a-f0-9]{64}$/', $token) !== 1) {
            json_out(['ok' => false, 'errors' => ['token' => 'invalid_token']], 422);
        }
        $peek = db_one(
            'SELECT u.email FROM password_resets r JOIN admin_users u ON u.id = r.user_id WHERE r.token_hash = ? AND r.used_at IS NULL AND r.expires_at > NOW()',
            [hash('sha256', $token)]
        );
        if ($peek === null) {
            json_out(['ok' => false, 'errors' => ['token' => 'invalid_token']], 422);
        }
        if (($p = Auth::passwordProblem($password, (string) $peek['email'])) !== '') {
            json_out(['ok' => false, 'errors' => ['password' => $p]], 422);
        }
        $u = Auth::spendReset($token);
        if ($u === null) {
            json_out(['ok' => false, 'errors' => ['token' => 'invalid_token']], 422);
        }
        db_exec('UPDATE admin_users SET password_hash = ?, must_change_password = 0 WHERE id = ?', [password_hash($password, PASSWORD_DEFAULT), (int) $u['id']]);
        Auth::endAllSessions((int) $u['id']);
        Audit::log((int) $u['id'], 'password_reset', 'user', (int) $u['id']);
        json_out(['ok' => true]);
    default:
        fail('bad_action', 400);
}
