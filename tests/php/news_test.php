<?php
// News.php and Render.php without a database. Which languages have their own version of a post,
// and what a page in each language shows: the fingerprint rule, the per-field fallbacks, machine translations. Text
// normalisation. Dates and file sizes in every language against the Intl texts pinned in tests/fixtures/news-format.json
// (tests/fixtures/make-news-format.mjs), which the build's format blocks must reproduce. The markup of the note, cover,
// body, files and news list, the page data, and the head of post and news pages. Also: ERG_RESERVED_TOP (core.php)
// repeats the slug-shaped names of src/content/reserved.json "top", and the build ships every news string in every
// language. Reads the build's PHP strings and one post template: needs `npm run build` (dist/private).
// news_publisher_test.php puts these blocks into the built templates in every language.
declare(strict_types=1);

$root = dirname(__DIR__, 2);
define('ERG_SITE_ROOT', $root . '/dist');
define('ERG_PRIVATE', ERG_SITE_ROOT . '/private');
require $root . '/public/private/lib/core.php';
$missing = array_values(array_filter([...array_map(static fn (string $l): string => "i18n/$l.json", ERG_LANGS), 'templates/post.bg.html'],
    static fn (string $f): bool => !is_file(ERG_PRIVATE . '/' . $f)));
if ($missing) {
    fwrite(STDERR, 'news: dist/private has no ' . implode(', ', $missing) . ": run npm run build first\n");
    exit(1);
}
spl_autoload_register(static function (string $class) use ($root): void {
    $file = $root . '/public/private/lib/' . $class . '.php';
    if (preg_match('/^[A-Z][A-Za-z0-9]+$/', $class) === 1 && is_file($file)) {
        require $file;
    }
});
mb_internal_encoding('UTF-8');
// As bootstrap.php has it: a warning is an exception, so a notice in News or Render fails here as it would fail a page.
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
$log = (string) tempnam(sys_get_temp_dir(), 'news');
ini_set('error_log', $log);
$F = json_decode((string) file_get_contents($root . '/tests/fixtures/news-format.json'), true, 512, JSON_THROW_ON_ERROR);

$fail = 0;
$count = 0;
/** JSON for a failure message; the narrow and the no-break space are spelled out, as they look like spaces. */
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

// ---------- the fixture: a Bulgarian post and its translations ----------

$fp = static fn (string $f, mixed $v): string => Catalog::fingerprint($f, $v);
/**
 * A translation row of $post. Every field given is current (its fingerprint is that of the post's field as stored)
 * unless $hashes gives another; every origin is 'seed' unless $origins gives another.
 */
$tr = static function (array $post, string $locale, array $values, array $hashes = [], array $origins = [], string $at = '2026-12-02 00:00:00') use ($fp): array {
    $h = [];
    $o = [];
    foreach ($values as $f => $value) {
        $h[$f] = $hashes[$f] ?? $fp($f, $post[$f] ?? null);
        $o[$f] = $origins[$f] ?? 'seed';
    }
    $row = ['post_id' => $post['id'], 'locale' => $locale];
    foreach (News::FIELDS as $f) {
        $row[$f] = $values[$f] ?? null;
    }
    return $row + ['source_hashes' => json_store($h), 'origins' => json_store($o), 'updated_by' => null, 'updated_at' => $at];
};

$slug = 'dostavka-na-senzori-test';
$P = [
    'id' => 7, 'slug' => $slug, 'source_lang' => 'bg', 'status' => 'published', 'official' => 0,
    'post_date' => '2020-08-11', 'published_at' => '2020-08-11 09:30:00',
    'title' => 'Доставка на сензори', 'excerpt' => 'Ерглон обявява процедура за избор на изпълнител.',
    'description' => 'Процедура за доставка на сензори по проекта.', 'cover_image_id' => 11, 'cover_alt' => 'Сензорът на масата',
    'body_md' => "Първи абзац за [продуктите](/products/) и **важен** текст.\n\n![Схема](image:12)\n\n![Чужда снимка](image:13)\n\n## Срокове\n\n- Покана\n- Оферта",
    'revision' => 4, 'deleted_at' => null, 'created_by' => null, 'updated_by' => null,
    'created_at' => '2026-12-02 00:00:00', 'updated_at' => '2026-11-30 08:00:00',
];
$images = [
    11 => ['id' => 11, 'post_id' => 7, 'path_base' => "/files/news/$slug/cover", 'ext' => 'webp', 'widths' => '', 'width' => 1200, 'height' => 630, 'sort_order' => 0, 'origin' => 'seed'],
    12 => ['id' => 12, 'post_id' => 7, 'path_base' => '/uploads/news/7/0123456789abcdef', 'ext' => 'webp', 'widths' => '[480,960,1600]', 'width' => 1600, 'height' => 900, 'sort_order' => 1, 'origin' => 'upload'],
    // Another post's picture: a body line naming it renders nothing.
    13 => ['id' => 13, 'post_id' => 8, 'path_base' => '/files/news/other-post/cover', 'ext' => 'webp', 'widths' => '', 'width' => 800, 'height' => 600, 'sort_order' => 0, 'origin' => 'seed'],
];
$enBody = "First paragraph about [the products](/products/) and **important** text.\n\n![Diagram](image:12)\n\n## Deadlines\n\n- Invitation\n- Offer";
$ukBody = "Перший абзац українською мовою про постачання сенсорів для проєкту, який компанія виконує разом із партнерами, і про умови участі в процедурі для всіх постачальників, що відповідають вимогам замовника.\n\nДругий абзац про строки подання пропозицій.";
$trs = [
    // Title and body current.
    'en' => $tr($P, 'en', ['title' => 'Delivery of sensors', 'excerpt' => 'Erglon announces a procedure to choose a contractor.', 'body_md' => $enBody]),
    // The body was translated from an older body: no own version.
    'fr' => $tr($P, 'fr', ['title' => 'Livraison de capteurs', 'excerpt' => 'Extrait.', 'body_md' => 'Corps en français.'], ['body_md' => $fp('body_md', 'an older body')]),
    // Current, the title machine-translated.
    'de' => $tr($P, 'de', ['title' => 'Lieferung von Sensoren', 'excerpt' => 'Auszug.', 'description' => 'Beschreibung.', 'cover_alt' => 'Der Sensor auf dem Tisch',
        'body_md' => "Erster Absatz.\n\n![Schema](image:12)"], [], ['title' => 'machine']),
    // Current, but the excerpt was translated from an older excerpt.
    'uk' => $tr($P, 'uk', ['title' => 'Постачання сенсорів', 'excerpt' => 'Застарілий уривок.', 'body_md' => $ukBody], ['excerpt' => $fp('excerpt', 'an older excerpt')]),
    // Current, the description left empty.
    'es' => $tr($P, 'es', ['title' => 'Suministro de sensores', 'excerpt' => 'Extracto en español.', 'description' => '', 'body_md' => 'Cuerpo en español.']),
    // No it row at all.
];
$v = [];
foreach (ERG_LANGS as $l) {
    $v[$l] = News::view($P, $trs, $images, [], $l);
}
$note = static fn (string $lang, string $inner): string => '<p class="post__note" role="note" lang="' . $lang . '">' . $inner . '</p>';
/** The note of a translated page: what it was translated from, then the link to the original. */
$translatedNote = static fn (string $lang, string $key, string $flag = ''): string => $note($lang, $flag . e($t($lang, $key)) . ' <a class="text-link" href="/bg/'
    . $slug . '/" hreflang="bg" lang="' . $lang . '">' . e($t($lang, 'news.readOriginal')) . '</a>');
