<?php
// Publisher.php's news part without a database. Post pages in every language from the build's
// templates: every token and slot filled, the head (canonical, alternates, JSON-LD, the cover's preload), the note,
// cover and files blocks in their wrappers, the page data the page hydrates from, and the CSP hash of the inline
// guard. Hostile post text adds no markup and is never read as a token or a slot. Then the news page, the paths a run
// may write (pageKind), what a run keeps and deletes (reconcile), and newsFiles: the order of the files, the slugs it
// skips, a post that fails, and sitemap-news.xml. Needs `npm run build` (dist/private/templates and i18n); dist/ is
// only read.
declare(strict_types=1);

$root = dirname(__DIR__, 2);
define('ERG_SITE_ROOT', $root . '/dist');
define('ERG_PRIVATE', ERG_SITE_ROOT . '/private');
require $root . '/public/private/lib/core.php';
$missing = [];
foreach (ERG_LANGS as $l) {
    foreach (["templates/post.$l.html", "templates/news.$l.html", "i18n/$l.json"] as $f) {
        if (!is_file(ERG_PRIVATE . '/' . $f)) {
            $missing[] = $f;
        }
    }
}
if ($missing) {
    fwrite(STDERR, 'news publisher: dist/private has no ' . implode(', ', $missing) . ": run npm run build first\n");
    exit(1);
}
spl_autoload_register(static function (string $class) use ($root): void {
    $file = $root . '/public/private/lib/' . $class . '.php';
    if (preg_match('/^[A-Z][A-Za-z0-9]+$/', $class) === 1 && is_file($file)) {
        require $file;
    }
});
mb_internal_encoding('UTF-8');
// As bootstrap.php has it: a warning is an exception, so a notice while rendering fails here as it would fail a page.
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
// erg_log() writes through error_log(): keep it out of the output and read it back.
$log = (string) tempnam(sys_get_temp_dir(), 'news-publisher');
ini_set('error_log', $log);
$logRead = 0;
/** What was logged since the last call. */
$logSince = static function () use ($log, &$logRead): string {
    clearstatcache(true, $log);
    $all = (string) file_get_contents($log);
    $new = substr($all, $logRead);
    $logRead = strlen($all);
    return $new;
};
$F = json_decode((string) file_get_contents($root . '/tests/fixtures/news-format.json'), true, 512, JSON_THROW_ON_ERROR);

$fail = 0;
$count = 0;
$show = static fn (mixed $v): string => strtr((string) json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE),
    ["\u{202F}" => '\u202f', "\u{00A0}" => '\u00a0']);
$check = static function (bool $ok, string $what) use (&$fail, &$count): bool {
    $count++;
    if (!$ok) {
        $fail++;
        fwrite(STDERR, "FAIL $what\n");
    }
    return $ok;
};
$same = static function (string $what, mixed $expected, mixed $got) use (&$fail, &$count, $show): bool {
    $count++;
    if ($got === $expected) {
        return true;
    }
    $fail++;
    fwrite(STDERR, "FAIL $what\n  expected: " . $show($expected) . "\n  got:      " . $show($got) . "\n");
    return false;
};
$throws = static function (string $what, string $class, callable $fn) use ($check): void {
    try {
        $fn();
        $check(false, "$what (nothing thrown)");
    } catch (Throwable $e) {
        $check($e instanceof $class, "$what (threw " . get_class($e) . ': ' . $e->getMessage() . ')');
    }
};
$t = static fn (string $lang, string $key, array $vars = []): string => I18n::t($lang, $key, $vars);
$site = site_url();
$templates = [];
$tpl = static function (string $name, string $lang) use (&$templates): string {
    return $templates["$name.$lang"] ??= (string) file_get_contents(ERG_PRIVATE . "/templates/$name.$lang.html");
};
// Markup a page may only get from its template: opening and closing tags, counted.
$tags = static function (string $html): array {
    preg_match_all('#<(/?)(script|img|iframe|object|embed|svg|style)\b#i', $html, $m, PREG_SET_ORDER);
    $count = [];
    foreach ($m as $x) {
        $k = $x[1] . strtolower($x[2]);
        $count[$k] = ($count[$k] ?? 0) + 1;
    }
    ksort($count);
    return $count;
};
// Every inline script (the guard) is allowed by its sha256 in the page's own CSP: postPage's replacements must never
// reach it.
$cspAllows = static function (string $html): bool {
    if (preg_match('#<meta http-equiv="Content-Security-Policy" content="([^"]*)">#', $html, $csp) !== 1 || preg_match_all('#<script>(.*?)</script>#s', $html, $inline) < 1) {
        return false;
    }
    foreach ($inline[1] as $js) {
        if (!str_contains($csp[1], "'sha256-" . base64_encode(hash('sha256', $js, true)) . "'")) {
            return false;
        }
    }
    return true;
};
$dec = static fn (string $s): string => html_entity_decode($s, ENT_QUOTES | ENT_HTML5, 'UTF-8');
/** What hydration compares, read from a page the way the HTML parser reads it. */
$parts = static function (string $html) use ($dec): array {
    $one = static fn (string $re): ?array => preg_match($re, $html, $m) === 1 ? $m : null;
    preg_match_all('#<link rel="canonical" href="([^"]*)">#', $html, $canonical);
    // Only these: the note and the downloads carry hreflang too.
    preg_match_all('#<link rel="alternate" hreflang="([^"]*)" href="([^"]*)">#', $html, $alternates, PREG_SET_ORDER);
    preg_match_all('#<script type="application/ld\+json">(.*?)</script>#s', $html, $ld);
    $data = $one('#<script type="application/json" id="page-data">(.*?)</script>#s');
    $h1 = $one('#<h1 id="post-title"[^>]*>(.*?)</h1>#s');
    $time = $one('#<p class="mono post__date"[^>]*>.*?<time dateTime="([^"]*)">([^<]*)</time>#s');
    $byType = [];
    foreach ($ld[1] as $json) {
        $o = json_decode($json, true);
        $byType[is_array($o) ? (string) ($o['@type'] ?? '') : 'invalid'] = $o;
    }
    return [
        'doctypes' => preg_match_all('#<!doctype html>#i', $html),
        'htmlLang' => $one('#<html lang="([^"]*)"#')[1] ?? null,
        'path' => $one('#<html [^>]*data-path="([^"]*)"#')[1] ?? null,
        'articleLang' => $one('#<article class="post" lang="([^"]*)"#')[1] ?? null,
        'h1' => $h1 ? $dec($h1[1]) : null,
        'dateTime' => $time ? $dec($time[1]) : null,
        'time' => $time ? $dec($time[2]) : null,
        'dataRaw' => $data[1] ?? null,
        'data' => $data ? json_decode($data[1], true) : null,
        'canonical' => $canonical[1],
        'alternates' => array_map(static fn (array $a): string => "$a[1] $a[2]", $alternates),
        'ldRaw' => $ld[1],
        'ld' => $byType,
    ];
};
$noLeftovers = static fn (string $html): bool => preg_match('/%%[A-Z_]+%%/', $html) === 0 && !str_contains($html, '<!--slot:') && !str_contains($html, '/x-template/');

