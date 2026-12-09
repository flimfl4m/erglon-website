<?php
// Translator.php offline: translateFields with an injected sender in place of DeepL, so nothing
// leaves the machine and no database is needed. Product and category payloads are the ones sent before news posts
// (pinned below from the old code). A news body keeps its Markdown: prefixes, fenced blocks (never sent), picture
// lines (only the alt text is sent), link URLs (never sent, never changed), *em* and **strong**; codes, amounts,
// e-mail addresses and URLs travel in the ignored <x> tag. Also: damaged answers, requests of at most 40 texts and
// 60,000 bytes, DeepL's language codes, and every imported post (content/news) through a mock round trip that keeps
// its rendered structure.
declare(strict_types=1);

$root = dirname(__DIR__, 2);
require $root . '/public/private/lib/core.php';
require $root . '/public/private/lib/Markdown.php';
require $root . '/public/private/lib/Translator.php';
// erg_log() reports damaged fields; keep them out of the output and read them back.
$log = (string) tempnam(sys_get_temp_dir(), 'translator');
ini_set('error_log', $log);

$fail = 0;
$count = 0;
$check = static function (bool $ok, string $what) use (&$fail, &$count): void {
    $count++;
    if (!$ok) {
        $fail++;
        fwrite(STDERR, "FAIL $what\n");
    }
};
$same = static function (string $what, mixed $expected, mixed $got) use (&$fail, &$count): void {
    $count++;
    if ($got !== $expected) {
        $fail++;
        fwrite(STDERR, "FAIL $what\n  expected: " . json_encode($expected, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
            . "\n  got:      " . json_encode($got, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n");
    }
};
$throws = static function (string $what, callable $fn) use ($check): void {
    try {
        $fn();
        $check(false, "$what (no exception)");
    } catch (TranslatorException $e) {
        $check(true, $what);
    }
};

/** The mock: "[x] " before every text, as Translator's mock mode does with the target code. */
$echo = static fn (array $texts): array => array_map(static fn (string $t): string => '[x] ' . $t, $texts);
/** A sender that answers like $echo and records each call as [target, source, texts]. */
$recorder = static function (?array &$calls) use ($echo): Closure {
    $calls = [];
    return static function (array $texts, string $target, string $source) use (&$calls, $echo): array {
        $calls[] = [$target, $source, $texts];
        return $echo($texts);
    };
};
$sentTexts = static fn (array $calls): array => array_merge([], ...array_column($calls, 2));

// ---------- products and categories: unchanged ----------

$same(
    'lite path: a Markdown-lite field comes back as before',
    ['description_md' => "## [x] Overview\n\n[x] Added by **Playwright**. [Contact](/contact-us/)"],
    Translator::translateFields(['description_md' => "## Overview\n\nAdded by **Playwright**. [Contact](/contact-us/)"], 'de', 'en', $echo)
);

$sample = 'Code BG16RFOP002-1.005-0264-C01 costs 1 234 567,89 лв. Mail office@example.com or see https://eufunds.bg.';
$sampleMd = "## Contract BG16RFOP002-1.005-0264-C01\n\n- Price 1 234 567,89 лв. & more\n- Write to office@example.com or see [the site](https://eufunds.bg) for **ERGLON** news";
$send = $recorder($calls);
Translator::translateFields(['summary' => $sample, 'description_md' => $sampleMd], 'de', 'en', $send);
// What Translator.php sent for these fields before news posts (as of commit 584e540), byte for byte.
$same('product payloads are byte-identical to the old ones', [['de', 'en', [
    'Code BG16RFOP002-1.005-0264-C01 costs 1 234 567,89 лв. Mail office@example.com or see https://eufunds.bg.',
    'Contract BG16RFOP002-1.005-0264-C01',
    'Price 1 234 567,89 лв. &amp; more',
    'Write to office@example.com or see <a i="0">the site</a> for <b><x>ERGLON</x></b> news',
]]], $calls);

$send = $recorder($calls);
$out = Translator::translateFields(['highlights' => array_map(static fn (int $i): string => "Highlight number $i", range(1, 100))], 'fr', 'en', $send);
$same('100 product texts go in 3 requests of 40, 40 and 20', [40, 40, 20], array_map(static fn (array $c): int => count($c[2]), $calls));
$same('and come back in their places', '[x] Highlight number 77', $out['highlights'][76] ?? null);

$broken = static fn (array $texts): array => array_map(static fn (string $t): string => str_contains($t, 'Broken') ? '<b>Kaputt' : '[x] ' . $t, $texts);
$same(
    'a product field with an unbalanced tag in the answer is left out',
    ['name' => '[x] Core', 'summary' => '[x] Fine'],
    Translator::translateFields(['name' => 'Core', 'summary' => 'Fine', 'description_md' => "Good line\n\nBroken line"], 'de', 'en', $broken)
);

// ---------- news: what the sender sees ----------

$send = $recorder($calls);
Translator::translateFields(['title' => $sample, 'body_md' => $sampleMd], 'en', 'bg', $send);
$same('news payloads: the same strings with codes, amounts, e-mail addresses and URLs protected', [['en', 'bg', [
    'Code <x>BG16RFOP002-1.005-0264-C01</x> costs <x>1 234 567,89 лв.</x> Mail <x>office@example.com</x> or see <x>https://eufunds.bg</x>.',
    'Contract <x>BG16RFOP002-1.005-0264-C01</x>',
    'Price <x>1 234 567,89 лв.</x> &amp; more',
    'Write to <x>office@example.com</x> or see <a i="0">the site</a> for <b><x>ERGLON</x></b> news',
]]], $calls);
$all = implode("\n", $sentTexts($calls));
foreach (['<x>BG16RFOP002-1.005-0264-C01</x>', '<x>1 234 567,89 лв.</x>', '<x>office@example.com</x>', '<x>https://eufunds.bg</x>'] as $kept) {
    $check(str_contains($all, $kept), "a news payload carries $kept");
}
$check(!str_contains($all, '(https://eufunds.bg)'), 'a link URL is never sent');

$send = $recorder($calls);
$out = Translator::translateFields([
    'title' => '7 % less <noise> & "more" \'range\', 12.03.2024, 2 000 units, NDAA ERG 1045 and www.erglon.com/news',
], 'de', 'en', $send);
$same('a news title travels escaped, with dates, grouped numbers, terms and URLs protected', [
    '7 % less &lt;noise&gt; &amp; &quot;more&quot; &apos;range&apos;, <x>12.03.2024</x>, <x>2 000</x> units, <x>NDAA</x> <x>ERG 1045</x> and <x>www.erglon.com/news</x>',
], $sentTexts($calls));
$same('and comes back exactly', ['title' => '[x] 7 % less <noise> & "more" \'range\', 12.03.2024, 2 000 units, NDAA ERG 1045 and www.erglon.com/news'], $out);

// ---------- news: a body keeps its Markdown ----------

$body = implode("\n", [
    '## H',
    '### Sub',
    '',
    '1. A',
    '- B',
    '![A cover](image:12)',
    '  ![](image:13)',
    '```js',
    '## not a heading *x* [l](/y/)',
    '',
    '```',
    '640 × 512',
    '*em* and **strong** with [a](https://e.com/a*b*) and [q](/x/?a=1&amp;b=2)',
    '[**Label** 2](/news/) & <tag>',
    '   - Indented item',
]);
$send = $recorder($calls);
$out = Translator::translateFields(['body_md' => $body], 'de', 'bg', $send);
$same('news body: prefixes, picture lines, the fence, figures, links and emphasis come back in place', ['body_md' => implode("\n", [
    '## [x] H',
    '### [x] Sub',
    '',
    '1. [x] A',
    '- [x] B',
    '![(x) A cover](image:12)',
    '  ![](image:13)',
    '```js',
    '## not a heading *x* [l](/y/)',
    '',
    '```',
    '640 × 512',
    '[x] *em* and **strong** with [a](https://e.com/a*b*) and [q](/x/?a=1&amp;b=2)',
    '[x] [**Label** 2](/news/) & <tag>',
    '   - [x] Indented item',
])], $out);
$same('news body: only the texts are sent, as XML, from the post\'s language', [['de', 'bg', [
    'H',
    'Sub',
    'A',
    'B',
    'A cover',
    '<i>em</i> and <b>strong</b> with <a i="0">a</a> and <a i="1">q</a>',
    '<a i="0"><b>Label</b> 2</a> &amp; &lt;tag&gt;',
    'Indented item',
]]], $calls);
$all = implode("\n", $sentTexts($calls));
$check(!str_contains($all, 'not a heading') && !str_contains($all, '```'), 'a fenced block and its fences are never sent');
$check(!str_contains($all, 'e.com') && !str_contains($all, '/news/') && !str_contains($all, 'image:'), 'no URL and no picture reference is sent');
$check(!str_contains($all, '640'), 'a line of figures only is copied, not sent');

$same(
    'an unclosed fence keeps the rest of the text as it is',
    ['body_md' => "[x] Before\n```\ninside *x* [l](/y/)\n\n## still inside\n![A](image:4)"],
    Translator::translateFields(['body_md' => "Before\n```\ninside *x* [l](/y/)\n\n## still inside\n![A](image:4)"], 'en', 'bg', $echo)
);
$same(
    'a URL with markers or entities in it comes back exactly',
    ['body_md' => '[x] [a](https://e.com/a*b*) and **[b](/x/?q=1&amp;r=2#**y**)**'],
    Translator::translateFields(['body_md' => '[a](https://e.com/a*b*) and **[b](/x/?q=1&amp;r=2#**y**)**'], 'en', 'bg', $echo)
);
$same(
    'brackets in a translated alt text become parentheses',
    ['body_md' => '![(x) A cover (front)](image:12)'],
    Translator::translateFields(['body_md' => '![A cover](image:12)'], 'en', 'bg', static fn (array $t): array => ['[x] A cover [front]'])
);
$same(
    'a translator that moves spaces inside <b> and <i> still gives valid emphasis',
    ['body_md' => 'Ein **fetter** und *schräger* Text'],
    Translator::translateFields(['body_md' => 'A **bold** and *slanted* text'], 'de', 'en', static fn (array $t): array => ['Ein <b> fetter </b> und <i>schräger </i> Text'])
);

// ---------- damaged answers ----------

$out = Translator::translateFields(['title' => 'Broken title', 'excerpt' => 'Fine excerpt', 'body_md' => "One line\n\nBroken line"], 'de', 'bg', $broken);
$same('an answer with an unbalanced tag drops that field, and only that one', ['excerpt' => '[x] Fine excerpt'], $out);
$check(str_contains((string) file_get_contents($log), 'damaged result for de: title, body_md'), 'the damaged fields are logged');
$same(
    'an answer naming an unknown link drops the field',
    [],
    Translator::translateFields(['body_md' => 'See [the page](/about-us/)'], 'fr', 'bg', static fn (array $t): array => [str_replace('<a i="0">', '<a i="5">', $t[0])])
);
$same(
    'an empty answer drops the field',
    ['title' => '[x] Title'],
    Translator::translateFields(['title' => 'Title', 'body_md' => "One\n\nTwo"], 'fr', 'bg', static fn (array $t): array => array_map(static fn (string $x): string => $x === 'Two' ? ' ' : '[x] ' . $x, $t))
);
$throws('an answer with fewer texts than were sent throws', static fn () => Translator::translateFields(['title' => 'A', 'excerpt' => 'B'], 'de', 'bg', static fn (array $t): array => ['[x] A']));

// ---------- requests: at most 40 texts and 60,000 bytes ----------

$send = $recorder($calls);
Translator::translateFields(['body_md' => implode("\n", array_map(static fn (int $i): string => "Line $i of the text", range(1, 100)))], 'fr', 'bg', $send);
$same('100 one-line texts cause 3 sender calls (40/40/20)', [40, 40, 20], array_map(static fn (array $c): int => count($c[2]), $calls));

$text = static fn (int $bytes): string => substr(str_repeat('Words ', intdiv($bytes, 6) + 1), 0, $bytes);
$send = $recorder($calls);
Translator::translateFields(['body_md' => $text(25000) . "\n" . $text(25000) . "\n" . $text(25000)], 'fr', 'bg', $send);
$same('three texts of 25,000 bytes go as 2 + 1 (60,000 bytes at most per request)', [2, 1], array_map(static fn (array $c): int => count($c[2]), $calls));
$send = $recorder($calls);
$out = Translator::translateFields(['title' => 'Short title', 'description' => $text(70000), 'excerpt' => 'Short excerpt'], 'fr', 'bg', $send);
$same('a text of 70,000 bytes goes alone', [1, 1, 1], array_map(static fn (array $c): int => count($c[2]), $calls));
$check(($out['description'] ?? '') === '[x] ' . $text(70000), 'and comes back');
$send = $recorder($calls);
$out = Translator::translateFields(['title' => 'Short title', 'body_md' => "First line\n\n" . $text(100001) . "\n\nLast line"], 'fr', 'bg', $send);
$same('a text over 100,000 bytes is never sent: its field is left out, the others are translated', ['title' => '[x] Short title'], $out);
$same('and no line of that field was sent', ['Short title'], $sentTexts($calls));

// ---------- languages ----------

$same('deeplTarget(en) is American English', 'EN-US', Translator::deeplTarget('en'));
$same('deeplSource(bg)', 'BG', Translator::deeplSource('bg'));
$same('deeplSource(en)', 'EN', Translator::deeplSource('en'));
foreach (['fr', 'de', 'uk', 'it', 'es', 'bg'] as $l) {
    $same("deeplTarget($l)", strtoupper($l), Translator::deeplTarget($l));
    $same("deeplSource($l)", strtoupper($l), Translator::deeplSource($l));
}
$called = false;
$never = static function (array $t) use (&$called): array {
    $called = true;
    return $t;
};
$throws('translateFields into its own source language throws', static fn () => Translator::translateFields(['title' => 'Заглавие'], 'bg', 'bg', $never));
$throws('an unknown target throws', static fn () => Translator::translateFields(['title' => 'Title'], 'xx', 'en', $never));
$throws('an unknown source throws', static fn () => Translator::translateFields(['title' => 'Title'], 'de', 'xx', $never));
$throws('English is the default source: translating into en throws', static fn () => Translator::translateFields(['name' => 'Core'], 'en', 'en', $never));
$throws('deeplTarget of an unknown code throws', static fn () => Translator::deeplTarget('EN'));
$throws('deeplSource of an unknown code throws', static fn () => Translator::deeplSource('en-us'));
$check(!$called, 'nothing is sent when the languages are refused');

// ---------- the imported posts through a mock round trip ----------

/** Rendered HTML's tags and attributes in order, with alt values left out: the structure a translation keeps. */
$skeleton = static function (string $html): string {
    preg_match_all('~<[^>]+>~', $html, $m);
    return implode('', array_map(static fn (string $t): string => (string) preg_replace('~ alt="[^"]*"~', ' alt', $t), $m[0]));
};
$pres = static function (string $html): array {
    preg_match_all('~<pre[^>]*>.*?</pre>~s', $html, $m);
    return $m[0];
};
$posts = 0;
$texts = 0;
foreach (glob($root . '/content/news/*.json') ?: [] as $file) {
    if (preg_match('~/[a-z0-9-]+\.json$~D', $file) !== 1) {
        continue; // a translation, <slug>.<lang>.json
    }
    $c = json_decode((string) file_get_contents($file), true, 512, JSON_THROW_ON_ERROR);
    $name = basename($file, '.json');
    $posts++;
    $images = [];
    foreach ($c['pictures'] ?? [] as $p) {
        $images[(int) $p['id']] = ['path_base' => (string) preg_replace('~\.[a-z]+$~D', '', $p['src']), 'ext' => pathinfo($p['src'], PATHINFO_EXTENSION),
            'widths' => [], 'width' => $p['width'], 'height' => $p['height']];
    }
    $fields = ['title' => $c['title'], 'excerpt' => $c['excerpt'], 'description' => $c['description'] ?? '', 'cover_alt' => $c['imageAlt'] ?? '', 'body_md' => $c['body']];
    $from = $c['lang'];
    $into = $from === 'en' ? 'bg' : 'en';
    $send = $recorder($calls);
    $out = Translator::translateFields($fields, $into, $from, $send);
    $sent = $sentTexts($calls);
    $texts += count($sent);
    $check(array_unique(array_map(static fn (array $x): string => $x[0] . '<' . $x[1], $calls)) === ["$into<$from"], "$name: sent from $from into $into");
    foreach (['title', 'excerpt', 'description', 'cover_alt'] as $f) {
        if (trim($fields[$f]) !== '') {
            $same("$name: $f comes back whole (escaping and protection lose nothing)", '[x] ' . $fields[$f], $out[$f] ?? null);
        }
    }
    $md = $out['body_md'] ?? '';
    $src = Markdown::news($c['body'], $images, $into);
    $dst = Markdown::news($md, $images, $into);
    $check($md !== '' && substr_count($md, "\n") === substr_count($c['body'], "\n"), "$name: the body keeps its lines");
    $check($skeleton($src) === $skeleton($dst), "$name: the body renders with the same tags, links and pictures");
    $check($pres($src) === $pres($dst), "$name: fenced blocks are unchanged");
    // No link or picture reference reaches the translator, and no URL either (a short one like "/" is in any text).
    $check(!array_filter($sent, static fn (string $s): bool => str_contains($s, '](')), "$name: no link or picture reference is sent");
    preg_match_all('~\]\(([^) \t\n]{8,})\)~', $c['body'], $u);
    foreach (array_unique($u[1]) as $url) {
        foreach ($sent as $s) {
            if (str_contains($s, $url)) {
                $check(false, "$name: the URL $url was sent");
                break;
            }
        }
    }
}
$check($posts >= 22, "the imported posts are there ($posts)");

@unlink($log);
echo "translator: " . ($count - $fail) . "/$count checks pass ($posts imported posts, $texts texts through the mock)\n";
exit($fail ? 1 : 0);
