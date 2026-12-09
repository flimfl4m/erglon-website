<?php
// HTML that PHP writes: product cards, the catalogue, a product's details, the four blocks of a news post (note,
// cover, body, files), the news list, and the <head> of published pages. Products use only the classes in
// src/styles/published.css (.pub-*) plus shared ones (.container, .card, .plate, .brk, .downloads, .text-link,
// .sr-only); news uses the post and news classes of src/styles/pages.css (.post__*, .news-*, .date-plate,
// .downloads). Every piece of text goes through e(); every URL is built here, from validated parts. Headings:
// catalogue and related sections are h2, cards are h3; news cards and a post's documents are h2.
// Dates and file sizes are written with the build's format block (I18n 'format'), as Intl wrote them in the browser:
// this host has no intl.
declare(strict_types=1);

final class Render
{
    public const ORG = [
        '@type' => 'Organization',
        '@id' => 'https://erglon.com/#organization',
        'name' => 'Erglon Group LTD',
        'alternateName' => 'ERGLON',
        'url' => 'https://erglon.com/',
        'logo' => 'https://erglon.com/icons/erglon-logo-512.png',
        'email' => 'info@erglon.com',
        'telephone' => '+359898612354',
        'address' => [
            '@type' => 'PostalAddress',
            'streetAddress' => '7 Rozova Dolina Blvd',
            'addressLocality' => 'Kazanlak',
            'postalCode' => '6100',
            'addressCountry' => 'BG',
        ],
        'sameAs' => [
            'https://www.facebook.com/ErglonGroupLTD',
            'https://www.linkedin.com/company/erglon-ltd/',
            'https://www.instagram.com/erglon_group/',
            'https://x.com/Erglon_LTD',
        ],
    ];

    public const OG_LOCALE = ['en' => 'en_US', 'fr' => 'fr_FR', 'de' => 'de_DE', 'uk' => 'uk_UA', 'it' => 'it_IT', 'es' => 'es_ES', 'bg' => 'bg_BG'];
    public const PLACEHOLDER = '/icons/product-placeholder.svg';

    /** A post's cover and in-text pictures: .container--narrow is 880px wide from 961px, about 92vw below. */
    public const POST_IMG_SIZES = '(min-width: 960px) 880px, 92vw';
    /** A news card's picture: .news-grid columns are at least 320px wide. */
    public const NEWS_CARD_SIZES = '(min-width: 1100px) 340px, (min-width: 743px) 46vw, 92vw';

    /**
     * Only when the build's format block is missing or malformed (a development server without a build): English, as
     * Intl writes it. The block itself comes from the build (dist/private/i18n/<lang>.json), never from here.
     */
    private const FORMAT_EN = [
        'date' => '{month} {d}, {y}',
        'months' => ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
        'decimal' => '.',
        'group' => ',',
        'groupMin' => 1000,
        'kb' => '{n} KB',
        'mb' => '{n} MB',
    ];

    /** @var array<string,array> format() per language */
    private static array $formats = [];

    private static function t(string $lang, string $key, array $vars = []): string
    {
        return I18n::t($lang, $key, $vars);
    }

    /** '/products/' in a language: '/fr/products/' */
    public static function url(string $lang, string $rest): string
    {
        return lang_prefix($lang) . $rest;
    }

    public static function productPath(string $lang, string $slug): string
    {
        return self::url($lang, '/product/' . $slug . '/');
    }

    /** A news post in a language: '/covid-19/', '/fr/covid-19/' (the same slug in every language). */
    public static function postUrl(string $lang, string $slug): string
    {
        return self::url($lang, '/' . $slug . '/');
    }

    public static function brackets(string $variant = ''): string
    {
        $cls = 'brk' . ($variant !== '' ? ' brk--' . $variant : '');
        return '<span class="' . $cls . '" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
    }

    private static function icon(string $paths, int $size = 20): string
    {
        return '<svg viewBox="0 0 24 24" width="' . $size . '" height="' . $size . '" fill="none" stroke="currentColor" stroke-width="1.6"'
            . ' stroke-linecap="square" aria-hidden="true" focusable="false">' . $paths . '</svg>';
    }

    public static function iconDownload(int $size = 20): string
    {
        return self::icon('<path d="M12 3v12M6 10l6 6 6-6M4 20h16"></path>', $size);
    }

    public static function iconDoc(int $size = 20): string
    {
        return self::icon('<path d="M6 2h8l5 5v15H6z"></path><path d="M14 2v5h5M9 13h7M9 17h7"></path>', $size);
    }

    public static function iconLock(int $size = 20): string
    {
        return self::icon('<rect x="5" y="10" width="14" height="10"></rect><path d="M8 10V7a4 4 0 0 1 8 0v3"></path>', $size);
    }

    public static function iconPlay(int $size = 20): string
    {
        return self::icon('<path d="M8 5l11 7-11 7z" fill="currentColor"></path>', $size);
    }

    /** IconArrow as React renders it (src/components/Icons.tsx): its attribute order, no stroke-linecap. */
    public static function iconArrow(int $size): string
    {
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true" focusable="false" width="'
            . $size . '" height="' . $size . '"><path d="M4 12h15M13 6l6 6-6 6"></path></svg>';
    }

    public static function formatBytes(?int $bytes): string
    {
        if (!$bytes || $bytes <= 0) {
            return '';
        }
        if ($bytes < 1024 * 1024) {
            return max(1, (int) round($bytes / 1024)) . ' KB';
        }
        return number_format($bytes / 1048576, 1, '.', '') . ' MB';
    }