// ---------- the fixture: an official Bulgarian notice, translated into every other language ----------

$fp = static fn (string $f, mixed $v): string => Catalog::fingerprint($f, $v);
/** A translation row of $post: every field given is current, origin 'seed', unless $origins says otherwise. */
$tr = static function (array $post, string $locale, array $values, array $origins = [], string $at = '2026-12-02 00:00:00') use ($fp): array {
    $h = [];
    $o = [];
    foreach ($values as $f => $value) {
        $h[$f] = $fp($f, $post[$f] ?? null);
        $o[$f] = $origins[$f] ?? 'seed';
    }
    $row = ['post_id' => $post['id'], 'locale' => $locale];
    foreach (News::FIELDS as $f) {
        $row[$f] = $values[$f] ?? null;
    }
    return $row + ['source_hashes' => json_store($h), 'origins' => json_store($o), 'updated_by' => null, 'updated_at' => $at];
};
$post = static fn (int $id, string $slug, string $src, array $over = []): array => $over + [
    'id' => $id, 'slug' => $slug, 'source_lang' => $src, 'status' => 'published', 'official' => 0,
    'post_date' => '2025-09-01', 'published_at' => '2025-09-01 10:19:00', 'title' => "Title $id", 'excerpt' => "Excerpt $id",
    'description' => null, 'cover_image_id' => null, 'cover_alt' => null, 'body_md' => "Body of post $id.\n\n## Heading\n\nText.",
    'revision' => 3, 'deleted_at' => null, 'created_by' => null, 'updated_by' => null,
    'created_at' => '2025-09-01 10:19:00', 'updated_at' => '2026-12-02 08:00:00',
];

$slug = 'dostavka-na-senzori-test';
$P = $post(7, $slug, 'bg', [
    'official' => 1, 'post_date' => '2020-08-11', 'title' => 'Доставка на сензори', 'excerpt' => 'Ерглон обявява процедура за избор на изпълнител.',
    'description' => 'Процедура за доставка на сензори по проекта.', 'cover_image_id' => 11, 'cover_alt' => 'Сензорът на масата',
    'body_md' => "Първи абзац за [продуктите](/products/) и **важен** текст.\n\n## Срокове\n\n- Покана\n- Оферта",
]);
$images = [
    11 => ['id' => 11, 'post_id' => 7, 'path_base' => "/files/news/$slug/cover", 'ext' => 'webp', 'widths' => '', 'width' => 1200, 'height' => 630, 'sort_order' => 0, 'origin' => 'seed'],
    12 => ['id' => 12, 'post_id' => 7, 'path_base' => '/uploads/news/7/0123456789abcdef', 'ext' => 'webp', 'widths' => '[480,960,1600]', 'width' => 1600, 'height' => 900, 'sort_order' => 1, 'origin' => 'upload'],
];
// A DOC, a DOCX and a PDF, none linked from the body; the DOC's label is translated into English and French. The PDF's
// size reads differently in each language (2.3 MB, 2,3 MB); the others' read the same in all seven.
$atts = [
    ['id' => 1, 'post_id' => 7, 'label' => 'Образец на оферта', 'label_i18n' => json_store(['en' => 'Offer form', 'fr' => 'Formulaire d’offre']),
        'file_path' => "/files/news/$slug/obrazec.doc", 'ext' => 'doc', 'file_bytes' => 98304, 'sort_order' => 0, 'origin' => 'seed'],
    ['id' => 2, 'post_id' => 7, 'label' => 'Декларация', 'label_i18n' => null,
        'file_path' => "/files/news/$slug/deklaracia.docx", 'ext' => 'docx', 'file_bytes' => 318879, 'sort_order' => 1, 'origin' => 'seed'],
    ['id' => 3, 'post_id' => 7, 'label' => 'Указания', 'label_i18n' => null,
        'file_path' => "/files/news/$slug/ukazania.pdf", 'ext' => 'pdf', 'file_bytes' => 2359296, 'sort_order' => 2, 'origin' => 'seed'],
];
$own = [
    'en' => ['Delivery of sensors', 'Text about [the products](/products/).'],
    'fr' => ['Livraison de capteurs', 'Texte sur [les produits](/products/).'],
    'de' => ['Lieferung von Sensoren', 'Text über [die Produkte](/products/).'],
    'uk' => ['Постачання сенсорів', 'Текст про [продукти](/products/).'],
    'it' => ['Fornitura di sensori', 'Testo sui [prodotti](/products/).'],
    'es' => ['Suministro de sensores', 'Texto sobre [los productos](/products/).'],
];
$values = [];
foreach ($own as $l => [$title, $body]) {
    $values[$l] = ['title' => $title, 'excerpt' => "$title: excerpt.", 'description' => "$title: description.", 'cover_alt' => "$title: the sensor.",
        'body_md' => "$body\n\n## 2020\n\n- One\n- Two"];
}
$trs = [];
foreach ($values as $l => $vals) {
    $trs[$l] = $tr($P, $l, $vals);
}
$same('the fixture: every language has its own version', ERG_LANGS, News::langs($P, $trs));

