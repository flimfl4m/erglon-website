<?php
// POST /api/newsletter.php: subscribe (same spam rules as enquiries; same answer whether or not the address
// was already there). GET ?u=<token>: unsubscribe, then 303 to /contact-us/?unsubscribed=1 in that language.
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

$method = allow_methods('GET', 'POST');

if ($method === 'GET') {
    $token = is_string($_GET['u'] ?? null) ? $_GET['u'] : '';
    $lang = ERG_DEFAULT_LANG;
    if (preg_match('/^[a-f0-9]{64}$/', $token) === 1) {
        $row = db_one('SELECT id, locale FROM newsletter_subscribers WHERE token_hash = ?', [hash('sha256', $token)]);
        if ($row !== null) {
            db_exec("UPDATE newsletter_subscribers SET status = 'unsubscribed' WHERE id = ?", [(int) $row['id']]);
            $lang = valid_lang($row['locale']) ?: ERG_DEFAULT_LANG;
        }
    }
    header('Cache-Control: no-store');
    header('Location: ' . lang_prefix($lang) . '/contact-us/?unsubscribed=1', true, 303);
    exit;
}

$dry = is_dry_run();
check_origin();
if (body_too_large()) {
    fail('too_large', 413);
}
$in = input();
if (field($in, 'website', 200) !== '') {
    erg_log('honeypot', 'newsletter');
    json_out(['ok' => true]);
}
$errors = [];
$email = field($in, 'email', 200);
if ($email === '') {
    $errors['email'] = 'required';
} elseif (preg_match('/[\r\n]/', (string) ($in['email'] ?? '')) === 1 || filter_var($email, FILTER_VALIDATE_EMAIL) === false || !Mailer::validAddress($email)) {
    $errors['email'] = 'invalid_email';
}
$consent = $in['consent'] ?? '';
if (!($consent === true || $consent === 1 || in_array((string) (is_scalar($consent) ? $consent : ''), ['1', 'on', 'true', 'yes'], true))) {
    $errors['consent'] = 'consent';
}
if ($errors) {
    json_out(['ok' => false, 'errors' => $errors], 422);
}
if (!$dry) {
    $elapsed = (int) (is_numeric($in['_elapsed'] ?? null) ? $in['_elapsed'] : 0);
    if ($elapsed < 3000) {
        json_out(['ok' => false, 'errors' => ['_form' => 'too_fast']], 422);
    }
    if (!RateLimit::hit('newsletter', ip_hash(), [[900, 8], [86400, 30]])) {
        json_out(['ok' => false, 'error' => 'rate_limited'], 429, ['Retry-After' => '900']);
    }
}
if ($dry) {
    json_out(['ok' => true, 'dry_run' => true]);
}

$lang = valid_lang($in['lang'] ?? '') ?: ERG_DEFAULT_LANG;
$email = mb_strtolower($email);
$existing = db_one('SELECT id, status FROM newsletter_subscribers WHERE email = ?', [$email]);
if ($existing !== null && $existing['status'] === 'subscribed') {
    json_out(['ok' => true]);   // already subscribed: no second mail, same answer
}
$token = random_hex(32);
if ($existing === null) {
    db_insert(
        "INSERT INTO newsletter_subscribers (email, locale, status, token_hash, consent_at, ip_hash) VALUES (?, ?, 'subscribed', ?, ?, ?)",
        [$email, $lang, hash('sha256', $token), now_utc(), ip_hash()]
    );
} else {
    db_exec(
        "UPDATE newsletter_subscribers SET status = 'subscribed', locale = ?, token_hash = ?, consent_at = ?, ip_hash = ? WHERE id = ?",
        [$lang, hash('sha256', $token), now_utc(), ip_hash(), (int) $existing['id']]
    );
}
$link = app_origin() . '/api/newsletter.php?u=' . $token;
if (!Mailer::send($email, I18n::t($lang, 'newsletterSubject'), I18n::t($lang, 'newsletterBody', ['link' => $link]))) {
    erg_log('mail', 'newsletter confirmation not sent');
}
json_out(['ok' => true]);
