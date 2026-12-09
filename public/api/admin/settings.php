<?php
// Owners only. GET: settings (the DeepL key only as its last four characters).
// POST action=save {enquiry_retention_months, deepl_key? (blank keeps it), remove_deepl_key?} | test_key {deepl_key?}
declare(strict_types=1);
require dirname(__DIR__) . '/bootstrap.php';
Admin::start();
$u = Admin::user('owner');
$uid = (int) $u['id'];

function settings_out(): array
{
    $key = (string) setting('deepl_key', '');
    $mail = (array) (config()['mail'] ?? []);
    return [
        'enquiry_retention_months' => (int) (setting('enquiry_retention_months', '24') ?? '24'),
        'deepl_key_set' => $key !== '',
        'deepl_key_last4' => $key !== '' ? mb_substr($key, -4) : null,
        'translator' => Translator::mode(),
        'curl' => function_exists('curl_init'),
        'enquiries_to' => (string) ($mail['to'] ?? ''),
        'mail_from' => (string) ($mail['from'] ?? ''),
    ];
}

if (!Admin::isPost()) {
    json_out(['ok' => true, 'settings' => settings_out()]);
}

$in = Admin::post($u);
switch (Admin::action($in)) {
    case 'save': {
        $e = [];
        $months = $in['enquiry_retention_months'] ?? null;
        $months = is_int($months) ? $months : (is_string($months) && ctype_digit($months) ? (int) $months : -1);
        if ($months < 1 || $months > 120) {
            $e['enquiry_retention_months'] = 'invalid_number';
        }
        $key = field($in, 'deepl_key', 200);
        if ($key !== '' && preg_match('/^[A-Za-z0-9:_-]{20,200}$/', $key) !== 1) {
            $e['deepl_key'] = 'invalid';
        }
        if ($e) {
            json_out(['ok' => false, 'errors' => $e], 422);
        }
        setting_set('enquiry_retention_months', (string) $months);
        if (!empty($in['remove_deepl_key'])) {
            setting_set('deepl_key', '');
        } elseif ($key !== '') {
            setting_set('deepl_key', $key);
        }
        Audit::log($uid, 'update', 'settings', null, ['retention' => $months, 'deepl_key' => !empty($in['remove_deepl_key']) ? 'removed' : ($key !== '' ? 'changed' : 'kept')]);
        json_out(['ok' => true, 'settings' => settings_out()]);
    }
    case 'test_key': {
        $key = field($in, 'deepl_key', 200);
        if ($key === '') {
            $key = (string) setting('deepl_key', '');
        }
        if ($key === '') {
            fail('no_key', 409);
        }
        if (!RateLimit::hit('deepl-test', (string) $uid, [[60, 5]])) {
            fail('rate_limited', 429);
        }
        try {
            json_out(['ok' => true, 'usage' => Translator::usage($key)]);
        } catch (TranslatorException $ex) {
            json_out(['ok' => false, 'error' => 'translator', 'message' => $ex->getMessage()], 502);
        }
    }
    default:
        fail('bad_action', 400);
}