    /** 50.00 -> '50', 37.50 -> '37.5' */
    public static function num(float $n): string
    {
        $s = number_format($n, 2, '.', '');
        return rtrim(rtrim($s, '0'), '.');
    }

    // ---------- dates and file sizes in a language ----------

    /**
     * The build's format block for a language: {date ('{d}', '{month}', '{y}'), months (12), decimal, group, groupMin,
     * kb and mb ('{n}')}. A missing or malformed block is logged once and gives English.
     */
    public static function format(string $lang): array
    {
        if (!isset(self::$formats[$lang])) {
            $f = I18n::value($lang, 'format');
            if (!self::formatOk($f)) {
                erg_log('i18n', 'format block missing or malformed for ' . $lang);
                $f = self::FORMAT_EN;
            }
            self::$formats[$lang] = $f;
        }
        return self::$formats[$lang];
    }

    private static function formatOk(mixed $f): bool
    {
        if (!is_array($f) || !is_int($f['groupMin'] ?? null) || $f['groupMin'] < 1000) {
            return false;
        }
        $need = ['date' => ['{d}', '{month}', '{y}'], 'decimal' => [], 'group' => [], 'kb' => ['{n}'], 'mb' => ['{n}']];
        foreach ($need as $key => $marks) {
            $s = $f[$key] ?? null;
            if (!is_string($s) || $s === '') {
                return false;
            }
            foreach ($marks as $mark) {
                if (!str_contains($s, $mark)) {
                    return false;
                }
            }
        }
        $months = $f['months'] ?? null;
        if (!is_array($months) || !array_is_list($months) || count($months) !== 12) {
            return false;
        }
        foreach ($months as $m) {
            if (!is_string($m) || $m === '') {
                return false;
            }
        }
        return true;
    }

    /**
     * '2020-08-11' as Intl's long date writes it: 'August 11, 2020', '11 août 2020', '11. August 2020',
     * '11 серпня 2020 р.' … Anything that is not a real date comes back as it is.
     */
    public static function date(string $iso, string $lang): string
    {
        if (preg_match('~^([0-9]{4})-([0-9]{2})-([0-9]{2})$~D', $iso, $m) !== 1 || !checkdate((int) $m[2], (int) $m[3], (int) $m[1])) {
            return $iso;
        }
        $f = self::format($lang);
        return strtr($f['date'], ['{d}' => (string) (int) $m[3], '{month}' => $f['months'][(int) $m[2] - 1], '{y}' => (string) (int) $m[1]]);
    }

    /**
     * A file size as Intl.NumberFormat(lang, {maximumFractionDigits: 1}) wrote it in the browser: '' for 0; under
     * 1 MiB whole KB, at least 1 ('583 KB', '1,024 KB', '1024 KB' in Italian); else MB with at most one decimal,
     * half up ('2.3 MB', '2,3 MB', '25 MB'). In integers, so no float rounds differently from Intl.
     */
    public static function bytes(int $bytes, string $lang): string
    {
        if ($bytes <= 0) {
            return '';
        }
        $f = self::format($lang);
        $group = static fn (int $n): string => $n < $f['groupMin'] ? (string) $n : number_format($n, 0, '.', $f['group']);
        if ($bytes < 1048576) {
            return strtr($f['kb'], ['{n}' => $group(max(1, intdiv($bytes * 2 + 1024, 2048)))]); // Math.round(bytes / 1024)
        }
        // Tenths of a MiB, half up: floor((bytes * 20 + 2^20) / 2^21), split so that bytes * 20 can't overflow.
        $tenths = 20 * intdiv($bytes, 2097152) + intdiv(20 * ($bytes % 2097152) + 1048576, 2097152);
        $n = $group(intdiv($tenths, 10)) . ($tenths % 10 !== 0 ? $f['decimal'] . ($tenths % 10) : '');
        return strtr($f['mb'], ['{n}' => $n]);
    }

    // ---------- images ----------

    public static function imgTag(?array $img, string $sizes, bool $lazy = true, string $class = ''): string
    {
        if ($img === null) {
            return '<span class="pub-noimg" aria-hidden="true">ERGLON</span>';
        }
        return '<img src="' . e($img['src']) . '" srcset="' . e($img['srcset']) . '" sizes="' . e($sizes) . '" alt="' . e($img['alt']) . '"'
            . ' width="' . (int) $img['w'] . '" height="' . (int) $img['h'] . '"'
            . ($class !== '' ? ' class="' . e($class) . '"' : '')
            . ($lazy ? ' loading="lazy" decoding="async"' : ' decoding="async"') . '>';
    }

    // ---------- cards ----------

    public static function card(array $p, string $lang): string
    {
        $href = self::productPath($lang, $p['slug']);
        $hl = '';
        foreach (array_slice($p['highlights'], 0, 3) as $h) {
            $hl .= '<li>' . e($h) . '</li>';
        }
        return '<li class="pub-card card lock">'
            . '<div class="pub-card__media plate">'
            . self::imgTag($p['image'], '(min-width: 1180px) 300px, (min-width: 640px) 45vw, 92vw')
            . '</div>'
            . '<div class="pub-card__body">'
            . '<p class="pub-card__cat">' . e($p['category']['name']) . '</p>'
            . '<h3 class="pub-card__title"><a class="card__stretch" href="' . e($href) . '">' . e($p['name']) . '</a></h3>'
            . ($p['summary'] !== '' ? '<p class="pub-card__summary">' . e($p['summary']) . '</p>' : '')
            . ($hl !== '' ? '<ul class="pub-card__hl">' . $hl . '</ul>' : '')
            . '<span class="pub-card__more" aria-hidden="true">' . e(self::t($lang, 'learnMore')) . '</span>'
            . '</div>'
            . self::brackets()
            . '</li>';
    }