$onlyNote = static fn (string $lang): string => $note($lang, e($t($lang, 'news.originalOnly.bg')));

// ---------- 1. Own versions, and what each page language shows ----------

$same('langs: the source and every language whose title and body are current, in site order', ['en', 'de', 'uk', 'es', 'bg'], News::langs($P, $trs));

$same('en: own, translated, in English, no machine flag, x-default English', [true, true, 'en', false, 'en'],
    [$v['en']['own'], $v['en']['translated'], $v['en']['textLang'], $v['en']['machine'], $v['en']['xDefault']]);
$same('en: the translated title, excerpt and body', ['Delivery of sensors', 'Erglon announces a procedure to choose a contractor.', $enBody],
    [$v['en']['title'], $v['en']['excerpt'], $v['en']['body']]);
$same('en: no translated description, so the translated excerpt (never the original\'s)', $v['en']['excerpt'], $v['en']['description']);
$same('en: no translated cover text, so the original\'s, marked as Bulgarian', ['Сензорът на масата', 'bg'], [$v['en']['coverAlt'], $v['en']['coverAltLang']]);

$same('fr (body outdated): no own version, the original in Bulgarian', [false, false, 'bg', false],
    [$v['fr']['own'], $v['fr']['translated'], $v['fr']['textLang'], $v['fr']['machine']]);
$same('fr: every field is the original\'s', [$P['title'], $P['excerpt'], $P['description'], $P['body_md'], $P['cover_alt'], 'bg'],
    [$v['fr']['title'], $v['fr']['excerpt'], $v['fr']['description'], $v['fr']['body'], $v['fr']['coverAlt'], $v['fr']['coverAltLang']]);
$same('fr: the note says the post is in Bulgarian only', $onlyNote('fr'), Render::postNote($v['fr']));

$same('de: a current machine-translated title flags the page', [true, true, 'de'], [$v['de']['own'], $v['de']['machine'], $v['de']['textLang']]);
$check(str_contains(Render::postNote($v['de']), '<strong class="post__note-flag">' . e($t('de', 'news.machine')) . '</strong> '), 'de: the note carries the machine flag');
$same('de: the note, flag first', $translatedNote('de', 'news.translatedFrom.bg', '<strong class="post__note-flag">' . e($t('de', 'news.machine')) . '</strong> '),
    Render::postNote($v['de']));
$same('de: the translated description and cover text', ['Beschreibung.', 'Der Sensor auf dem Tisch', 'de'], [$v['de']['description'], $v['de']['coverAlt'], $v['de']['coverAltLang']]);

$same('uk: an outdated excerpt is derived from the translated body', News::line(Markdown::newsExcerpt($ukBody)), $v['uk']['excerpt']);
$check(!in_array($v['uk']['excerpt'], ['', $P['excerpt'], 'Застарілий уривок.'], true), 'uk: the excerpt is neither the original\'s nor the outdated one');
$check(mb_strlen($v['uk']['excerpt']) <= 220 && str_ends_with($v['uk']['excerpt'], '…'), 'uk: the derived excerpt is cut at 220 and ends with an ellipsis');
$same('uk: no description, so the derived excerpt', $v['uk']['excerpt'], $v['uk']['description']);
$same('uk: the note, without a machine flag', $translatedNote('uk', 'news.translatedFrom.bg'), Render::postNote($v['uk']));

$same('es: an empty translated description gives the translated excerpt', 'Extracto en español.', $v['es']['description']);
$same('it (no row): no own version', [false, 'bg', $P['title']], [$v['it']['own'], $v['it']['textLang'], $v['it']['title']]);
$same('it: the note says the post is in Bulgarian only', $onlyNote('it'), Render::postNote($v['it']));

