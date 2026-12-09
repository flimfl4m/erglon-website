<?php
// GET /api/news.php?lang=fr: the news list in one language, as HTML (Render::newsList), for a /news/ page the publisher
// has not written (the build's default page) and for client navigation. ETag from the news revision, the language,
// the build and the code that writes the list; 304 when it matches. The news tables missing (a database without the
// news migrations) or the database down -> 503 {"ok":false,"error":"unavailable"}.
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

allow_methods('GET');
$lang = valid_lang($_GET['lang'] ?? ERG_DEFAULT_LANG);
if ($lang === '') {
    fail('invalid_lang', 400);
}
try {
    $revision = News::revision();
} catch (Throwable $e) {
    erg_log('news', $e);
    fail('unavailable', 503);
}
// Every deploy brings a new build id; the files' times cover the development server, which has no build.
$code = Publisher::build()['id'] ?? 'dev';
foreach (['Render', 'News', 'Markdown'] as $class) {
    $code .= '|' . filemtime(ERG_PRIVATE . '/lib/' . $class . '.php');
}
$etag = '"n' . $revision . '-' . $lang . '-' . substr(sha1($code), 0, 10) . '"';
$headers = ['ETag' => $etag, 'Cache-Control' => 'no-cache'];
$match = (string) ($_SERVER['HTTP_IF_NONE_MATCH'] ?? '');
if ($match !== '' && in_array($etag, array_map('trim', explode(',', $match)), true)) {
    http_response_code(304);
    header('ETag: ' . $etag);
    header('Cache-Control: no-cache');
    exit;
}
// The tables missing or the database gone -> 503. ErrorException is the database gone too: mysqlnd reports a
// connection MySQL 8 has closed (idle too long) as a warning, which bootstrap's error handler throws.
try {
    $cards = News::listCards($lang);
} catch (NewsUnavailable | PDOException | ErrorException $e) {
    erg_log('news', $e);
    fail('unavailable', 503);
}
json_out(Render::newsData($lang, $revision, count($cards), Render::newsList($lang, $cards)), 200, $headers);