    public static function cards(array $products, string $lang, string $extraClass = ''): string
    {
        $out = '';
        foreach ($products as $p) {
            $out .= self::card($p, $lang);
        }
        return '<ul class="pub-cards' . ($extraClass !== '' ? ' ' . $extraClass : '') . '">' . $out . '</ul>';
    }

    // ---------- catalogue ----------

    /**
     * The catalogue for one language.
     * @return array{html:string,categories:array,count:int}
     */
    public static function catalog(string $lang): array
    {
        $cats = Catalog::categories($lang, false);
        $byId = [];
        foreach ($cats as $c) {
            $byId[$c['id']] = $c;
        }
        $shaped = Catalog::shape(Catalog::publishedRows(), $lang, $byId);
        $perCat = [];
        foreach ($shaped as $p) {
            $perCat[$p['category']['id']][] = $p;
        }
        $visible = array_values(array_filter($cats, static fn ($c) => $c['visible'] && !empty($perCat[$c['id']])));
        $total = 0;
        foreach ($visible as $c) {
            $total += count($perCat[$c['id']]);
        }

        $chip = static function (string $href, string $filter, string $label, int $count, bool $current, string $lang): string {
            return '<li><a href="' . e($href) . '" data-filter="' . e($filter) . '"' . ($current ? ' aria-current="true"' : '') . '>'
                . e($label) . ' <span class="pub-count" aria-hidden="true">' . $count . '</span>'
                . '<span class="sr-only">, ' . e(I18n::plural($lang, 'count', $count)) . '</span></a></li>';
        };
        $chips = $chip('#catalog', 'all', self::t($lang, 'all'), $total, true, $lang);
        foreach ($visible as $c) {
            $chips .= $chip('#' . $c['slug'], $c['slug'], $c['name'], count($perCat[$c['id']]), false, $lang);
        }

        $sections = '';
        $categories = [];
        $n = count($visible);
        foreach ($visible as $i => $c) {
            $list = $perCat[$c['id']];
            $cardsHtml = self::cards($list, $lang);
            $hid = 'cat-' . $c['slug'];
            $intro = Markdown::toHtml($c['intro_md']);
            $more = Markdown::toHtml($c['more_md']);
            $note = $c['note_path'] ? self::url($lang, $c['note_path']) : null;
            $sections .= '<section class="pub-cat" id="' . e($c['slug']) . '" data-cat="' . e($c['slug']) . '" aria-labelledby="' . e($hid) . '">'
                . '<div class="container">'
                . '<div class="pub-cat__head">'
                . '<div><p class="pub-idx">' . sprintf('%02d / %02d', $i + 1, $n) . '</p>'
                . '<h2 class="pub-h" id="' . e($hid) . '">' . e($c['name']) . '</h2></div>'
                . '<div class="pub-cat__intro">'
                . ($intro !== '' ? '<div class="pub-prose">' . $intro . '</div>' : '')
                . ($more !== '' ? '<details class="pub-more"><summary>' . e(self::t($lang, 'moreAbout')) . '</summary><div class="pub-prose">' . $more . '</div></details>' : '')
                . ($note ? '<p><a class="text-link" href="' . e($note) . '">' . e(self::t($lang, 'readNote')) . '</a></p>' : '')
                . '</div></div>'
                . $cardsHtml
                . '</div></section>';
            $categories[] = ['slug' => $c['slug'], 'name' => $c['name'], 'count' => count($list), 'notePath' => $c['note_path'], 'cardsHtml' => $cardsHtml];
        }

        $html = '<div class="pub-catalog" id="catalog">'
            . '<nav class="pub-chips" aria-label="' . e(self::t($lang, 'categoriesLabel')) . '"><div class="container"><ul>' . $chips . '</ul></div></nav>'
            . $sections
            . '</div>';
        return ['html' => $html, 'categories' => $categories, 'count' => $total];
    }

    // ---------- product details ----------

    /** YouTube or Vimeo URL -> privacy-friendly embed address, or null. */
    public static function videoEmbed(?string $url): ?array
    {
        if ($url === null || $url === '') {
            return null;
        }
        if (preg_match('~^https://(?:www\.|m\.)?(?:youtube\.com/(?:watch\?(?:[^#]*&)?v=|embed/|shorts/|live/)|youtu\.be/)([A-Za-z0-9_-]{6,20})~', $url, $m) === 1) {
            return ['src' => 'https://www.youtube-nocookie.com/embed/' . $m[1] . '?rel=0', 'host' => 'youtube-nocookie.com'];
        }
        if (preg_match('~^https://(?:www\.|player\.)?vimeo\.com/(?:video/)?([0-9]{5,12})~', $url, $m) === 1) {
            return ['src' => 'https://player.vimeo.com/video/' . $m[1] . '?dnt=1', 'host' => 'player.vimeo.com'];
        }
        return null;
    }

    private static function sectionOpen(string $id, string $class, string $title, string $extraHead = ''): string
    {
        return '<section class="pub-section ' . $class . '" id="' . e($id) . '" aria-labelledby="' . e($id) . '-title"><div class="container">'
            . '<div class="pub-section__head"><h2 class="pub-h" id="' . e($id) . '-title">' . e($title) . '</h2>' . $extraHead . '</div>';
    }

