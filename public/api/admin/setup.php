<?php
// POST {token, name, email, password}: create the first owner, only while no admin exists and only with the
// token from private/state/setup-token.txt (readable through the hosting file manager or FTP).
declare(strict_types=1);
require dirname(__DIR__) . '/bootstrap.php';
Admin::start();

$in = Admin::post(null);
if (!Auth::setupRequired()) {
    fail('already_set_up', 409);
}
if (!RateLimit::hit('setup', ip_hash(), [[900, 10]])) {
    fail('rate_limited', 429);
}
$errors = [];
$token = field($in, 'token', 100);
if (!Auth::setupTokenMatches(strtolower($token))) {
    $errors['token'] = 'invalid_token';
}
$name = field($in, 'name', 101);
if (mb_strlen($name) < 2 || mb_strlen($name) > 100) {
    $errors['name'] = $name === '' ? 'required' : 'invalid';
}
$email = mb_strtolower(field($in, 'email', 191));
if (filter_var($email, FILTER_VALIDATE_EMAIL) === false || !Mailer::validAddress($email)) {
    $errors['email'] = 'invalid_email';
}
$password = is_string($in['password'] ?? null) ? $in['password'] : '';
if (($p = Auth::passwordProblem($password, $email)) !== '') {
    $errors['password'] = $p;
}
if ($errors) {
    json_out(['ok' => false, 'errors' => $errors], 422);
}
$id = db_tx(static function () use ($name, $email, $password): int {
    if ((int) db_val('SELECT COUNT(*) FROM admin_users FOR UPDATE') !== 0) {
        fail('already_set_up', 409);
    }
    return db_insert(
        "INSERT INTO admin_users (email, name, password_hash, role, must_change_password, created_at) VALUES (?, ?, ?, 'owner', 0, NOW())",
        [$email, $name, password_hash($password, PASSWORD_DEFAULT)]
    );
});
Auth::consumeSetupToken();
Audit::log($id, 'setup', 'user', $id, ['email' => $email]);
$u = db_one('SELECT * FROM admin_users WHERE id = ?', [$id]);
$csrf = Auth::login($u);
$u['must_change_password'] = false;
json_out(['ok' => true, 'user' => Auth::publicUser($u), 'csrf' => $csrf]);