// ---------- 1. A post page in every language ----------

$item = static fn (string $page, string $file, string $labelLang, string $label, ?string $orig, string $meta): string => '<li><a href="/files/news/' . $slug . '/' . $file
    . '" download="" hreflang="bg" lang="' . $labelLang . '">' . Render::iconDownload(18) . '<span class="downloads__title">' . e($label)
    . ($orig !== null ? '<span class="downloads__orig" lang="bg">' . e($orig) . '</span>' : '') . '</span><span class="downloads__meta mono" lang="' . $page . '">'
    . e($meta) . '</span></a></li>';
$pages = [];
foreach (ERG_LANGS as $l) {
    $v = News::view($P, $trs, $images, $atts, $l);
    $page = $pages[$l] = Publisher::postPage($tpl('post', $l), $v);
    $p = $parts($page);
    $b = Render::postBlocks($v);
    $url = Render::postUrl($l, $slug);
    // (a) The template is filled: one document, no token, slot or template path left.
    $same("$l: one doctype", 1, $p['doctypes']);
    $check($noLeftovers($page), "$l: no token, slot marker or /x-template/ left");
    // (b)
    $same("$l: the page and the article are in the page language", [$l, $l], [$p['htmlLang'], $p['articleLang']]);
    $same("$l: data-path is the post's address", $url, $p['path']);
    // (c) and (d)
    $same("$l: one canonical, the page itself", [$site . $url], $p['canonical']);
    $same("$l: alternates for all seven languages in site order, then x-default to English",
        array_merge(array_map(static fn (string $x): string => "$x $site" . Render::postUrl($x, $slug), ERG_LANGS), ["x-default $site/$slug/"]), $p['alternates']);
    // (e)
    $same("$l: Organization, BreadcrumbList and NewsArticle, each parsed", ['Organization', 'BreadcrumbList', 'NewsArticle'], array_keys($p['ld']));
    $article = $p['ld']['NewsArticle'] ?? [];
    $same("$l: the NewsArticle is in the page language", $l, $article['inLanguage'] ?? null);
    $same("$l: translationOfWork names the Bulgarian original, except on it",
        $l === 'bg' ? null : ['@type' => 'NewsArticle', '@id' => "$site/bg/$slug/", 'url' => "$site/bg/$slug/", 'inLanguage' => 'bg'], $article['translationOfWork'] ?? null);
    // (f) Hydration: the page data is the view's, and the server's text is what React renders from it.
    $check(is_array($p['data']), "$l: #page-data decodes");
    $same("$l: the page data has no block and no template key: the page carries those", [],
        array_values(array_intersect(['noteHtml', 'coverHtml', 'bodyHtml', 'filesHtml', 'template'], array_keys((array) $p['data']))));
    $same("$l: the page data is Render::postData of the view", Render::postData($v), $p['data']);
    $same("$l: the h1 text is the page data's title; the time text and dateTime are its dateText and date; the article's lang is its textLang",
        [$p['data']['title'] ?? 'x', $p['data']['dateText'] ?? 'x', $p['data']['date'] ?? 'x', $p['data']['textLang'] ?? 'x'], [$p['h1'], $p['time'], $p['dateTime'], $p['articleLang']]);
    $check(str_contains($page, '<div data-post-note="">' . $b['noteHtml'] . '</div>') && str_contains($page, '<div class="post__cover" data-post-cover="">' . $b['coverHtml'] . '</div>')
        && str_contains($page, '<div class="prose post__prose" data-post-body="">' . $b['bodyHtml'] . '</div>') && str_contains($page, '<div data-post-files="">' . $b['filesHtml'] . '</div>'),
        "$l: the four blocks sit in their wrappers, as Render::postBlocks gives them");
    $same("$l: the language switcher's links (two per language) point at this post",
        array_fill_keys(ERG_LANGS, 2), array_map(static fn (string $x): int => substr_count($page, '<a href="' . Render::postUrl($x, $slug) . '" hrefLang="' . $x . '" lang="' . $x . '"'),
            array_combine(ERG_LANGS, ERG_LANGS)));
    // (g) An official notice: no machine flag, the translation is unofficial.
    $note = $l === 'bg' ? '' : '<p class="post__note" role="note" lang="' . $l . '">' . e($t($l, 'news.officialFrom.bg')) . ' <a class="text-link" href="/bg/' . $slug
        . '/" hreflang="bg" lang="' . $l . '">' . e($t($l, 'news.readOriginal')) . '</a></p>';
    $check(str_contains($page, '<div data-post-note="">' . $note . '</div>') && !str_contains($page, 'post__note-flag'), "$l: the note of an official notice");
    // (h)
    $same("$l: the date as Intl writes it", $F['dates'][$l]['2020-08-11'], $p['time']);
    // (i) Every document, sizes as Intl writes them; translated labels with the original beside them.
    $doc = match ($l) {
        'en' => $item($l, 'obrazec.doc', 'en', 'Offer form', 'Образец на оферта', 'DOC · ' . $F['sizes'][$l][98304]),
        'fr' => $item($l, 'obrazec.doc', 'fr', 'Formulaire d’offre', 'Образец на оферта', 'DOC · ' . $F['sizes'][$l][98304]),
        default => $item($l, 'obrazec.doc', 'bg', 'Образец на оферта', null, 'DOC · ' . $F['sizes'][$l][98304]),
    };
    $files = '<section class="post__files" aria-labelledby="post-files" lang="' . $l . '"><h2 id="post-files" class="h4">'
        . e($t($l, $l === 'bg' ? 'news.attachments' : 'news.attachmentsIn.bg')) . '</h2><ul class="downloads">' . $doc
        . $item($l, 'deklaracia.docx', 'bg', 'Декларация', null, 'DOCX · ' . $F['sizes'][$l][318879])
        . $item($l, 'ukazania.pdf', 'bg', 'Указания', null, 'PDF · ' . $F['sizes'][$l][2359296]) . '</ul></section>';
    $check(str_contains($page, '<div data-post-files="">' . $files . '</div>'), "$l: the documents");
    // (j) The cover loads first: fetchpriority on the img, and its preload last in the head.
    $preload = '<link rel="preload" as="image" href="/files/news/' . $slug . '/cover.webp" fetchpriority="high">';
    $check(str_starts_with($b['coverHtml'], '<img src="/files/news/' . $slug . '/cover.webp" alt="' . e($l === 'bg' ? $P['cover_alt'] : $values[$l]['cover_alt']) . '" width="1200"')
        && str_ends_with($b['coverHtml'], ' decoding="async" fetchpriority="high">'), "$l: the cover, its alt text in the page language, fetchpriority high");
    $head = Render::postHead($v);
    $at = strpos($page, $head);
    $check(str_ends_with($head, "\n" . $preload) && $at !== false && $at + strlen($head) < (int) strpos($page, '</head>'), "$l: the head slot holds postHead, which ends with the cover's preload");
    $same("$l: one image preload", 1, substr_count($page, 'rel="preload" as="image"'));
    // (k)
    $check($cspAllows($page), "$l: the page's CSP allows its inline guard");
}

