<?php
// The 22 imported posts through Markdown.php. Each body, in news Markdown, renders to bodyHtml, the
// recovered record, once both strings drop the loading="lazy" decoding="async" the renderer adds to pictures and
// write ' and " the same way. In every other language only the page links change, to /<lang>/…. Every
// translation file's excerpt is the one Markdown::newsExcerpt derives from its body. scripts/convert-news.mjs
// proves the first point for the TypeScript renderer.
declare(strict_types=1);

require dirname(__DIR__, 2) . '/public/private/lib/Markdown.php';

$dir = dirname(__DIR__, 2) . '/content/news';
$names = static fn (string $re): array => array_values(array_filter(scandir($dir) ?: [], static fn (string $f): bool => preg_match($re, $f) === 1));
$read = static function (string $file) use ($dir): mixed {
    try {
        return json_decode((string) file_get_contents("$dir/$file"), true, 512, JSON_THROW_ON_ERROR);
    } catch (JsonException $e) {
        throw new RuntimeException("content/news/$file: {$e->getMessage()}", 0, $e);
    }
};
$fail = 0;
$check = static function (bool $ok, string $what) use (&$fail): bool {
    if (!$ok) {
        $fail++;
        fwrite(STDERR, "FAIL $what\n");
    }
    return $ok;
};
/** Where two strings first differ, with some context on each side. */
$diff = static function (string $expected, string $got): string {
    $i = 0;
    $n = min(strlen($expected), strlen($got));
    while ($i < $n && $expected[$i] === $got[$i]) {
        $i++;
    }
    $from = max(0, $i - 40);
    return "at byte $i\n  expected: …" . substr($expected, $from, 120) . "…\n  got:      …" . substr($got, $from, 120) . '…';
};
// The renderer adds two attributes to every picture and escapes ' and " everywhere; the importer did neither in text.
$norm = static fn (string $html): string => strtr($html, [' loading="lazy" decoding="async"' => '', '&#039;' => "'", '&quot;' => '"']);
$others = array_values(array_diff(Markdown::NEWS_LANGS, ['en']));

$originals = $names('~^[a-z0-9-]+\.json$~D');
$check(count($originals) === 22, 'content/news holds ' . count($originals) . ' originals, not 22');
$bodies = 0;
$localised = 0;
$pageLinks = 0;
foreach ($originals as $file) {
    $post = $read($file);
    if (!$check(is_string($post['body'] ?? null), "$file: no body (run node scripts/convert-news.mjs)")) {
        continue;
    }
    // The post's own pictures, as News::markdownImages builds them from news_images: seed pictures are one file.
    $images = [];
    foreach ($post['pictures'] as $p) {
        $check(preg_match('~^(.+)\.([^./]+)$~D', $p['src'], $m) === 1, "$file: picture {$p['id']} has no extension");
        $images[(int) $p['id']] = ['path_base' => $m[1] ?? '', 'ext' => $m[2] ?? '', 'widths' => [], 'width' => $p['width'], 'height' => $p['height']];
    }

    $en = Markdown::news($post['body'], $images, 'en');
    [$want, $got] = [$norm($post['bodyHtml']), $norm($en)];
    if ($check($want === $got, "$file: Markdown::news(body) is not bodyHtml " . $diff($want, $got))) {
        $bodies++;
    }

    // Site page links: every link that is not to a file. Each gains the language; nothing else changes.
    $links = preg_match_all('~ href="/(?!files/)~', $en);
    $pageLinks += $links;
    $ok = true;
    foreach ($others as $lang) {
        $html = Markdown::news($post['body'], $images, $lang);
        $moved = substr_count($html, " href=\"/$lang/");
        $back = str_replace(" href=\"/$lang/", ' href="/', $html);
        $ok = $check($back === $en, "$file ($lang): differs from the English rendering in more than its page links " . $diff($en, $back)) && $ok;
        $ok = $check($moved === $links, "$file ($lang): $moved of $links page links have the language") && $ok;
    }
    if ($ok) {
        $localised++;
    }
}
$check($pageLinks > 0, 'no post links a site page, so link localisation went untested');

$translations = $names('~^[a-z0-9-]+\.(en|fr|de|uk|it|es|bg)\.json$~D');
$excerpts = 0;
foreach ($translations as $file) {
    $t = $read($file);
    $derived = Markdown::newsExcerpt(is_string($t['body'] ?? null) ? $t['body'] : null);
    $stored = $t['excerpt'] ?? null;
    if ($check($stored === $derived, "$file: excerpt is not Markdown::newsExcerpt(body)\n  stored:  " . json_encode($stored, JSON_UNESCAPED_UNICODE) . "\n  derived: " . json_encode($derived, JSON_UNESCAPED_UNICODE))) {
        $excerpts++;
    }
}

$n = count($originals);
echo "news_body: $bodies/$n bodies render to bodyHtml; $localised/$n change only their page links ($pageLinks in all) in "
    . implode(', ', $others) . '; ' . $excerpts . '/' . count($translations) . " translation excerpts are derived from the body\n";
exit($fail ? 1 : 0);