$same('bg (the source): own, not a translation, no note', [true, false, 'bg', ''], [$v['bg']['own'], $v['bg']['translated'], $v['bg']['textLang'], Render::postNote($v['bg'])]);
$same('en: the note of an ordinary translation', $translatedNote('en', 'news.translatedFrom.bg'), Render::postNote($v['en']));
$official = ['official' => 1] + $P;
$same('official notice: the en note says the translation is unofficial', $translatedNote('en', 'news.officialFrom.bg'), Render::postNote(News::view($official, $trs, $images, [], 'en')));
$same('official notice: the bg page still has no note', '', Render::postNote(News::view($official, $trs, $images, [], 'bg')));

foreach (ERG_LANGS as $l) {
    $same("$l: the view's languages, date, date text, revision and source", [['en', 'de', 'uk', 'es', 'bg'], '2020-08-11', $F['dates'][$l]['2020-08-11'], 4, 'bg', $l],
        [$v[$l]['langs'], $v[$l]['date'], $v[$l]['dateText'], $v[$l]['revision'], $v[$l]['sourceLang'], $v[$l]['lang']]);
}
$same('a post without English: x-default is the original', 'bg', News::view($P, array_diff_key($trs, ['en' => 1]), $images, [], 'de')['xDefault']);
$throws('an unknown page language', InvalidArgumentException::class, static fn () => News::view($P, $trs, $images, [], 'xx'));

// A translation of an empty source field counts for nothing.
$noDesc = ['description' => null] + $P;
$es = $tr($noDesc, 'es', ['title' => 'Suministro de sensores', 'excerpt' => 'Extracto en español.', 'description' => 'Descripción.', 'body_md' => 'Cuerpo en español.']);
$same('a translated description of an empty source field is ignored', 'Extracto en español.', News::view($noDesc, ['es' => $es], $images, [], 'es')['description']);
$same('a row filed under another language counts for nothing', ['bg'], News::langs($P, ['de' => $trs['en']]));

// ---------- 2. Fingerprints ----------

$crlf = ['body_md' => str_replace("\n", "\r\n", $P['body_md']) . "\r\n"] + $P;
$same('the source body with CR LF line ends and a trailing newline: every translation stays current', ['en', 'de', 'uk', 'es', 'bg'], News::langs($crlf, $trs));
$changed = ['title' => mb_substr($P['title'], 0, -1) . 'я'] + $P;
$same('one character of the source title changed: only the source has its own version', ['bg'], News::langs($changed, $trs));
foreach (array_diff(ERG_LANGS, ['bg']) as $l) {
    $x = News::view($changed, $trs, $images, [], $l);
    $same("changed title, $l: the original, with the note that it is in Bulgarian only", [false, 'bg', $changed['title'], $P['body_md'], $onlyNote($l)],
        [$x['own'], $x['textLang'], $x['title'], $x['body'], Render::postNote($x)]);
}

// ---------- 3. Normalisation: what reaches a page is what the HTML parser keeps ----------

$same('line: CR LF, NUL and BEL', 'A BC', News::line("A\r\nB\u{0000}C\u{0007} "));
$same('line: tabs and line ends become one space, then trimmed', 'Title with tabs', News::line("\tTitle\twith\r\ntabs \n"));
$same('text: CR LF and CR become LF', "x\ny\nz", News::text("x\r\ny\rz"));
$same('text: tabs and LF stay, other control characters go', "a\tb\nc", News::text("a\tb\nc\x0B\x0C\x7F"));
$same('text: invalid UTF-8 bytes become ?', 'a?b?', News::text("a\xFFb\xC3"));
$same('text: anything but a scalar is empty', ['', '', '12'], [News::text(null), News::text(['x']), News::text(12)]);
$messy = ['title' => "A\r\nB\u{0000}C\u{0007} & <b>\"q\"</b> 'y' ", 'excerpt' => "\xFFbad", 'description' => "d\r\ne", 'cover_alt' => "c\x01d", 'body_md' => "x\r\ny\rz"] + $P;
$clean = 'A BC & <b>"q"</b> \'y\'';
$x = News::view($messy, [], $images, [], 'bg');
$same('the view normalises every field', [$clean, '?bad', 'd e', 'cd', "x\ny\nz"], [$x['title'], $x['excerpt'], $x['description'], $x['coverAlt'], $x['body']]);
$data = Render::postData($x);
$same('the page data carries the normalised title', $clean, $data['title']);
$check(json_encode($data, JSON_THROW_ON_ERROR) !== '', 'the page data is valid UTF-8');
// The page's h1, once the HTML parser has decoded it, is the page data's title byte for byte: hydration sees no change.
$page = Publisher::postPage((string) file_get_contents(ERG_PRIVATE . '/templates/post.bg.html'), $x);
$h1 = preg_match('#<h1 id="post-title"[^>]*>(.*?)</h1>#s', $page, $m) === 1 ? html_entity_decode($m[1], ENT_QUOTES | ENT_HTML5, 'UTF-8') : null;
$same('the h1 text, decoded, is the page data\'s title', $data['title'], $h1);
// Fingerprints are taken of the fields as stored, never of the normalised text.
$same('a translation of the stored title is current', ['en', 'bg'], News::langs($messy, ['en' => $tr($messy, 'en', ['title' => 'T', 'body_md' => 'B'])]));
$same('a translation hashed from the normalised title is not', ['bg'],
    News::langs($messy, ['en' => $tr($messy, 'en', ['title' => 'T', 'body_md' => 'B'], ['title' => $fp('title', $clean)])]));
