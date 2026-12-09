<?php
// POST /api/enquiry.php: every public form. The checks below run in this order.
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

allow_methods('POST');                       // 1. POST only (405 + Allow otherwise)
$dry = is_dry_run();                         // 2. both the query flag and the header
check_origin();                              // 3. a present Origin must be this host
if (body_too_large()) {                      // 4. 64 KB
    fail('too_large', 413);
}
$in = input();
$form = field($in, 'form', 20);
if ($form === '') {
    $form = 'contact';
}
if (field($in, 'website', 200) !== '') {     // 5. honeypot: pretend all is well
    erg_log('honeypot', $form);
    json_out(['ok' => true]);
}
if (!in_array($form, Forms::KINDS, true)) {
    json_out(['ok' => false, 'errors' => ['_form' => 'invalid_option']], 422);
}
[$c, $errors] = Forms::validate($form, $in);  // 6. validation
if ($errors) {
    json_out(['ok' => false, 'errors' => $errors], 422);
}
if (!$dry) {                                 // 7. timing and rate limit (never for the dry run)
    $elapsed = (int) (is_numeric($in['_elapsed'] ?? null) ? $in['_elapsed'] : 0);
    if ($elapsed < 3000) {
        json_out(['ok' => false, 'errors' => ['_form' => 'too_fast']], 422);
    }
    if (!RateLimit::hit('enquiry', ip_hash(), [[900, 8], [86400, 30]])) {
        json_out(['ok' => false, 'error' => 'rate_limited'], 429, ['Retry-After' => '900']);
    }
}
if ($dry) {                                  // 8. the dry run stops here: no row, no mail, no counter
    json_out(['ok' => true, 'dry_run' => true]);
}

$lang = valid_lang($in['lang'] ?? '') ?: ERG_DEFAULT_LANG;
$page = field($in, 'page', 255);
if ($page !== '' && preg_match('~^/[^\s<>"\'\\\\]*$~', $page) !== 1) {
    $page = '';
}
$product = $c['product_row'] ?? null;
$extra = [];
if (!empty($c['document_row'])) {
    $extra['document_id'] = (int) $c['document_row']['id'];
    $extra['document_title'] = (string) $c['document_row']['title'];
}
if (!empty($c['interests'])) {
    $extra['interests'] = $c['interests'];
}
$ua = mb_substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255);
$id = db_insert(                             // 9. store, then mail
    'INSERT INTO enquiries (form, status, name, email, phone, company, country, topic, product_id, product_name, message, extra,
        locale, page_path, consent_at, ip_hash, user_agent, mail_sent, created_at)
     VALUES (?, \'new\', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)',
    [
        $form, $c['name'], $c['email'], ($c['phone'] ?? '') ?: null, ($c['company'] ?? '') ?: null, ($c['country'] ?? '') ?: null,
        ($c['topic'] ?? '') ?: null, $product ? (int) $product['id'] : null, $product ? (string) $product['name'] : null,
        ($c['message'] ?? '') ?: null, $extra ? json_store($extra) : null, $lang, $page ?: null, now_utc(), ip_hash(), $ua ?: null, now_utc(),
    ]
);
[$subject, $body] = Forms::mail($c, $id, $lang, $page);
$to = (string) (config()['mail']['to'] ?? '');
if (Mailer::send($to, $subject, $body, $c['email'], $c['name'])) {
    db_exec('UPDATE enquiries SET mail_sent = 1 WHERE id = ?', [$id]);
} else {
    erg_log('mail', 'enquiry #' . $id . ' not mailed; it is in the inbox');
}
json_out(['ok' => true]);                    // 10.