    private static function fovFigure(array $fov, string $lang): string
    {
        $h = (float) $fov['h'];
        $v = (float) $fov['v'];
        $half = deg2rad(max(2.0, min(170.0, $h)) / 2);
        $ox = 60;
        $oy = 120;
        $len = 300;
        $dy = min(104.0, tan($half) * $len);
        $fx = $ox + $len;
        $r = 70;
        $ax = $ox + $r * cos($half);
        $ay = $r * sin($half);
        $f = static fn (float $x): string => rtrim(rtrim(number_format($x, 1, '.', ''), '0'), '.');
        $svg = '<svg viewBox="0 0 400 240" aria-hidden="true" focusable="false">'
            . '<path d="M' . $ox . ' ' . $oy . 'L' . $fx . ' ' . $f($oy - $dy) . 'L' . $fx . ' ' . $f($oy + $dy) . 'Z" fill="rgba(70,127,247,0.12)"></path>'
            . '<path data-draw="" d="M' . $ox . ' ' . $oy . 'L' . $fx . ' ' . $f($oy - $dy) . '" stroke="#467ff7" stroke-width="1.5" fill="none"></path>'
            . '<path data-draw="" d="M' . $ox . ' ' . $oy . 'L' . $fx . ' ' . $f($oy + $dy) . '" stroke="#467ff7" stroke-width="1.5" fill="none"></path>'
            . '<path data-draw="" d="M' . $f($ax) . ' ' . $f($oy - $ay) . 'A' . $r . ' ' . $r . ' 0 0 1 ' . $f($ax) . ' ' . $f($oy + $ay) . '" stroke="#ec8b34" stroke-width="1.5" fill="none"></path>'
            . '<path d="M' . $fx . ' ' . $f($oy - $dy) . 'V' . $f($oy + $dy) . '" stroke="rgba(242,246,250,0.35)" stroke-dasharray="3 5" fill="none"></path>'
            . '<rect x="' . ($ox - 26) . '" y="' . ($oy - 14) . '" width="28" height="28" fill="#0b1220" stroke="#c3cad3" stroke-width="1.5"></rect>'
            . '<circle cx="' . ($ox + 2) . '" cy="' . $oy . '" r="5" fill="#ec8b34"></circle>'
            . '</svg>';
        $val = static function (float $deg): string {
            $s = self::num($deg) . '°';
            return '<span data-count="' . e(self::num($deg)) . '" aria-hidden="true">' . e($s) . '</span><span class="sr-only">' . e($s) . '</span>';
        };
        return '<figure class="pub-fov__fig" data-fov="">' . $svg
            . '<dl class="pub-fov__vals">'
            . '<div><dt>' . e(self::t($lang, 'fovH')) . '</dt><dd>' . $val($h) . '</dd></div>'
            . '<div><dt>' . e(self::t($lang, 'fovV')) . '</dt><dd>' . $val($v) . '</dd></div>'
            . '</dl>'
            . '<figcaption class="pub-fov__cap">' . e(self::t($lang, 'fovCaption', ['h' => self::num($h) . '°', 'v' => self::num($v) . '°'])) . '</figcaption>'
            . '</figure>';
    }