$x = News::view(['title' => '  ', 'excerpt' => '', 'description' => null] + $P, [], $images, [], 'bg');
$same('an empty title shows the slug; an empty excerpt is derived from the body; the description falls back to it',
    [$slug, News::line(Markdown::newsExcerpt($P['body_md']))], [$x['title'], $x['excerpt']]);
$same('…and the description is that excerpt', $x['excerpt'], $x['description']);

// ---------- 4. Dates and file sizes, as Intl wrote them ----------

$same('news-format.json has every language, in site order', [ERG_LANGS, ERG_LANGS, ERG_LANGS], [array_keys($F['format']), array_keys($F['dates']), array_keys($F['sizes'])]);
$dates = 0;
$sizes = 0;
foreach (ERG_LANGS as $l) {
    $same("$l: the pinned block has its keys in order", ['date', 'months', 'decimal', 'group', 'groupMin', 'kb', 'mb'], array_keys($F['format'][$l]));
    $same("$l: Render::format is the build's block, which is the pinned one", $F['format'][$l], Render::format($l));
    foreach ($F['dates'][$l] as $iso => $text) {
        $dates++;
        $same("$l: Render::date('$iso')", $text, Render::date((string) $iso, $l));
    }
    foreach ($F['sizes'][$l] as $bytes => $text) {
        $sizes++;
        $check(is_int($bytes), "$l: the size key $bytes decodes as an int");
        $same("$l: Render::bytes($bytes)", $text, Render::bytes((int) $bytes, $l));
    }
}
// The texts php-public's spec pins are in the fixture, and Render gives them.
$pinned = [
    'date' => [
        '2020-08-11' => ['en' => 'August 11, 2020', 'fr' => '11 août 2020', 'de' => '11. August 2020', 'uk' => '11 серпня 2020 р.', 'it' => '11 agosto 2020',
            'es' => '11 de agosto de 2020', 'bg' => '11 август 2020 г.'],
        '2025-09-01' => ['en' => 'September 1, 2025', 'de' => '1. September 2025'],
    ],
    'bytes' => [
        1 => array_fill_keys(ERG_LANGS, '1 KB'),
        596776 => array_fill_keys(ERG_LANGS, '583 KB'),
        1048575 => ['en' => '1,024 KB', 'fr' => "1\u{202F}024 KB", 'de' => '1.024 KB', 'uk' => "1\u{00A0}024 KB", 'it' => '1024 KB', 'es' => '1024 KB', 'bg' => '1024 KB'],
        1048576 => array_fill_keys(ERG_LANGS, '1 MB'),
        2359296 => ['en' => '2.3 MB', 'de' => '2,3 MB'],
        10485759 => array_fill_keys(ERG_LANGS, '10 MB'),
        26214400 => array_fill_keys(ERG_LANGS, '25 MB'),
    ],
];
foreach ($pinned['date'] as $iso => $texts) {
    foreach (ERG_LANGS as $l) {
        $check(isset($F['dates'][$l][$iso]), "the fixture pins $iso in $l");
    }
    foreach ($texts as $l => $text) {
        $same("$l: $iso is written as the spec pins it", [$text, $text], [$F['dates'][$l][$iso] ?? null, Render::date($iso, $l)]);
    }
}
foreach ($pinned['bytes'] as $bytes => $texts) {
    foreach (ERG_LANGS as $l) {
        $check(isset($F['sizes'][$l][$bytes]), "the fixture pins $bytes bytes in $l");
    }
    foreach ($texts as $l => $text) {
        $same("$l: $bytes bytes are written as the spec pins them", [$text, $text], [$F['sizes'][$l][$bytes] ?? null, Render::bytes($bytes, $l)]);
    }
}
foreach (ERG_LANGS as $l) {
    foreach (['2025-02-30', '', '2023-02-29', '2020-8-11', '0000-01-01', '2020-08-11 10:00:00', "2020-08-11\n", '11.08.2020'] as $odd) {
        $same("$l: Render::date leaves " . $show($odd) . ' as it is', $odd, Render::date($odd, $l));
    }
    $same("$l: 0 and negative sizes are written as nothing", ['', ''], [Render::bytes(0, $l), Render::bytes(-1, $l)]);
}
$same('a leap day', 'February 29, 2024', Render::date('2024-02-29', 'en'));
$same('half a KB rounds up, as Math.round did', ['1 KB', '2 KB'], [Render::bytes(512, 'en'), Render::bytes(1536, 'en')]);
$same('the largest size does not overflow', '8,796,093,022,208 MB', Render::bytes(PHP_INT_MAX, 'en'));

// ---------- 5. The blocks a post page carries ----------

// Cover: a seed picture (one file), an upload (several widths), or the date plate.
$cover = static fn (string $attrs): string => '<img ' . $attrs . ' decoding="async" fetchpriority="high">';
$same('cover, bg: the seed picture', $cover('src="/files/news/' . $slug . '/cover.webp" alt="Сензорът на масата" width="1200" height="630"'), Render::postCover($v['bg']));
$same('cover, en: the original\'s alt text, marked as Bulgarian', $cover('src="/files/news/' . $slug . '/cover.webp" alt="Сензорът на масата" lang="bg" width="1200" height="630"'),
    Render::postCover($v['en']));
$same('cover, de: the translated alt text', $cover('src="/files/news/' . $slug . '/cover.webp" alt="Der Sensor auf dem Tisch" width="1200" height="630"'), Render::postCover($v['de']));
$same('cover, fr (the original shown): the original\'s alt text, no lang of its own', $cover('src="/files/news/' . $slug . '/cover.webp" alt="Сензорът на масата" width="1200" height="630"'),
    Render::postCover($v['fr']));