// Hostile text: title, excerpt, description, cover text and a document label, in the original and every translation.
$H = '<img src=x onerror=alert(1)>"\'</script><script>alert(2)</script>%%DATE%%<!--slot:body-->/x-template/';
$hostileBody = "\n\n<script>alert(3)</script>\n\n%%TITLE%% <!--slot:files--> %%PAGE_PATH%% /x-template/";
$Ph = ['title' => $H, 'excerpt' => $H, 'description' => $H, 'cover_alt' => $H, 'body_md' => $P['body_md'] . $hostileBody] + $P;
$trsH = [];
foreach ($values as $l => $vals) {
    $trsH[$l] = $tr($Ph, $l, ['title' => $H, 'excerpt' => $H, 'description' => $H, 'cover_alt' => $H, 'body_md' => $vals['body_md'] . $hostileBody]);
}
$attsH = $atts;
$attsH[0]['label'] = $H;
$attsH[0]['label_i18n'] = null;
$same('hostile: still every language has its own version, and the title fits the 110-character headline', [ERG_LANGS, true], [News::langs($Ph, $trsH), mb_strlen($H) <= 110]);
foreach (ERG_LANGS as $l) {
    $vh = News::view($Ph, $trsH, $images, $attsH, $l);
    $evil = Publisher::postPage($tpl('post', $l), $vh);
    $p = $parts($evil);
    $same("$l, hostile: no markup beyond the plain page's", $tags($pages[$l]), $tags($evil));
    $check(!str_contains($evil, '<script>alert') && !str_contains($evil, '<img src=x'), "$l, hostile: the text is escaped everywhere");
    $same("$l, hostile: the page data and the h1 hold the title exactly", [$H, $H], [$p['data']['title'] ?? null, $p['h1']]);
    $check(is_string($p['dataRaw']) && !str_contains($p['dataRaw'], '<'), "$l, hostile: no < in the page data");
    $check($p['ldRaw'] !== [] && !array_filter($p['ldRaw'], static fn (string $j): bool => str_contains($j, '<')), "$l, hostile: no < in any JSON-LD block");
    $crumbs = $p['ld']['BreadcrumbList']['itemListElement'] ?? [];
    $same("$l, hostile: the headline and the last breadcrumb decode to the title exactly", [$H, $H], [$p['ld']['NewsArticle']['headline'] ?? null, end($crumbs)['name'] ?? null]);
    $same("$l, hostile: the date is filled from the template's token, not from the title", $F['dates'][$l]['2020-08-11'], $p['time']);
    $check(str_contains($evil, '<div class="prose post__prose" data-post-body="">' . Render::postBody($vh) . '</div>'), "$l, hostile: the body block is Render's, unaltered");
    // What is left once the post's own text is taken out: no token, slot or template path at all.
    $check(str_contains($evil, '%%DATE%%') && str_contains($evil, '/x-template/'), "$l, hostile: the post's own %%DATE%% and /x-template/ stay as they are");
    $rest = str_replace([Render::postBody($vh), e($H)], '', (string) preg_replace('#<script type="application/(?:ld\+)?json"[^>]*>.*?</script>#s', '', $evil));
    $check($noLeftovers($rest), "$l, hostile: every token, slot or /x-template/ left on the page is the post's own text");
    $same("$l, hostile: as many links to the post as on the plain page", substr_count($pages[$l], "/$slug/"), substr_count($evil, "/$slug/"));
    $check($cspAllows($evil), "$l, hostile: the CSP still allows the guard");
}