    /**
     * Everything below the hero.
     * @param array $p shaped product (Catalog::shape)
     * @param array $docs product_documents rows
     * @param array $related shaped products
     */
    public static function details(array $p, array $docs, array $related, string $lang): string
    {
        $out = '';
        if ($p['description_md'] !== null && trim((string) $p['description_md']) !== '') {
            $out .= self::sectionOpen('overview', 'pub-overview', self::t($lang, 'overview'))
                . '<div class="pub-prose">' . Markdown::toHtml((string) $p['description_md']) . '</div></div></section>';
        }

        if (count($p['images']) > 1) {
            $items = '';
            foreach ($p['images'] as $i => $img) {
                $alt = $img['alt'] !== '' ? $img['alt'] : self::t($lang, 'imageOf', ['name' => $p['name'], 'n' => $i + 1]);
                $items .= '<li><a href="' . e($img['large']) . '" data-gallery-item="" data-w="' . (int) $img['w'] . '" data-h="' . (int) $img['h'] . '" class="plate">'
                    . self::imgTag(['alt' => $alt] + $img, '(min-width: 1024px) 200px, 40vw') . '</a></li>';
            }
            $out .= self::sectionOpen('gallery', 'pub-gallery', self::t($lang, 'gallery'))
                . '<ul class="pub-gallery__list">' . $items . '</ul></div></section>';
        }

        if ($p['specs'] || $p['tables']) {
            $sku = $p['sku'] !== null ? '<p class="pub-sku">' . e(self::t($lang, 'sku')) . ' ' . e($p['sku']) . '</p>' : '';
            $out .= self::sectionOpen('specifications', 'pub-specs', self::t($lang, 'specifications'), $sku);
            if ($p['specs']) {
                $out .= '<div class="pub-spec-groups">';
                foreach ($p['specs'] as $g) {
                    $rows = '';
                    foreach ((array) ($g['rows'] ?? []) as $r) {
                        $rows .= '<tr><th scope="row">' . e((string) ($r['label'] ?? '')) . '</th><td>' . e((string) ($r['value'] ?? '')) . '</td></tr>';
                    }
                    $out .= '<div class="pub-spec-group"><h3 class="pub-h3">' . e((string) ($g['title'] ?? '')) . '</h3>'
                        . '<table class="pub-spec"><tbody>' . $rows . '</tbody></table></div>';
                }
                $out .= '</div>';
            }
            if ($p['tables']) {
                $out .= '<div class="pub-tables">';
                foreach ($p['tables'] as $t) {
                    $title = (string) ($t['title'] ?? '');
                    $head = '';
                    foreach ((array) ($t['columns'] ?? []) as $col) {
                        $head .= '<th scope="col">' . e((string) $col) . '</th>';
                    }
                    $body = '';
                    foreach ((array) ($t['rows'] ?? []) as $row) {
                        $cells = array_values((array) $row);
                        $body .= '<tr>';
                        foreach ($cells as $ci => $cell) {
                            $body .= $ci === 0 ? '<th scope="row">' . e((string) $cell) . '</th>' : '<td>' . e((string) $cell) . '</td>';
                        }
                        $body .= '</tr>';
                    }
                    $out .= '<div class="pub-table"><h3 class="pub-h3">' . e($title) . '</h3>'
                        . '<div class="pub-table__scroll" tabindex="0" role="region" aria-label="' . e($title) . '">'
                        . '<table><thead><tr>' . $head . '</tr></thead><tbody>' . $body . '</tbody></table></div></div>';
                }
                $out .= '</div>';
            }
            $out .= '</div></section>';
        }

        if ($p['fov'] !== null) {
            $out .= self::sectionOpen('field-of-view', 'pub-fov', self::t($lang, 'fov')) . self::fovFigure($p['fov'], $lang) . '</div></section>';
        }

        $video = self::videoEmbed($p['video_url']);
        if ($video !== null) {
            $out .= self::sectionOpen('video', 'pub-video', self::t($lang, 'video'))
                . '<div class="pub-video__frame" data-video="' . e($video['src']) . '" data-title="' . e($p['name']) . '">'
                . '<button type="button" class="pub-video__play" data-video-play="">' . self::iconPlay(22) . e(self::t($lang, 'videoPlay'))
                . '<span class="sr-only">: ' . e($p['name']) . '</span></button>'
                . '<p class="pub-video__note">' . e(self::t($lang, 'videoNote', ['host' => $video['host']])) . '</p>'
                . '</div></div></section>';
        }

        if ($docs) {
            $items = '';
            foreach ($docs as $d) {
                $title = Catalog::docTitle($d, $lang);
                $kind = self::t($lang, 'kind.' . (in_array($d['kind'], ['datasheet', 'manual', 'software', 'catalog', 'other'], true) ? $d['kind'] : 'other'));
                if ($d['access'] === 'public' && $d['file_path']) {
                    $meta = 'PDF' . (($b = self::formatBytes($d['file_bytes'] !== null ? (int) $d['file_bytes'] : null)) !== '' ? ' · ' . $b : '');
                    $items .= '<li><a href="' . e((string) $d['file_path']) . '" download="">' . self::iconDownload()
                        . '<span>' . e($title) . ' <span class="downloads__kind">' . e($kind) . '</span></span>'
                        . '<span class="downloads__meta">' . e($meta) . '</span></a></li>';
                } else {
                    $items .= '<li><button type="button" data-doc-request="" data-doc-id="' . (int) $d['id'] . '" data-doc-title="' . e($title) . '">' . self::iconLock()
                        . '<span>' . e($title) . ' <span class="downloads__kind">' . e($kind) . '</span></span>'
                        . '<span class="downloads__meta">' . e(self::t($lang, 'requestDoc')) . '</span></button></li>';
                }
            }
            $out .= self::sectionOpen('downloads', 'pub-downloads', self::t($lang, 'downloads'))
                . '<ul class="downloads">' . $items . '</ul></div></section>';
        }

        if ($related) {
            $out .= self::sectionOpen('related', 'pub-related', self::t($lang, 'related')) . self::cards($related, $lang) . '</div></section>';
        }
        return $out;
    }

    /** The first public document, offered beside "Request a Quote". */
    public static function datasheet(array $docs, string $lang): ?array
    {
        foreach ($docs as $d) {
            if ($d['access'] === 'public' && $d['file_path']) {
                return ['href' => (string) $d['file_path'], 'title' => Catalog::docTitle($d, $lang)];
            }
        }
        return null;
    }

    /** The hero's secondary action, the same markup React renders. */
    public static function heroActions(?array $datasheet, string $lang): string
    {
        if ($datasheet === null) {
            return '';
        }
        return '<a class="btn btn--ghost lock" href="' . e($datasheet['href']) . '" download="">' . self::iconDownload(18)
            . e(self::t($lang, 'actions.download')) . '<span class="sr-only">: ' . e($datasheet['title']) . '</span>' . self::brackets() . '</a>';
    }

    /** ProductData (src/lib/types.ts) for the API and page data. */
    public static function productData(array $p, array $docs, string $lang, bool $withDetails, array $related = []): array
    {
        $img = $p['image'];
        $data = [
            'kind' => 'product',
            'slug' => $p['slug'],
            'lang' => $lang,
            'name' => $p['name'],
            'summary' => $p['summary'],
            'sku' => $p['sku'],
            'category' => ['slug' => $p['category']['slug'], 'name' => $p['category']['name']],
            'highlights' => array_slice($p['highlights'], 0, 6),
            'image' => $img ? ['src' => $img['src'], 'srcset' => $img['srcset'], 'alt' => $img['alt'] !== '' ? $img['alt'] : $p['name'], 'w' => $img['w'], 'h' => $img['h']] : null,
            'datasheet' => self::datasheet($docs, $lang),
            'revision' => $p['revision'],
        ];
        if ($withDetails) {
            $data['detailsHtml'] = self::details($p, $docs, $related, $lang);
        }
        return $data;
    }

    // ---------- news ----------
    // $v is a view from News::view() (a post page) or News::card() (a card), resolved for one page language: its
    // text is normalised there, once, and lang, sourceLang and textLang are site languages.

    /** The cover of a post without a picture: its date on the pixel grid, day and month as stored (zero-padded). */
    public static function datePlate(string $iso): string
    {
        [$y, $m, $d] = array_pad(explode('-', $iso, 3), 3, '');
        return '<div class="date-plate grid-bg" aria-hidden="true"><span class="date-plate__day">' . e($d)
            . '</span><span class="date-plate__ym mono">' . e($m) . ' / ' . e($y) . '</span></div>';
    }