$up = '/uploads/news/7/0123456789abcdef';
$srcset = "$up.480.webp 480w, $up.960.webp 960w, $up.1600.webp 1600w";
$vUp = News::view(['cover_image_id' => 12] + $P, $trs, $images, [], 'bg');
$same('cover: an upload has its widths and the post sizes', $cover('src="' . $up . '.960.webp" srcset="' . $srcset . '" sizes="(min-width: 960px) 880px, 92vw" alt="Сензорът на масата" width="1600" height="900"'),
    Render::postCover($vUp));
$same('the sizes of a post picture', '(min-width: 960px) 880px, 92vw', Render::POST_IMG_SIZES);
$vNone = News::view(['cover_image_id' => null, 'post_date' => '2025-09-01'] + $P, $trs, $images, [], 'fr');
$plate = '<div class="date-plate grid-bg" aria-hidden="true"><span class="date-plate__day">01</span><span class="date-plate__ym mono">09 / 2025</span></div>';
$same('cover: without a picture, the date plate', [$plate, $plate, null], [Render::postCover($vNone), Render::datePlate('2025-09-01'), $vNone['image']]);
$same('a cover id naming another post\'s picture gives no picture', null, News::view(['cover_image_id' => 13] + $P, $trs, $images, [], 'bg')['image']);
$same('preload: a seed cover by its address', '<link rel="preload" as="image" href="/files/news/' . $slug . '/cover.webp" fetchpriority="high">', Render::coverPreload($v['bg']['image']));
$same('preload: an upload by its widths', '<link rel="preload" as="image" imagesrcset="' . $srcset . '" imagesizes="(min-width: 960px) 880px, 92vw" fetchpriority="high">',
    Render::coverPreload($vUp['image']));
$same('preload: nothing for the date plate', '', Render::coverPreload(null));

// Body: this post's pictures only, and site links in the page language.
$body = Render::postBody($v['fr']);
$same('body: Markdown::news with the post\'s pictures and the page language', Markdown::news($P['body_md'], $v['fr']['bodyImages'], 'fr'), $body);
$check(str_contains($body, 'href="/fr/products/"') && str_contains(Render::postBody($v['bg']), 'href="/bg/products/"') && str_contains(Render::postBody($v['en']), 'href="/products/"'),
    'body: site links go to the page language');
$same('body: one picture, the post\'s own', 1, substr_count($body, '<figure>'));
$check(str_contains($body, '<img src="' . $up . '.960.webp" srcset="' . $srcset . '" sizes="(min-width: 960px) 880px, 92vw" alt="Схема" width="1600" height="900" loading="lazy" decoding="async">'),
    'body: the upload renders with its widths');
$check(!str_contains($body, 'other-post'), 'body: another post\'s picture renders nothing');
$same('the post\'s pictures for Markdown::news', [11, 12], array_keys($v['fr']['bodyImages']));

// Files: on the source page the documents the body links are not listed again; elsewhere every one is, translated
// labels with the original beside them, under a heading that says the documents are in Bulgarian.
$Pf = ['body_md' => $P['body_md'] . "\n\nПоканата: [изтеглете](/files/news/$slug/pokana.pdf)."] + $P;
$atts = [
    ['id' => 1, 'post_id' => 7, 'label' => 'Покана', 'label_i18n' => json_store(['en' => 'Invitation', 'fr' => 'Invitation', 'de' => 'Покана']),
        'file_path' => "/files/news/$slug/pokana.pdf", 'ext' => 'pdf', 'file_bytes' => 596776, 'sort_order' => 0, 'origin' => 'seed'],
    ['id' => 2, 'post_id' => 7, 'label' => 'Образец', 'label_i18n' => null,
        'file_path' => "/files/news/$slug/obrazec.doc", 'ext' => 'doc', 'file_bytes' => 0, 'sort_order' => 1, 'origin' => 'seed'],
    // Its size reads differently in each language.
    ['id' => 3, 'post_id' => 7, 'label' => 'Декларация', 'label_i18n' => null,
        'file_path' => "/files/news/$slug/deklaracia.docx", 'ext' => 'docx', 'file_bytes' => 1048575, 'sort_order' => 2, 'origin' => 'seed'],
];
$item = static fn (string $page, string $file, string $labelLang, string $label, ?string $orig, string $meta): string => '<li><a href="/files/news/' . $slug . '/' . $file
    . '" download="" hreflang="bg" lang="' . $labelLang . '">' . Render::iconDownload(18) . '<span class="downloads__title">' . e($label)
    . ($orig !== null ? '<span class="downloads__orig" lang="bg">' . e($orig) . '</span>' : '') . '</span><span class="downloads__meta mono" lang="' . $page . '">'
    . e($meta) . '</span></a></li>';
$files = static fn (string $page, string $heading, string $items): string => '<section class="post__files" aria-labelledby="post-files" lang="' . $page
    . '"><h2 id="post-files" class="h4">' . e($heading) . '</h2><ul class="downloads">' . $items . '</ul></section>';
$docx = static fn (string $page): string => $item($page, 'deklaracia.docx', 'bg', 'Декларация', null, 'DOCX · ' . $F['sizes'][$page][1048575]);
$vf = [];
foreach (['bg', 'fr', 'en', 'de'] as $l) {
    $vf[$l] = News::view($Pf, [], $images, $atts, $l);
}
$same('files, bg: the linked PDF is left out; the DOC without a size shows its type alone',
    $files('bg', $t('bg', 'news.attachments'), $item('bg', 'obrazec.doc', 'bg', 'Образец', null, 'DOC') . $docx('bg')), Render::postBlocks($vf['bg'])['filesHtml']);