// No own version: the German page once the German row is gone.
$v = News::view($P, array_diff_key($trs, ['de' => 1]), $images, $atts, 'de');
$page = Publisher::postPage($tpl('post', 'de'), $v);
$p = $parts($page);
$same('de without its row: the original, in Bulgarian, dated in German', ['bg', $P['title'], $F['dates']['de']['2020-08-11']], [$p['articleLang'], $p['h1'], $p['time']]);
$same('de without its row: the canonical is the original', ["$site/bg/$slug/"], $p['canonical']);
$check(!str_contains($page, '<link rel="alternate" hreflang='), 'de without its row: no alternates at all');
$check(str_contains($page, '<div data-post-note=""><p class="post__note" role="note" lang="de">' . e($t('de', 'news.originalOnly.bg')) . '</p></div>'), 'de without its row: the note says the post is in Bulgarian only');
$same('de without its row: the page data lists the six other languages', ['en', 'fr', 'uk', 'it', 'es', 'bg'], $p['data']['langs'] ?? null);
$same('de without its row: the NewsArticle is the original\'s, in Bulgarian', ['bg', "$site/bg/$slug/", false],
    [$p['ld']['NewsArticle']['inLanguage'] ?? null, $p['ld']['NewsArticle']['mainEntityOfPage'] ?? null, isset($p['ld']['NewsArticle']['translationOfWork'])]);
$check($noLeftovers($page) && $cspAllows($page), 'de without its row: filled, and the guard allowed');
// A post in its original only: no page of it has alternates.
foreach (ERG_LANGS as $l) {
    $page = Publisher::postPage($tpl('post', $l), News::view($P, [], $images, $atts, $l));
    $same("$l, a post in its original only: the canonical is the original, and no alternates", [["$site/bg/$slug/"], false],
        [$parts($page)['canonical'], str_contains($page, '<link rel="alternate" hreflang=')]);
}

// No cover: the date plate, and no image preload.
$Pn = ['cover_image_id' => null, 'post_date' => '2025-09-01'] + $P;
$plate = '<div class="date-plate grid-bg" aria-hidden="true"><span class="date-plate__day">01</span><span class="date-plate__ym mono">09 / 2025</span></div>';
$same('the date plate of 2025-09-01', $plate, Render::datePlate('2025-09-01'));
foreach (ERG_LANGS as $l) {
    $v = News::view($Pn, $trs, $images, $atts, $l);
    $page = Publisher::postPage($tpl('post', $l), $v);
    $check(str_contains($page, '<div class="post__cover" data-post-cover="">' . $plate . '</div>'), "$l, no cover: the date plate");
    $check(!str_contains($page, 'rel="preload" as="image"') && !str_contains($page, 'imagesrcset'), "$l, no cover: no image preload");
    $pn = $parts($page);
    $same("$l, no cover: the date as Intl writes it, and a null image in the page data", [$F['dates'][$l]['2025-09-01'], true, null],
        [$pn['time'], array_key_exists('image', (array) $pn['data']), $pn['data']['image'] ?? null]);
}

// An uploaded cover: its widths in the img and in the preload.
$up = '/uploads/news/7/0123456789abcdef';
$srcset = "$up.480.webp 480w, $up.960.webp 960w, $up.1600.webp 1600w";
foreach (['en', 'bg'] as $l) {
    $v = News::view(['cover_image_id' => 12] + $P, $trs, $images, $atts, $l);
    $page = Publisher::postPage($tpl('post', $l), $v);
    $check(str_contains($page, '<div class="post__cover" data-post-cover=""><img src="' . $up . '.960.webp" srcset="' . $srcset . '" sizes="(min-width: 960px) 880px, 92vw" alt="'
        . e($l === 'bg' ? $P['cover_alt'] : $values[$l]['cover_alt']) . '" width="1600" height="900" decoding="async" fetchpriority="high"></div>'), "$l, uploaded cover: srcset, sizes and fetchpriority");
    $head = Render::postHead($v);
    $check(str_ends_with($head, "\n" . '<link rel="preload" as="image" imagesrcset="' . $srcset . '" imagesizes="(min-width: 960px) 880px, 92vw" fetchpriority="high">')
        && str_contains($page, $head), "$l, uploaded cover: the head slot ends with the preload of its widths");
}