    /** A cover or card picture. $altLang: the alt's language when it is not the text's (an untranslated alt). */
    private static function newsImg(array $img, string $alt, ?string $altLang, string $sizes, bool $cover): string
    {
        return '<img src="' . e($img['src']) . '"'
            . ($img['srcset'] !== '' ? ' srcset="' . e($img['srcset']) . '" sizes="' . $sizes . '"' : '')
            . ' alt="' . e($alt) . '"' . ($altLang !== null ? ' lang="' . e($altLang) . '"' : '')
            . ' width="' . (int) $img['w'] . '" height="' . (int) $img['h'] . '"'
            . ($cover ? ' decoding="async" fetchpriority="high"' : ' loading="lazy" decoding="async"') . '>';
    }

    /** The language of a cover's alt when it differs from the text around it (it fell back to the original), else null. */
    private static function altLang(array $v): ?string
    {
        return $v['coverAltLang'] !== $v['textLang'] ? $v['coverAltLang'] : null;
    }

    /**
     * For the head slot: the cover is the post's largest picture on load, so it is asked for first. Uploads give the
     * browser their srcset, a seed picture (one file) its address; nothing for the date plate.
     */
    public static function coverPreload(?array $img): string
    {
        if (!$img) {
            return '';
        }
        return $img['srcset'] !== ''
            ? '<link rel="preload" as="image" imagesrcset="' . e($img['srcset']) . '" imagesizes="' . self::POST_IMG_SIZES . '" fetchpriority="high">'
            : '<link rel="preload" as="image" href="' . e($img['src']) . '" fetchpriority="high">';
    }

    /**
     * [data-post-note]: nothing on the source-language page; on a page without its own version, that the post is in
     * its original language only; on a translation, what it was translated from (an unofficial translation for
     * official notices), flagged when it is an unconfirmed machine translation, with a link to the original.
     */
    public static function postNote(array $v): string
    {
        $lang = $v['lang'];
        $src = $v['sourceLang'];
        if ($lang === $src) {
            return '';
        }
        $open = '<p class="post__note" role="note" lang="' . e($lang) . '">';
        if (!$v['own']) {
            return $open . e(self::t($lang, 'news.originalOnly.' . $src)) . '</p>';
        }
        $flag = $v['machine'] ? '<strong class="post__note-flag">' . e(self::t($lang, 'news.machine')) . '</strong> ' : '';
        $text = self::t($lang, ($v['official'] ? 'news.officialFrom.' : 'news.translatedFrom.') . $src);
        $link = '<a class="text-link" href="' . e(self::postUrl($src, $v['slug'])) . '" hreflang="' . e($src) . '" lang="' . e($lang) . '">'
            . e(self::t($lang, 'news.readOriginal')) . '</a>';
        return $open . $flag . e($text) . ' ' . $link . '</p>';
    }

    /** [data-post-cover]: the cover picture, or the date plate. */
    public static function postCover(array $v): string
    {
        if (!$v['image']) {
            return self::datePlate($v['date']);
        }
        return self::newsImg($v['image'], $v['coverAlt'], self::altLang($v), self::POST_IMG_SIZES, true);
    }

    /** [data-post-body]: the news Markdown with this post's pictures only, and site links in the page language. */
    public static function postBody(array $v): string
    {
        return Markdown::news($v['body'], $v['bodyImages'], $v['lang']);
    }

    /**
     * [data-post-files]: the post's documents, never translated, under a heading that names their language on pages
     * in other languages. A translated label shows the original under it. On the source-language page the documents
     * the body already links to are not listed again; '' when nothing is left.
     */
    public static function postFiles(array $v, string $bodyHtml): string
    {
        $lang = $v['lang'];
        $src = $v['sourceLang'];
        $items = '';
        foreach ($v['attachments'] as $a) {
            if ($lang === $src && str_contains($bodyHtml, 'href="' . e($a['href']) . '"')) {
                continue;
            }
            $size = self::bytes($a['bytes'], $lang);
            $meta = strtoupper($a['ext']) . ($size !== '' ? ' · ' . $size : '');
            $orig = $a['original'] !== null ? '<span class="downloads__orig" lang="' . e($src) . '">' . e($a['original']) . '</span>' : '';
            $items .= '<li><a href="' . e($a['href']) . '" download="" hreflang="' . e($src) . '" lang="' . e($a['labelLang']) . '">'
                . self::iconDownload(18) . '<span class="downloads__title">' . e($a['label']) . $orig . '</span>'
                . '<span class="downloads__meta mono" lang="' . e($lang) . '">' . e($meta) . '</span></a></li>';
        }
        if ($items === '') {
            return '';
        }
        $heading = $lang === $src ? self::t($lang, 'news.attachments') : self::t($lang, 'news.attachmentsIn.' . $src);
        return '<section class="post__files" aria-labelledby="post-files" lang="' . e($lang) . '"><h2 id="post-files" class="h4">'
            . e($heading) . '</h2><ul class="downloads">' . $items . '</ul></section>';
    }

    /**
     * The four blocks of a post page, the innerHTML of [data-post-note], [data-post-cover], [data-post-body] and
     * [data-post-files].
     * @return array{noteHtml:string,coverHtml:string,bodyHtml:string,filesHtml:string}
     */
    public static function postBlocks(array $v): array
    {
        $body = self::postBody($v);
        return ['noteHtml' => self::postNote($v), 'coverHtml' => self::postCover($v), 'bodyHtml' => $body, 'filesHtml' => self::postFiles($v, $body)];
    }