$same('files, fr: every document, the translated label with the original beside it',
    $files('fr', $t('fr', 'news.attachmentsIn.bg'), $item('fr', 'pokana.pdf', 'fr', 'Invitation', 'Покана', 'PDF · ' . $F['sizes']['fr'][596776])
        . $item('fr', 'obrazec.doc', 'bg', 'Образец', null, 'DOC') . $docx('fr')), Render::postBlocks($vf['fr'])['filesHtml']);
$same('files, en: PDF · 583 KB for 596,776 bytes', $files('en', $t('en', 'news.attachmentsIn.bg'), $item('en', 'pokana.pdf', 'en', 'Invitation', 'Покана', 'PDF · 583 KB')
    . $item('en', 'obrazec.doc', 'bg', 'Образец', null, 'DOC') . $docx('en')), Render::postBlocks($vf['en'])['filesHtml']);
$check(str_contains(Render::postBlocks($vf['de'])['filesHtml'], 'DOCX · 1.024 KB') && str_contains(Render::postBlocks($vf['fr'])['filesHtml'], "DOCX · 1\u{202F}024 KB"),
    'files: sizes are written in the page language');
$check(str_contains(Render::postBlocks($vf['de'])['filesHtml'], '<span class="downloads__title">Покана</span>'), 'files, de: a label "translated" to the original shows no original beside it');
$allLinked = ['body_md' => $Pf['body_md'] . "\n\n[Образец](/files/news/$slug/obrazec.doc), [декларация](/files/news/$slug/deklaracia.docx)"] + $P;
$same('files, bg: nothing left when the body links every document', '', Render::postBlocks(News::view($allLinked, [], $images, $atts, 'bg'))['filesHtml']);
$same('files: nothing without documents', '', Render::postBlocks($v['bg'])['filesHtml']);
$same('the four blocks, in order', ['noteHtml', 'coverHtml', 'bodyHtml', 'filesHtml'], array_keys(Render::postBlocks($v['fr'])));

// ---------- 6. The page data ----------

$keys = ['kind', 'slug', 'lang', 'textLang', 'sourceLang', 'langs', 'translated', 'machine', 'official', 'title', 'description', 'date', 'dateText', 'image', 'revision'];
$blockKeys = ['noteHtml', 'coverHtml', 'bodyHtml', 'filesHtml'];
$same('PostData, fr', [
    'kind' => 'post', 'slug' => $slug, 'lang' => 'fr', 'textLang' => 'bg', 'sourceLang' => 'bg', 'langs' => ['en', 'de', 'uk', 'es', 'bg'],
    'translated' => false, 'machine' => false, 'official' => false, 'title' => $P['title'], 'description' => $P['description'],
    'date' => '2020-08-11', 'dateText' => $F['dates']['fr']['2020-08-11'],
    'image' => ['src' => "/files/news/$slug/cover.webp", 'og' => "/files/news/$slug/cover.webp", 'w' => 1200, 'h' => 630, 'alt' => 'Сензорът на масата'],
    'revision' => 4,
], Render::postData($v['fr']));
foreach (ERG_LANGS as $l) {
    $same("$l: PostData has exactly its keys, in order", $keys, array_keys(Render::postData($v[$l])));
    $blocks = Render::postBlocks($v[$l]);
    $same("$l: with the blocks (the API, the admin preview), the four follow", Render::postData($v[$l]) + $blocks, Render::postData($v[$l], $blocks));
    $same("$l: the blocks' keys follow in order", array_merge($keys, $blockKeys), array_keys(Render::postData($v[$l], ['filesHtml' => 'f'] + $blocks + ['template' => true])));
}
$same('PostData without a cover', null, Render::postData($vNone)['image']);
$same('NewsData', ['kind' => 'news', 'lang' => 'fr', 'revision' => 9, 'count' => 2], Render::newsData('fr', 9, 2));
$same('NewsData with the list (the API)', ['kind' => 'news', 'lang' => 'fr', 'revision' => 9, 'count' => 0, 'html' => '<p>x</p>'], Render::newsData('fr', 9, 0, '<p>x</p>'));

// ---------- 7. The news list ----------

$cardFr = Render::newsCard(News::card($P, null, $images, 'fr'));
$check(str_starts_with($cardFr, '<li class="card news-card lock" data-reveal="" lang="bg"><div class="news-card__media"><img src="/files/news/' . $slug
    . '/cover.webp" alt="Сензорът на масата" width="1200" height="630" loading="lazy" decoding="async"></div>'), 'card, fr: an untranslated post is in Bulgarian, its picture lazy');
$check(str_contains($cardFr, '<span class="news-card__lang">' . e($t('fr', 'news.inLanguage.bg')) . '</span>'), 'card, fr: tagged as being in Bulgarian');
$check(str_contains($cardFr, '<a class="card__stretch" href="/fr/' . $slug . '/">' . e($P['title']) . '</a>'), 'card, fr: links to the French page');
$check(str_contains($cardFr, '<time datetime="2020-08-11">' . e($F['dates']['fr']['2020-08-11']) . '</time>'), 'card, fr: the date in French');
$check(str_contains($cardFr, '<p class="news-card__excerpt">' . e($P['excerpt']) . '</p>'), 'card, fr: the original\'s excerpt');
$check(str_ends_with($cardFr, Render::brackets() . '</li>'), 'card: the corner brackets close it');
$cardEn = Render::newsCard(News::card($P, $trs['en'], $images, 'en'));
$check(str_starts_with($cardEn, '<li class="card news-card lock" data-reveal="" lang="en">') && !str_contains($cardEn, 'news-card__lang')
    && str_contains($cardEn, '<a class="card__stretch" href="/' . $slug . '/">Delivery of sensors</a>'), 'card, en: the translation, untagged, linking to the English page');