// A machine translation is flagged in the note and the page data; the page of another language is not.
$trsM = ['en' => $tr($P, 'en', $values['en'], ['title' => 'machine'])] + $trs;
$page = Publisher::postPage($tpl('post', 'en'), News::view($P, $trsM, $images, $atts, 'en'));
$check(str_contains($page, '<div data-post-note=""><p class="post__note" role="note" lang="en"><strong class="post__note-flag">' . e($t('en', 'news.machine')) . '</strong> '
    . e($t('en', 'news.officialFrom.bg')) . ' <a class="text-link" href="/bg/' . $slug . '/" hreflang="bg" lang="en">'), 'machine: the en note carries the flag first');
$same('machine: the en page data says so; the fr page\'s does not', [true, false],
    [$parts($page)['data']['machine'] ?? null, $parts(Publisher::postPage($tpl('post', 'fr'), News::view($P, $trsM, $images, $atts, 'fr')))['data']['machine'] ?? null]);

foreach (['../x', 'Bad_Slug', '', "x\n"] as $bad) {
    $throws('postPage refuses ' . $show($bad), InvalidArgumentException::class, static fn () => Publisher::postPage($tpl('post', 'en'), ['slug' => $bad] + News::view($P, $trs, $images, [], 'en')));
}

// ---------- 2. The news page ----------

$Q = $post(8, 'second-post', 'en');
$R = $post(9, 'third-post', 'bg', ['title' => 'Трета', 'cover_image_id' => 21]);
$imagesR = [21 => ['id' => 21, 'post_id' => 9, 'path_base' => '/uploads/news/9/fedcba9876543210', 'ext' => 'webp', 'widths' => '[480]', 'width' => 480, 'height' => 320, 'sort_order' => 0, 'origin' => 'upload']];
foreach (ERG_LANGS as $l) {
    $cards = [News::card($P, $trs[$l] ?? null, $images, $l), News::card($Q, null, [], $l), News::card($R, null, $imagesR, $l)];
    $page = Publisher::newsPage($tpl('news', $l), $l, $cards, 12);
    $p = $parts($page);
    $same("$l, news page: one doctype", 1, $p['doctypes']);
    $check($noLeftovers($page), "$l, news page: no token, slot marker or /x-template/ left");
    $same("$l, news page: data-path, canonical, and every language plus x-default as alternates",
        [Render::url($l, '/news/'), [$site . Render::url($l, '/news/')], 8], [$p['path'], $p['canonical'], count($p['alternates'])]);
    $check(str_contains($page, '<div class="news-list" data-news="">' . Render::newsList($l, $cards) . '</div>'), "$l, news page: the list sits in [data-news]");
    $same("$l, news page: one grid of three cards", [1, 3], [substr_count($page, '<ul class="news-grid">'), substr_count($page, '<li class="card news-card lock"')]);
    preg_match_all('#<a class="card__stretch" href="([^"]*)"#', $page, $m);
    $same("$l, news page: the cards link to the posts in the page language, in the order given",
        [Render::postUrl($l, $slug), Render::postUrl($l, 'second-post'), Render::postUrl($l, 'third-post')], $m[1]);
    $same("$l, news page: the page data, without the list", ['kind' => 'news', 'lang' => $l, 'revision' => 12, 'count' => 3], $p['data']);
    $head = Render::newsHead($l);
    $at = strpos($page, $head);
    $check($at !== false && $at + strlen($head) < (int) strpos($page, '</head>'), "$l, news page: the head slot holds newsHead");
    $check($cspAllows($page), "$l, news page: the CSP allows its inline guard");
    $empty = Publisher::newsPage($tpl('news', $l), $l, [], 0);
    $check(str_contains($empty, '<div class="news-list" data-news=""><p class="muted">' . e($t($l, 'news.empty')) . '</p></div>') && $noLeftovers($empty),
        "$l, news page without posts: the line that there is no news yet");
    $same("$l, news page without posts: the page data", ['kind' => 'news', 'lang' => $l, 'revision' => 0, 'count' => 0], $parts($empty)['data']);
}

// ---------- 3. pageKind: what a run may write ----------

$kinds = [
    'covid-19/index.html' => 'post', 'fr/covid-19/index.html' => 'post', 'bg/thruvision/index.html' => 'post', str_repeat('a', 120) . '/index.html' => 'post',
    'news/index.html' => 'news', 'bg/news/index.html' => 'news', 'products/index.html' => 'catalog', 'uk/products/index.html' => 'catalog',
    'product/x/index.html' => 'product', 'de/product/x/index.html' => 'product', 'sitemap-news.xml' => 'sitemap-news', 'sitemap-products.xml' => 'sitemap-products',
    'fr/index.html' => null, 'admin/index.html' => null, 'x-template/index.html' => null, 'fr/x-template/index.html' => null, 'a/b/index.html' => null,
    'Covid/index.html' => null, 'covid-19/index.htm' => null, 'en/covid-19/index.html' => null, 'index.html' => null, str_repeat('a', 121) . '/index.html' => null,
    'fr/fr/index.html' => null, 'shop/index.html' => null, 'fr/shop/index.html' => null, 'wp-admin/index.html' => null, 'files/index.html' => null,
    'uploads/index.html' => null, 'api/index.html' => null, 'fr/sitemap-news.xml' => null, 'sitemap.xml' => null, "covid-19/index.html\n" => null,
    '../x/index.html' => null, 'covid-19//index.html' => null, '/covid-19/index.html' => null, '-x/index.html' => null, 'news/x/index.html' => null,
    'products/x/index.html' => null, 'fr/product/index.html' => null,
];
foreach ($kinds as $rel => $kind) {
    $same('pageKind ' . $show((string) $rel), $kind, Publisher::pageKind((string) $rel));
}

