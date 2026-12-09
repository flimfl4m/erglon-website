<?php
// Slug.php against the shared fixture (tests/fixtures/slug.json), which src/lib/slug.ts also passes. Also: every slug
// is words of a-z and 0-9 joined by single hyphens and fits its max; product and category names keep the slug they
// had before the shared helper, and ProductInput::slugify still gives it; exactly the characters of the table case
// transliterate; Slug::POST_RE accepts and refuses the samples tests/unit/slug.test.ts uses for POST_SLUG_RE.
declare(strict_types=1);

$lib = dirname(__DIR__, 2) . '/public/private/lib';
require $lib . '/Slug.php';
require $lib . '/ProductInput.php';

$cases = json_decode((string) file_get_contents(dirname(__DIR__) . '/fixtures/slug.json'), true, 512, JSON_THROW_ON_ERROR);
$fail = 0;
$check = static function (bool $ok, string $what, $expected, $got) use (&$fail): void {
    if (!$ok) {
        $fail++;
        fwrite(STDERR, "FAIL $what\n  expected: " . json_encode($expected, JSON_UNESCAPED_UNICODE) . "\n  got:      " . json_encode($got, JSON_UNESCAPED_UNICODE) . "\n");
    }
};

$agree = 0;
$products = 0;
$kept = 0;
$table = null;
foreach ($cases as $i => $c) {
    $what = ($i + 1) . ': ' . json_encode($c['text'], JSON_UNESCAPED_UNICODE) . (isset($c['max']) ? " (max {$c['max']})" : '');
    $max = $c['max'] ?? Slug::MAX;
    $got = Slug::make($c['text'], $max);
    if ($got === $c['slug']) {
        $agree++;
    }
    $check($got === $c['slug'], $what, $c['slug'], $got);
    $shape = $got === '' || (strlen($got) <= $max && preg_match('~^[a-z0-9]+(-[a-z0-9]+)*$~D', $got) === 1);
    $check($shape, "$what: the shape of a slug", "words joined by single hyphens, at most $max characters", $got);
    if (isset($c['slugify'])) {
        $products++;
        $check($got === $c['slugify'], "$what: the product slug", $c['slugify'], $got);
        $old = ProductInput::slugify($c['text']);
        $check($old === $c['slugify'], "$what: ProductInput::slugify", $c['slugify'], $old);
        if ($got === $c['slugify'] && $old === $c['slugify']) {
            $kept++;
        }
    }
    if (($c['table'] ?? false) === true) {
        $table = $c;
    }
}

// ProductInput::slugify goes through Slug::make: the old helper gave '' for Cyrillic.
$cy = ProductInput::slugify('Тест категория');
$check($cy === 'test-kategoriya', 'ProductInput::slugify transliterates Cyrillic', 'test-kategoriya', $cy);

// Any other character outside ASCII disappears, so a non-empty slug marks a key of Slug::TABLE.
$keys = $table === null ? [] : explode(' ', $table['text']);
sort($keys, SORT_STRING);
$found = [];
for ($cp = 0x80; $cp <= 0xFFFF; $cp++) {
    if ($cp >= 0xD800 && $cp <= 0xDFFF) {
        continue;
    }
    $ch = mb_chr($cp, 'UTF-8');
    if (Slug::make($ch) !== '') {
        $found[] = $ch;
    }
}
sort($found, SORT_STRING);
$check(count($keys) === 220 && $found === $keys, 'the characters that transliterate are the table case\'s keys', implode('', $keys),
    implode('', $found));
$parts = $table === null ? 0 : count(explode('-', $table['slug']));
$check($parts === count($keys), 'the table case\'s slug has one part per key', count($keys), $parts);

$article = 'the-evolution-of-compact-thermal-cores-and-ai-enhanced-multi-spectrum-vision-for-tactical-dominance';
foreach (['a', '0', 'dostavka-na-senzori', 'bg16rfop002-1-005-0264-c01', $article, str_repeat('x', 120)] as $s) {
    $m = preg_match(Slug::POST_RE, $s);
    $check($m === 1, 'Slug::POST_RE accepts ' . json_encode($s), 1, $m);
}
foreach (['', '-a', 'A', 'a_b', 'a b', "\u{430}", str_repeat('x', 121), "a\n", '/a', 'a/'] as $s) {
    $m = preg_match(Slug::POST_RE, $s);
    $check($m === 0, 'Slug::POST_RE refuses ' . json_encode($s), 0, $m);
}

echo 'slug: ' . $agree . '/' . count($cases) . " cases agree; $kept/$products product names keep their slug\n";
exit($fail ? 1 : 0);