$check(str_contains($cardEn, 'alt="Сензорът на масата" lang="bg"'), 'card, en: the original\'s alt text, marked as Bulgarian');
$cardUp = Render::newsCard(News::card(['cover_image_id' => 12] + $P, null, $images, 'bg'));
$check(str_contains($cardUp, '<img src="' . $up . '.960.webp" srcset="' . $srcset . '" sizes="' . Render::NEWS_CARD_SIZES . '" alt="Сензорът на масата" width="1600" height="900" loading="lazy" decoding="async">'),
    'card: an upload has its widths and the card sizes');
$check(str_contains(Render::newsCard(News::card(['cover_image_id' => null, 'post_date' => '2025-09-01'] + $P, null, [], 'bg')), '<div class="news-card__media">' . $plate . '</div>'),
    'card: without a picture, the date plate');
$c1 = News::card($P, $trs['de'], $images, 'de');
$c2 = News::card(['id' => 8, 'slug' => 'second-post'] + $P, null, [], 'de');
$same('the list: the cards in the given order', '<ul class="news-grid">' . Render::newsCard($c1) . Render::newsCard($c2) . '</ul>', Render::newsList('de', [$c1, $c2]));
foreach (ERG_LANGS as $l) {
    $same("$l: an empty list says there is no news", '<p class="muted">' . e($t($l, 'news.empty')) . '</p>', Render::newsList($l, []));
}

// ---------- 8. Heads ----------

$canonicals = static fn (string $head): array => preg_match_all('#<link rel="canonical" href="([^"]*)">#', $head, $m) ? $m[1] : [];
// Only these: the note and the downloads carry hreflang too.
$alternates = static function (string $head): array {
    preg_match_all('#<link rel="alternate" hreflang="([^"]*)" href="([^"]*)">#', $head, $m, PREG_SET_ORDER);
    return array_map(static fn (array $a): string => "$a[1] $a[2]", $m);
};
$lds = static function (string $head) use ($check): array {
    preg_match_all('#<script type="application/ld\+json">(.*?)</script>#s', $head, $m);
    $out = [];
    foreach ($m[1] as $json) {
        $o = json_decode($json, true);
        $check(is_array($o) && !str_contains($json, '<'), 'a JSON-LD block parses and holds no <');
        if (is_array($o)) {
            $out[(string) ($o['@type'] ?? '')] = $o;
        }
    }
    return $out;
};
$site = site_url();
$heads = [];
foreach (ERG_LANGS as $l) {
    $heads[$l] = Render::postHead($v[$l]);
    $ld = $lds($heads[$l]);
    $same("$l: Organization, BreadcrumbList and NewsArticle", ['Organization', 'BreadcrumbList', 'NewsArticle'], array_keys($ld));
    $same("$l: the NewsArticle names the language of the text shown", $v[$l]['textLang'], $ld['NewsArticle']['inLanguage'] ?? null);
    $same("$l: the title", 1, substr_count($heads[$l], '<title>' . e($t($l, 'seo.post.title', ['title' => $v[$l]['title']])) . '</title>'));
    $same("$l: the breadcrumbs: home, news, the post", [[$t($l, 'nav.home'), $site . Render::url($l, '/')], [$t($l, 'nav.news'), $site . Render::url($l, '/news/')],
        [$v[$l]['title'], $site . Render::postUrl($l, $slug)]], array_map(static fn (array $i): array => [$i['name'], $i['item']], $ld['BreadcrumbList']['itemListElement'] ?? []));
    $check(str_ends_with($heads[$l], "\n" . Render::coverPreload($v[$l]['image'])), "$l: the cover's preload comes last");
}
$own = array_map(static fn (string $l): string => "$l $site" . Render::postUrl($l, $slug), ['en', 'de', 'uk', 'es', 'bg']);
$same('en (own version): its own canonical', ["$site/$slug/"], $canonicals($heads['en']));
$same('en: alternates for the languages with their own version, then x-default to English', array_merge($own, ["x-default $site/$slug/"]), $alternates($heads['en']));
$same('bg (the source): its own canonical, the same alternates', [["$site/bg/$slug/"], array_merge($own, ["x-default $site/$slug/"])], [$canonicals($heads['bg']), $alternates($heads['bg'])]);
$same('fr (no own version): the canonical is the original, and no alternates', [["$site/bg/$slug/"], []], [$canonicals($heads['fr']), $alternates($heads['fr'])]);
$same('it (no own version): the same', [["$site/bg/$slug/"], []], [$canonicals($heads['it']), $alternates($heads['it'])]);
$article = $lds($heads['en'])['NewsArticle'];
$same('en: the NewsArticle, a translation of the Bulgarian original', [
    '@context' => 'https://schema.org', '@type' => 'NewsArticle', 'headline' => 'Delivery of sensors', 'datePublished' => '2020-08-11', 'inLanguage' => 'en',
    'image' => ["$site/files/news/$slug/cover.webp"], 'mainEntityOfPage' => "$site/$slug/", 'publisher' => ['@id' => 'https://erglon.com/#organization'],
    'translationOfWork' => ['@type' => 'NewsArticle', '@id' => "$site/bg/$slug/", 'url' => "$site/bg/$slug/", 'inLanguage' => 'bg'],
], $article);
$same('bg and fr: no translationOfWork', [false, false], [isset($lds($heads['bg'])['NewsArticle']['translationOfWork']), isset($lds($heads['fr'])['NewsArticle']['translationOfWork'])]);
$same('fr: the NewsArticle is the original\'s page', "$site/bg/$slug/", $lds($heads['fr'])['NewsArticle']['mainEntityOfPage'] ?? null);
$check(str_contains($heads['en'], '<meta property="og:type" content="article">') && str_contains($heads['en'], '<meta property="og:url" content="' . $site . '/' . $slug . '/">')
    && str_contains($heads['en'], '<meta property="og:image" content="' . $site . '/files/news/' . $slug . '/cover.webp">')
    && str_contains($heads['en'], '<meta name="description" content="' . e($v['en']['description']) . '">'), 'en: og type, url and image, and the description');