    /**
     * PostData (src/lib/types.ts), keys in its order. With $blocks (the API, the admin preview) the four HTML blocks
     * follow; a published page carries them in its HTML instead, so its page data has none.
     */
    public static function postData(array $v, ?array $blocks = null): array
    {
        $img = $v['image'];
        $d = [
            'kind' => 'post',
            'slug' => $v['slug'],
            'lang' => $v['lang'],
            'textLang' => $v['textLang'],
            'sourceLang' => $v['sourceLang'],
            'langs' => $v['langs'],
            'translated' => $v['translated'],
            'machine' => $v['machine'],
            'official' => $v['official'],
            'title' => $v['title'],
            'description' => $v['description'],
            'date' => $v['date'],
            'dateText' => $v['dateText'],
            'image' => $img ? ['src' => $img['src'], 'og' => $img['og'], 'w' => $img['w'], 'h' => $img['h'], 'alt' => $v['coverAlt']] : null,
            'revision' => $v['revision'],
        ];
        if ($blocks !== null) {
            foreach (['noteHtml', 'coverHtml', 'bodyHtml', 'filesHtml'] as $key) {
                $d[$key] = (string) ($blocks[$key] ?? '');
            }
        }
        return $d;
    }

    /**
     * One post in the news list, in the card markup the news page has always had: in its own version's language, else
     * the original's, with a language tag then; the link is to the page in the list's language, which every post has.
     */
    public static function newsCard(array $v): string
    {
        $lang = $v['lang'];
        $media = $v['image'] ? self::newsImg($v['image'], $v['coverAlt'], self::altLang($v), self::NEWS_CARD_SIZES, false) : self::datePlate($v['date']);
        $tag = $v['textLang'] !== $lang ? '<span class="news-card__lang">' . e(self::t($lang, 'news.inLanguage.' . $v['textLang'])) . '</span>' : '';
        return '<li class="card news-card lock" data-reveal="" lang="' . e($v['textLang']) . '"><div class="news-card__media">' . $media . '</div>'
            . '<div class="news-card__body"><p class="news-card__meta mono" lang="' . e($lang) . '"><time datetime="' . e($v['date']) . '">'
            . e($v['dateText']) . '</time>' . $tag . '</p>'
            . '<h2 class="h4 news-card__title"><a class="card__stretch" href="' . e(self::postUrl($lang, $v['slug'])) . '">' . e($v['title']) . '</a></h2>'
            . '<p class="news-card__excerpt">' . e($v['excerpt']) . '</p>'
            . '<p class="news-card__more mono" aria-hidden="true" lang="' . e($lang) . '">' . e(self::t($lang, 'news.readMore')) . ' ' . self::iconArrow(14) . '</p>'
            . '</div>' . self::brackets() . '</li>';
    }

    /** [data-news]: the cards (News::listCards), newest first, or the line that there is no news yet. */
    public static function newsList(string $lang, array $cards): string
    {
        if (!$cards) {
            return '<p class="muted">' . e(self::t($lang, 'news.empty')) . '</p>';
        }
        return '<ul class="news-grid">' . implode('', array_map([self::class, 'newsCard'], $cards)) . '</ul>';
    }

    /** NewsData (src/lib/types.ts). html only in API answers: a published page carries the list in [data-news]. */
    public static function newsData(string $lang, int $revision, int $count, ?string $html = null): array
    {
        $d = ['kind' => 'news', 'lang' => $lang, 'revision' => $revision, 'count' => $count];
        if ($html !== null) {
            $d['html'] = $html;
        }
        return $d;
    }

    // ---------- head ----------

    private static function ld(array $o): string
    {
        return '<script type="application/ld+json">'
            . json_encode($o, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_INVALID_UTF8_SUBSTITUTE)
            . '</script>';
    }

    public static function breadcrumbLd(array $items): array
    {
        $list = [];
        foreach ($items as $i => [$name, $path]) {
            $list[] = ['@type' => 'ListItem', 'position' => $i + 1, 'name' => $name, 'item' => site_url() . $path];
        }
        return ['@context' => 'https://schema.org', '@type' => 'BreadcrumbList', 'itemListElement' => $list];
    }

    /**
     * <head> tags in the same order and shape as src/app/head.ts renderHead().
     * @param string $rest the path without language prefix, e.g. '/product/x/'
     * @param string|null $canonicalPath the canonical page when it is not this one (a post page without its own version)
     * @param array|null $alternates [['hreflang' => …, 'href' => a site path], …] in order ([] gives none); null gives
     *     every language plus x-default
     */
    public static function head(string $lang, string $rest, string $title, string $description, string $ogType, ?string $ogImage, array $jsonLd,
        ?string $canonicalPath = null, ?array $alternates = null): string
    {
        $canon = site_url() . ($canonicalPath ?? self::url($lang, $rest));
        $out = [];
        $out[] = '<title>' . e($title) . '</title>';
        if ($description !== '') {
            $out[] = '<meta name="description" content="' . e($description) . '">';
        }
        $out[] = '<link rel="canonical" href="' . e($canon) . '">';
        if ($alternates === null) {
            foreach (ERG_LANGS as $l) {
                $out[] = '<link rel="alternate" hreflang="' . $l . '" href="' . e(site_url() . self::url($l, $rest)) . '">';
            }
            $out[] = '<link rel="alternate" hreflang="x-default" href="' . e(site_url() . $rest) . '">';
        } else {
            foreach ($alternates as $a) {
                $out[] = '<link rel="alternate" hreflang="' . e($a['hreflang']) . '" href="' . e(site_url() . $a['href']) . '">';
            }
        }
        $out[] = '<meta property="og:site_name" content="ERGLON">';
        $out[] = '<meta property="og:type" content="' . e($ogType) . '">';
        $out[] = '<meta property="og:title" content="' . e($title) . '">';
        if ($description !== '') {
            $out[] = '<meta property="og:description" content="' . e($description) . '">';
        }
        $out[] = '<meta property="og:url" content="' . e($canon) . '">';
        $img = $ogImage ?? '/og/default-' . $lang . '.jpg';
        $out[] = '<meta property="og:image" content="' . e(site_url() . $img) . '">';
        if ($ogImage === null) {
            $out[] = '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">';
        }
        $out[] = '<meta property="og:locale" content="' . (self::OG_LOCALE[$lang] ?? 'en_US') . '">';
        $out[] = '<meta name="twitter:card" content="summary_large_image">';
        $out[] = self::ld(['@context' => 'https://schema.org'] + self::ORG);
        foreach ($jsonLd as $o) {
            $out[] = self::ld($o);
        }
        return implode("\n", $out);
    }