// ---------- 4. reconcile: what a run keeps and deletes ----------

$old = [
    'product/a/index.html' => 'pa', 'fr/product/a/index.html' => 'pfa', 'products/index.html' => 'cat', 'sitemap-products.xml' => 'sp',
    'covid-19/index.html' => 'c1', 'fr/covid-19/index.html' => 'c2', 'gone/index.html' => 'g1', 'news/index.html' => 'n1', 'sitemap-news.xml' => 'sn',
    'shop/index.html' => 'sh', 'weird' => 'w',
];
$r = Publisher::reconcile($old, ['covid-19/index.html' => 'c1new'], ['catalog' => 'skipped', 'news' => 'unavailable'], []);
$same('reconcile, news unavailable and catalogue skipped: nothing deleted, every old page kept with its sha1, the rewritten one with its new sha1', [
    'files' => ['covid-19/index.html' => 'c1new', 'product/a/index.html' => 'pa', 'fr/product/a/index.html' => 'pfa', 'products/index.html' => 'cat', 'sitemap-products.xml' => 'sp',
        'fr/covid-19/index.html' => 'c2', 'gone/index.html' => 'g1', 'news/index.html' => 'n1', 'sitemap-news.xml' => 'sn'],
    'delete' => [],
], $r);
$r = Publisher::reconcile($old, ['covid-19/index.html' => 'x', 'news/index.html' => 'n2', 'sitemap-news.xml' => 'sn2'], ['catalog' => 'skipped', 'news' => 'ok'], ['fr/covid-19/index.html']);
$same('reconcile, news ok: the post no longer written is deleted, the carried one kept with its old sha1, the skipped catalogue kept', [
    'files' => ['covid-19/index.html' => 'x', 'news/index.html' => 'n2', 'sitemap-news.xml' => 'sn2', 'product/a/index.html' => 'pa', 'fr/product/a/index.html' => 'pfa',
        'products/index.html' => 'cat', 'sitemap-products.xml' => 'sp', 'fr/covid-19/index.html' => 'c2'],
    'delete' => ['gone/index.html'],
], $r);
$r = Publisher::reconcile($old, [], ['catalog' => 'ok', 'news' => 'ok'], []);
$same('reconcile, both ok and nothing written: every product and post page goes; the lists, sitemaps, reserved and foreign paths are forgotten, never deleted', [
    'files' => [], 'delete' => ['product/a/index.html', 'fr/product/a/index.html', 'covid-19/index.html', 'fr/covid-19/index.html', 'gone/index.html'],
], $r);
$r = Publisher::reconcile($old, [], ['catalog' => 'failed', 'news' => 'failed'], []);
$same('reconcile, both failed: nothing deleted, the nine publishable old files kept', [[], 9], [$r['delete'], count($r['files'])]);
$same('reconcile: a part with no state counts as skipped', ['c1', []], [Publisher::reconcile(['covid-19/index.html' => 'c1'], [], [], [])['files']['covid-19/index.html'] ?? null,
    Publisher::reconcile(['covid-19/index.html' => 'c1'], [], [], [])['delete']]);
$same('reconcile: a broken sha1 in the record is kept as ""', ['covid-19/index.html' => ''],
    Publisher::reconcile(['covid-19/index.html' => ['not', 'a', 'sha']], [], ['news' => 'failed'], [])['files']);

// ---------- 5. newsFiles: every news file of a run ----------

$A = $post(10, 'alpha-post', 'bg', ['post_date' => '2025-09-02', 'title' => 'Алфа', 'body_md' => 'Текст на алфа.']);
$B = $post(11, 'beta-post', 'en', ['updated_at' => '2026-11-30 10:00:00']);
$rows = [$A, $B, $post(12, 'news', 'en'), $post(13, 'Bad_Slug', 'en')];
$trsAB = [10 => [
    'en' => $tr($A, 'en', ['title' => 'Alpha', 'body_md' => 'Text of alpha.'], [], '2026-12-03 09:00:00'),
    'fr' => $tr($A, 'fr', ['title' => 'Alpha fr']),
]];
$logSince();
$gen = Publisher::newsFiles($rows, $trsAB, [], [], 5);
$check($gen instanceof Generator, 'newsFiles is a generator');
$out = [];
foreach ($gen as $rel => $html) {
    $out[] = [$rel, $html];
}
$expect = [];
foreach (ERG_LANGS as $l) {
    $pre = $l === 'en' ? '' : "$l/";
    array_push($expect, "{$pre}alpha-post/index.html", "{$pre}beta-post/index.html", "{$pre}news/index.html");
}
$expect[] = 'sitemap-news.xml';
$same('newsFiles: per language its post pages then its news page, the sitemap last; nothing for "news" or "Bad_Slug"', $expect, array_column($out, 0));
$logged = $logSince();
$check(str_contains($logged, '[publish] skipped post with a reserved or malformed slug: news') && str_contains($logged, '[publish] skipped post with a reserved or malformed slug: Bad_Slug'),
    'newsFiles logs the slugs it skips: ' . trim($logged));
