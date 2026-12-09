<?php
// Every endpoint starts here: config, JSON helpers, errors to the log, the PDO connection, shared code.
// Shared code lives in private/lib/, which the web server never serves.
declare(strict_types=1);

define('ERG_SITE_ROOT', dirname(__DIR__));
define('ERG_PRIVATE', ERG_SITE_ROOT . '/private');

ini_set('display_errors', '0');
ini_set('display_startup_errors', '0');
ini_set('log_errors', '1');
ini_set('error_log', ERG_PRIVATE . '/logs/php-error.log');
ini_set('html_errors', '0');
error_reporting(E_ALL);
date_default_timezone_set('UTC');
mb_internal_encoding('UTF-8');

require ERG_PRIVATE . '/lib/core.php';

spl_autoload_register(static function (string $class): void {
    if (preg_match('/^[A-Z][A-Za-z0-9]+$/', $class) !== 1) {
        return;
    }
    $file = ERG_PRIVATE . '/lib/' . $class . '.php';
    if (is_file($file)) {
        require $file;
    }
});

set_error_handler(static function (int $no, string $message, string $file, int $line): bool {
    if ((error_reporting() & $no) === 0) {
        return false;
    }
    if ($no === E_DEPRECATED || $no === E_USER_DEPRECATED) {
        error_log("deprecated: $message in $file:$line");
        return true;
    }
    throw new ErrorException($message, 0, $no, $file, $line);
});

set_exception_handler(static function (Throwable $e): void {
    erg_log('uncaught', $e);
    if (!headers_sent()) {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
    }
    echo '{"ok":false,"error":"server_error"}';
});

header('X-Content-Type-Options: nosniff');

// A new build may have landed, or the database's content changed (an admin save, a migration, Set up): republish the
// database pages (cheap check; never affects the answer). Deploy's health check (health.php defines ERG_DEPLOY_CHECK)
// also has the publisher verify the pages it wrote.
if (!defined('ERG_NO_SYNC')) {
    try {
        Publisher::syncIfNeeded(defined('ERG_DEPLOY_CHECK') && ERG_DEPLOY_CHECK === true);
    } catch (Throwable $e) {
        erg_log('sync', $e);
    }
}