    public static function productHead(array $p, string $lang, ?string $ogImage): string
    {
        $title = self::t($lang, 'seo.product.title', ['name' => $p['name'], 'category' => $p['category']['name']]);
        $rest = '/product/' . $p['slug'] . '/';
        $product = [
            '@context' => 'https://schema.org',
            '@type' => 'Product',
            'name' => $p['name'],
            'brand' => ['@type' => 'Brand', 'name' => 'ERGLON'],
            'category' => $p['category']['name'],
            'url' => site_url() . self::url($lang, $rest),
        ];
        if ($p['summary'] !== '') {
            $product['description'] = $p['summary'];
        }
        if ($p['image']) {
            $product['image'] = [site_url() . $p['image']['large']];
        }
        if ($p['sku'] !== null) {
            $product['sku'] = $p['sku'];
        }
        $crumbs = self::breadcrumbLd([
            [self::t($lang, 'nav.home'), self::url($lang, '/')],
            [self::t($lang, 'nav.products'), self::url($lang, '/products/')],
            [$p['category']['name'], self::url($lang, '/products/') . '#' . $p['category']['slug']],
            [$p['name'], self::url($lang, $rest)],
        ]);
        return self::head($lang, $rest, $title, $p['summary'] !== '' ? $p['summary'] : $title, 'product', $ogImage, [$crumbs, $product]);
    }

    public static function catalogHead(string $lang): string
    {
        $crumbs = self::breadcrumbLd([
            [self::t($lang, 'nav.home'), self::url($lang, '/')],
            [self::t($lang, 'nav.products'), self::url($lang, '/products/')],
        ]);
        return self::head($lang, '/products/', self::t($lang, 'seo.products.title'), self::t($lang, 'seo.products.description'), 'website', null, [$crumbs]);
    }

    /**
     * A post page's head; the client sets the same on navigation. A page with its own version is its own canonical,
     * with hreflang for every language that has its own version (when there are two or more) and x-default (English
     * when it has one, else the original). A page without one points its canonical at the original and lists no
     * alternates. NewsArticle names the language of the text shown and, on a translation, the original it translates.
     * The cover's preload comes last.
     */
    public static function postHead(array $v): string
    {
        $lang = $v['lang'];
        $slug = $v['slug'];
        $src = $v['sourceLang'];
        $self = self::postUrl($lang, $slug);
        $canonical = $v['own'] ? $self : self::postUrl($src, $slug);
        $alternates = [];
        if ($v['own'] && count($v['langs']) >= 2) {
            foreach ($v['langs'] as $l) {
                $alternates[] = ['hreflang' => $l, 'href' => self::postUrl($l, $slug)];
            }
            $alternates[] = ['hreflang' => 'x-default', 'href' => self::postUrl($v['xDefault'], $slug)];
        }
        $article = [
            '@context' => 'https://schema.org',
            '@type' => 'NewsArticle',
            'headline' => mb_substr($v['title'], 0, 110, 'UTF-8'),
            'datePublished' => $v['date'],
            'inLanguage' => $v['textLang'],
        ];
        if ($v['image']) {
            $article['image'] = [site_url() . $v['image']['og']];
        }
        $article['mainEntityOfPage'] = site_url() . $canonical;
        $article['publisher'] = ['@id' => self::ORG['@id']];
        if ($v['translated']) {
            $original = site_url() . self::postUrl($src, $slug);
            $article['translationOfWork'] = ['@type' => 'NewsArticle', '@id' => $original, 'url' => $original, 'inLanguage' => $src];
        }
        $crumbs = self::breadcrumbLd([
            [self::t($lang, 'nav.home'), self::url($lang, '/')],
            [self::t($lang, 'nav.news'), self::url($lang, '/news/')],
            [$v['title'], $self],
        ]);
        $head = self::head($lang, '/' . $slug . '/', self::t($lang, 'seo.post.title', ['title' => $v['title']]), $v['description'], 'article',
            $v['image'] ? $v['image']['og'] : null, [$crumbs, $article], $canonical, $alternates);
        $preload = self::coverPreload($v['image']);
        return $preload === '' ? $head : $head . "\n" . $preload;
    }

    /** The news list's head: the same as the build's, every language plus x-default. */
    public static function newsHead(string $lang): string
    {
        $crumbs = self::breadcrumbLd([
            [self::t($lang, 'nav.home'), self::url($lang, '/')],
            [self::t($lang, 'nav.news'), self::url($lang, '/news/')],
        ]);
        return self::head($lang, '/news/', self::t($lang, 'seo.news.title'), self::t($lang, 'seo.news.description'), 'website', null, [$crumbs]);
    }
}