$check(!in_array(null, array_column($out, 1), true), 'newsFiles: every page rendered');
foreach (array_column($out, 0) as $rel) {
    $check($rel === 'sitemap-news.xml' || Publisher::pageKind($rel) !== null, "newsFiles: $rel is a path a run may write");
}
$byPath = array_column($out, 1, 0);
foreach (ERG_LANGS as $l) {
    $vA = News::view($A, $trsAB[10], [], [], $l);
    $vB = News::view($B, [], [], [], $l);
    $pre = $l === 'en' ? '' : "$l/";
    $check(($byPath["{$pre}alpha-post/index.html"] ?? null) === Publisher::postPage($tpl('post', $l), $vA)
        && ($byPath["{$pre}beta-post/index.html"] ?? null) === Publisher::postPage($tpl('post', $l), $vB), "newsFiles, $l: each post page is postPage of its view");
    $check(($byPath["{$pre}news/index.html"] ?? null) === Publisher::newsPage($tpl('news', $l), $l, [$vA, $vB], 5), "newsFiles, $l: the news page lists both posts in row order, with the revision given");
}
$same('newsFiles: alpha has its own version in English (title and body) but not in French (title only)', [['en', 'bg'], 'en', 'bg'],
    [$parts($byPath['alpha-post/index.html'])['data']['langs'] ?? null, $parts($byPath['alpha-post/index.html'])['data']['textLang'] ?? null,
        $parts($byPath['fr/alpha-post/index.html'])['data']['textLang'] ?? null]);
// One URL per post per language with its own version; lastmod the later of the post's and the translation's change.
$urlset = '<?xml version="1.0" encoding="UTF-8"?>' . "\n" . '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">' . "\n";
$alphaAlts = '<xhtml:link rel="alternate" hreflang="en" href="https://erglon.com/alpha-post/"/><xhtml:link rel="alternate" hreflang="bg" href="https://erglon.com/bg/alpha-post/"/>'
    . '<xhtml:link rel="alternate" hreflang="x-default" href="https://erglon.com/alpha-post/"/>';
$same('newsFiles: sitemap-news.xml, byte for byte', $urlset
    . '<url><loc>https://erglon.com/alpha-post/</loc><lastmod>2026-12-03</lastmod>' . $alphaAlts . "</url>\n"
    . '<url><loc>https://erglon.com/bg/alpha-post/</loc><lastmod>2026-12-02</lastmod>' . $alphaAlts . "</url>\n"
    . '<url><loc>https://erglon.com/beta-post/</loc><lastmod>2026-11-30</lastmod>' . "</url>\n"
    . "</urlset>\n", $byPath['sitemap-news.xml'] ?? null);
$xml = simplexml_load_string((string) ($byPath['sitemap-news.xml'] ?? ''));
$check($xml !== false && count($xml->url) === 3, 'newsFiles: the sitemap parses as XML');

// No posts: the empty list in every language and an empty urlset.
$out = iterator_to_array(Publisher::newsFiles([], [], [], [], 0));
$same('newsFiles without posts: the seven news pages and the sitemap', array_merge(array_map(static fn (string $l): string => ltrim(Render::url($l, '/news/'), '/') . 'index.html', ERG_LANGS),
    ['sitemap-news.xml']), array_keys($out));
$same('newsFiles without posts: an empty urlset', $urlset . "</urlset>\n", $out['sitemap-news.xml'] ?? null);
$check(str_contains((string) ($out['uk/news/index.html'] ?? ''), '<p class="muted">' . e($t('uk', 'news.empty')) . '</p>'), 'newsFiles without posts: the empty line');

// A post whose page fails to render yields null in every language (its last published file stays), is logged each
// time, and is left out of the lists and the sitemap; the other posts go on.
$logSince();
$out = [];
foreach (Publisher::newsFiles([$A, $B], $trsAB, [11 => 'not an array'], [], 1) as $rel => $html) {
    $out[] = [$rel, $html];
}
$same('newsFiles, a failing post: null for its seven paths, and only those', array_map(static fn (string $l): string => ($l === 'en' ? '' : "$l/") . 'beta-post/index.html', ERG_LANGS),
    array_values(array_column(array_filter($out, static fn (array $o): bool => $o[1] === null), 0)));
$byPath = array_column($out, 1, 0);
$same('newsFiles, a failing post: left out of the lists', array_fill(0, 7, 1),
    array_map(static fn (string $l): mixed => $parts((string) ($byPath[ltrim(Render::url($l, '/news/'), '/') . 'index.html'] ?? ''))['data']['count'] ?? null, ERG_LANGS));
$check(!str_contains((string) ($byPath['sitemap-news.xml'] ?? 'beta-post'), 'beta-post') && str_contains((string) ($byPath['sitemap-news.xml'] ?? ''), 'alpha-post'),
    'newsFiles, a failing post: left out of the sitemap');
$logged = $logSince();
$same('newsFiles, a failing post: logged once per language, with the error', [7, 7], [substr_count($logged, '[publish] post beta-post ('), substr_count($logged, 'TypeError')]);

// ---------- the log ----------

$logged = (string) file_get_contents($log);
@unlink($log);
$check(!str_contains($logged, 'format block missing or malformed') && !str_contains($logged, 'deprecated:'), 'nothing unexpected was logged: ' . trim($logged));

$n = count(ERG_LANGS);
echo $fail ? "news publisher: $fail of $count checks failed\n"
    : "news publisher: $count checks pass ($n languages: post pages plain, hostile, without their own version, without a cover, machine-translated; news pages; pageKind, reconcile, newsFiles)\n";
exit($fail ? 1 : 0);
