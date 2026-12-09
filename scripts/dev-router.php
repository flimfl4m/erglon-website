<?php
// Local only: php -S 127.0.0.1:8080 -t dist scripts/dev-router.php
// Does what public/.htaccess does on the server.
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/';
if (preg_match('#^/private(/|$)#', $path)) { http_response_code(403); return true; }
$full = $_SERVER['DOCUMENT_ROOT'] . $path;
if ($path === '/' || is_file($full) || is_file(rtrim($full, '/') . '/index.html')) return false;
if (str_starts_with($path, '/api/')) { http_response_code(404); return true; }
readfile($_SERVER['DOCUMENT_ROOT'] . '/index.html');
return true;
