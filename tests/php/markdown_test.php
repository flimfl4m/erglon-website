<?php
// Markdown.php against the shared fixture (tests/fixtures/markdown.json), which the TypeScript renderer also passes:
// product cases through toHtml; news cases through news (with their pictures and page language), newsText and
// newsExcerpt. The constants must equal the TypeScript ones; the keep-list case links every NEWS_LINK_KEEP entry.
declare(strict_types=1);

require dirname(__DIR__, 2) . '/public/private/lib/Markdown.php';

$cases = json_decode((string) file_get_contents(dirname(__DIR__) . '/fixtures/markdown.json'), true, 512, JSON_THROW_ON_ERROR);
$differs = static function (string $what, mixed $expected, mixed $got): bool {
    if ($got === $expected) {
        return false;
    }
    fwrite(STDERR, "FAIL $what\n  expected: " . json_encode($expected, JSON_UNESCAPED_UNICODE) . "\n  got:      " . json_encode($got, JSON_UNESCAPED_UNICODE) . "\n");
    return true;
};

$fail = 0;
$news = 0;
$keep = null;
foreach ($cases as $c) {
    if (($c['profile'] ?? '') === 'news') {
        $news++;
        $bad = $differs("{$c['name']} (html)", $c['html'], Markdown::news($c['md'], $c['images'] ?? [], $c['lang'] ?? 'en'));
        $bad = $differs("{$c['name']} (text)", $c['text'], Markdown::newsText($c['md'])) || $bad;
        $bad = $differs("{$c['name']} (excerpt)", $c['excerpt'], Markdown::newsExcerpt($c['md'])) || $bad;
        if ($c['name'] === 'news: localise keep list') {
            preg_match_all('~\[([a-z0-9-]+)\]\(/\1/\)~', $c['md'], $m);
            $keep = $m[1];
        }
    } else {
        $bad = $differs($c['name'], $c['html'], Markdown::toHtml($c['md'], (int) ($c['heading'] ?? 3)));
    }
    if ($bad) {
        $fail++;
    }
}

$constants = [
    'NEWS_LINK_KEEP (the TypeScript list, from the keep-list case)' => [$keep, Markdown::NEWS_LINK_KEEP],
    'NEWS_LANGS' => [['en', 'fr', 'de', 'uk', 'it', 'es', 'bg'], Markdown::NEWS_LANGS],
    'NEWS_IMG_SIZES' => ['(min-width: 960px) 880px, 92vw', Markdown::NEWS_IMG_SIZES],
    'EXCERPT_MAX' => [220, Markdown::EXCERPT_MAX],
];
$constFail = 0;
foreach ($constants as $name => [$expected, $got]) {
    if ($differs($name, $expected, $got)) {
        $constFail++;
    }
}

$n = count($cases);
echo 'markdown: ' . ($n - $fail) . "/$n cases agree (" . ($n - $news) . " product, $news news); "
    . (count($constants) - $constFail) . '/' . count($constants) . " constants agree\n";
exit($fail || $constFail ? 1 : 0);