$source = News::view($P, [], $images, [], 'bg');
$same('a post in its original only: no alternates on its page', [["$site/bg/$slug/"], []], [$canonicals(Render::postHead($source)), $alternates(Render::postHead($source))]);
$headNone = Render::postHead($vNone);
$check(!str_contains($headNone, 'rel="preload"') && str_contains($headNone, '<meta property="og:image" content="' . $site . '/og/default-fr.jpg">')
    && str_contains($headNone, '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">'), 'no cover: no preload, the default og image');
$same('no cover: the NewsArticle has no image', false, isset($lds($headNone)['NewsArticle']['image']));
$long = str_repeat('Дълго заглавие ', 9);
$same('the headline is the title\'s first 110 code points', mb_substr(trim($long), 0, 110), $lds(Render::postHead(News::view(['title' => $long] + $P, [], $images, [], 'bg')))['NewsArticle']['headline'] ?? null);
foreach (ERG_LANGS as $l) {
    $head = Render::newsHead($l);
    $same("$l: the news page is its own canonical", [$site . Render::url($l, '/news/')], $canonicals($head));
    $same("$l: the news page lists every language and x-default", array_merge(array_map(static fn (string $x): string => "$x $site" . Render::url($x, '/news/'), ERG_LANGS),
        ["x-default $site/news/"]), $alternates($head));
    $check(str_contains($head, '<title>' . e($t($l, 'seo.news.title')) . '</title>') && str_contains($head, '<meta name="description" content="' . e($t($l, 'seo.news.description')) . '">'),
        "$l: the news page's title and description");
    $same("$l: the news page's breadcrumbs", 2, count($lds($head)['BreadcrumbList']['itemListElement'] ?? []));
}

// ---------- 9. The strings PHP reads are in every language of the build ----------

$keysRead = ['news.readMore', 'news.attachments', 'news.empty', 'news.machine', 'news.readOriginal', 'seo.post.title', 'seo.news.title', 'seo.news.description', 'nav.home', 'nav.news'];
foreach (['inLanguage', 'translatedFrom', 'officialFrom', 'originalOnly', 'attachmentsIn'] as $block) {
    foreach (ERG_LANGS as $src) {
        $keysRead[] = "news.$block.$src";
    }
}
foreach (ERG_LANGS as $l) {
    $absent = [];
    foreach ($keysRead as $key) {
        $value = I18n::strings($l);
        foreach (explode('.', $key) as $part) {
            $value = is_array($value) ? ($value[$part] ?? null) : null;
        }
        if (!is_string($value) || trim($value) === '') {
            $absent[] = $key;
        }
    }
    $same("$l: dist/private/i18n/$l.json has every news string PHP reads", [], $absent);
    $check(!preg_match('~\{[a-z]+\}~', implode("\n", array_map(static fn (string $k): string => $k === 'seo.post.title' ? '' : $t($l, $k), $keysRead))),
        "$l: no news string has a placeholder (one string per source language)");
}

// ---------- 10. Reserved names: core.php's fallback list is reserved.json's ----------

$reserved = json_decode((string) file_get_contents($root . '/src/content/reserved.json'), true, 512, JSON_THROW_ON_ERROR);
$top = is_array($reserved['top'] ?? null) ? $reserved['top'] : [];
$slugShaped = array_values(array_filter($top, static fn (mixed $n): bool => is_string($n) && post_slug_ok($n)));
$check(count($slugShaped) > 40 && in_array('x-template', $slugShaped, true), 'reserved.json top has its slug-shaped names (' . count($slugShaped) . ')');
$same('ERG_RESERVED_TOP holds every slug-shaped name of reserved.json top (add the missing ones to core.php)', [], array_values(array_diff($slugShaped, ERG_RESERVED_TOP)));
$same('ERG_RESERVED_TOP holds nothing reserved.json top lacks (add it there too, or remove it)', [], array_values(array_diff(ERG_RESERVED_TOP, $slugShaped)));
$same('ERG_RESERVED_TOP names each once', count(ERG_RESERVED_TOP), count(array_unique(ERG_RESERVED_TOP)));
$check(!array_diff(ERG_RESERVED_TOP, reserved_top()), 'reserved_top() holds the fallback list');
$same('post_slug_reserved refuses every one of them', [], array_values(array_filter($slugShaped, static fn (string $n): bool => !post_slug_reserved($n))));
$check(post_slug_reserved('x-template') && post_slug_reserved('news') && post_slug_reserved('fr') && post_slug_reserved('wp-json'), 'x-template, news, fr and wp-json are reserved');
$check(!post_slug_reserved('covid-19') && !post_slug_reserved($slug), 'post slugs are not reserved');

// ---------- the log ----------

$logged = (string) file_get_contents($log);
@unlink($log);
$check(!str_contains($logged, 'format block missing or malformed'), 'no format block fell back to English: ' . trim($logged));
$check(!str_contains($logged, 'deprecated:'), 'nothing deprecated was used: ' . trim($logged));

$n = count(ERG_LANGS);
echo $fail ? "news: $fail of $count checks failed\n"
    : "news: $count checks pass ($n languages; own versions and fallbacks; $dates dates and $sizes sizes as Intl wrote them; blocks, page data, list and heads; reserved names)\n";
exit($fail ? 1 : 0);
