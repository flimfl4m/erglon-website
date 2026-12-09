<?php
// Deploy checks this after every upload: {"ok":true,"php":"<PHP_VERSION>","db":true} and nothing else.
declare(strict_types=1);

// Deploy asks with ?deploy-check=<time>, after the upload and the removal of stale files: the publisher then also
// verifies the pages it wrote and writes again any that are missing or changed (at most once a minute).
define('ERG_DEPLOY_CHECK', isset($_GET['deploy-check']));

require __DIR__ . '/bootstrap.php';

allow_methods('GET');

$ok = false;
try {
    $ok = (int) db()->query('SELECT 1')->fetchColumn() === 1;
} catch (Throwable $e) {
    erg_log('health', $e);
    $ok = false;
}

json_out(['ok' => $ok, 'php' => PHP_VERSION, 'db' => $ok], $ok ? 200 : 500);
