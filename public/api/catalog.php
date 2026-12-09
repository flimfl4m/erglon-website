<?php
// GET /api/catalog.php?lang=fr: the public catalogue for one language, as HTML blocks (Render::catalog).
// ETag from the catalogue revision, the language and the build; 304 when it matches.
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

allow_methods('GET');
$lang = valid_lang($_GET['lang'] ?? ERG_DEFAULT_LANG);
if ($lang === '') {
    fail('invalid_lang', 400);
}
try {
    $revision = Catalog::revision();
} catch (Throwable $e) {
    erg_log('catalog', $e);
    fail('unavailable', 503);
}
$etag = '"c' . $revision . '-' . $lang . '-' . substr(sha1((Publisher::build()['id'] ?? 'dev') . '|' . filemtime(ERG_PRIVATE . '/lib/Render.php')), 0, 10) . '"';
$headers = ['ETag' => $etag, 'Cache-Control' => 'no-cache'];
$match = (string) ($_SERVER['HTTP_IF_NONE_MATCH'] ?? '');
if ($match !== '' && in_array($etag, array_map('trim', explode(',', $match)), true)) {
    http_response_code(304);
    header('ETag: ' . $etag);
    header('Cache-Control: no-cache');
    exit;
}
$c = Render::catalog($lang);
json_out(['kind' => 'catalog', 'lang' => $lang, 'revision' => $revision, 'html' => $c['html'], 'categories' => $c['categories']], 200, $headers);
