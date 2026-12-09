<?php
// Markdown-lite, the PHP half of src/lib/markdown.ts. Both must produce byte-identical HTML
// for tests/fixtures/markdown.json. Two profiles share one inline core:
//   product (toHtml): paragraphs (blank-line separated; single newlines become <br>), "## " headings, "- " lists;
//     inline **bold** and [text](url).
//   news: the product blocks plus "### " headings, "1. " lists, ``` fences (verbatim text) and
//     picture lines ![alt](image:N) for the post's own pictures; inline **bold**, *em* and [text](url), with site
//     page links localised to the page language. newsText and newsExcerpt give its plain text.
// Links become tokens before emphasis runs, so a URL is never altered.
// Patterns work on bytes (no /u, so invalid UTF-8 can never make preg_* fail) and spell out ASCII classes: no \s,
// no \v (in PCRE \v is "vertical space" and matches byte 0x85), no ".". mbstring only in newsExcerpt; no intl.
declare(strict_types=1);

final class Markdown
{
    /** The site languages (ERG_LANGS). */
    public const NEWS_LANGS = ['en', 'fr', 'de', 'uk', 'it', 'es', 'bg'];

    /** First path segments that localiseHref leaves alone; the same list, in the same order, as NEWS_LINK_KEEP in TS. */
    public const NEWS_LINK_KEEP = [
        'admin', 'api', 'assets', 'files', 'icons', 'og', 'private', 'uploads', 'x-template',
        'george-stantchev', 'styleguide', 'dev',
        'shop', 'cart', 'checkout', 'my-account', 'my-account-2', 'login', 'registration', 'lost-password',
        'product-category', 'interface', 'category', 'global-styles', 'sample-page', 'hello-world', 'post-01',
        'imaging-and-media-processors-from-artosyn-inc',
    ];

    /** sizes of an uploaded in-text picture (Render::POST_IMG_SIZES has the same value). */
    public const NEWS_IMG_SIZES = '(min-width: 960px) 880px, 92vw';

    /** Longest derived excerpt, in code points, ellipsis included. */
    public const EXCERPT_MAX = 220;

    private static function esc(string $s): string
    {
        return strtr($s, ['&' => '&amp;', '<' => '&lt;', '>' => '&gt;', '"' => '&quot;', "'" => '&#039;']);
    }

    private static function safeUrl(string $u): bool
    {
        return preg_match('~^(https://[^ \t\n\r\x0B\x0C]+|mailto:[^ \t\n\r\x0B\x0C]+|tel:[+0-9() .-]+|/(?!/)[^ \t\n\r\x0B\x0C]*)$~D', $u) === 1;
    }

    /** Product: **bold** only. News: **bold**, then *em*, with no space just inside a marker. */
    private static function emphasis(string $s, bool $news): string
    {
        if (!$news) {
            return (string) preg_replace('~\*\*([^*\n]+?)\*\*~', '<strong>$1</strong>', $s);
        }
        $s = (string) preg_replace('~\*\*([^* \t\n](?:[^*\n]*?[^* \t\n])?)\*\*~', '<strong>$1</strong>', $s);
        return (string) preg_replace('~\*([^* \t\n](?:[^*\n]*?[^* \t\n])?)\*~', '<em>$1</em>', $s);
    }

    // Escape; turn each link into a token "<N>" (no "<" survives escaping, so the input can't forge one); run
    // emphasis with the tokens in place; restore them. A label gets emphasis on its own; a URL never does.
    private static function inlineCore(string $text, bool $news, string $lang): string
    {
        $tokens = [];
        $out = (string) preg_replace_callback('~\[([^\]\n]+)\]\(([^) \t\n\r\x0B\x0C]+)\)~', static function (array $m) use (&$tokens, $news, $lang): string {
            $raw = str_replace('&amp;', '&', $m[2]);
            if (!self::safeUrl($raw)) {
                return $m[0];
            }
            $rel = strncmp($raw, 'https://', 8) === 0 ? ' rel="noopener noreferrer"' : '';
            $href = $news ? self::localiseHref($m[2], $lang) : $m[2];
            $tokens[] = '<a href="' . $href . '"' . $rel . '>' . self::emphasis($m[1], $news) . '</a>';
            return '<' . (count($tokens) - 1) . '>';
        }, self::esc($text));
        $out = self::emphasis($out, $news);
        return (string) preg_replace_callback('~<([0-9]+)>~', static fn (array $m): string => $tokens[(int) $m[1]] ?? $m[0], $out);
    }

    public static function inline(string $text): string
    {
        return self::inlineCore($text, false, 'en');
    }

    /** @param int $heading level used for "## " headings (2, 3 or 4) */
    public static function toHtml(?string $md, int $heading = 3): string
    {
        if ($md === null || $md === '') {
            return '';
        }
        $h = in_array($heading, [2, 3, 4], true) ? $heading : 3;
        $lines = explode("\n", (string) preg_replace('~\r\n?~', "\n", $md));
        $out = [];
        $para = [];
        $list = [];
        $flushPara = static function () use (&$para, &$out): void {
            if ($para) {
                $out[] = '<p>' . implode('<br>', array_map([self::class, 'inline'], $para)) . '</p>';
            }
            $para = [];
        };
        $flushList = static function () use (&$list, &$out): void {
            if ($list) {
                $items = '';
                foreach ($list as $li) {
                    $items .= '<li>' . self::inline($li) . '</li>';
                }
                $out[] = '<ul>' . $items . '</ul>';
            }
            $list = [];
        };
        foreach ($lines as $raw) {
            $raw = (string) preg_replace('~[ \t]+$~D', '', $raw);
            $line = (string) preg_replace('~^[ \t]+~', '', $raw);
            if ($line === '') {
                $flushPara();
                $flushList();
                continue;
            }
            if (preg_match('~^## +([^\n]+)$~D', $line, $m) === 1) {
                $flushPara();
                $flushList();
                $out[] = '<h' . $h . '>' . self::inline(trim($m[1], " \t")) . '</h' . $h . '>';
                continue;
            }
            if (preg_match('~^- +([^\n]+)$~D', $line, $m) === 1) {
                $flushPara();
                $list[] = trim($m[1], " \t");
                continue;
            }
            $flushList();
            $para[] = $line;
        }
        $flushPara();
        $flushList();
        return implode("\n", $out);
    }

    // ---- News profile ---------------------------------------------------------------------------------------

    /**
     * The href a page in $lang should use: a site page path ('/', '/about-us/', '/news/x/?q=1#y') gains the
     * language prefix. Files, root-only paths (NEWS_LINK_KEEP), paths that already have a language, paths that are
     * not lowercase and slash-terminated, external URLs, mailto and tel stay as they are. $href is attribute-escaped.
     */
    public static function localiseHref(string $href, string $lang): string
    {
        if ($lang === 'en' || !in_array($lang, self::NEWS_LANGS, true)) {
            return $href;
        }
        if (preg_match('~^(/(?:[a-z0-9-]+/)*)(?:[?#][^\n]*)?$~D', $href, $m) !== 1) {
            return $href;
        }
        $first = explode('/', $m[1])[1];
        if (in_array($first, self::NEWS_LANGS, true) || in_array($first, self::NEWS_LINK_KEEP, true)) {
            return $href;
        }
        return '/' . $lang . $href;
    }

    /** A whole number of up to 9 digits, as an int or as a string of digits (a database row); anything else is 0. */
    private static function toInt(mixed $v): int
    {
        if (is_int($v)) {
            return $v >= 0 && $v <= 999999999 ? $v : 0;
        }
        return is_string($v) && preg_match('~^[0-9]{1,9}$~D', $v) === 1 ? (int) $v : 0;
    }

    /** The figure for one picture line, or '' when the entry is missing or not a safe news picture. */
    private static function picture(string $alt, mixed $img): string
    {
        if (!is_array($img)) {
            return '';
        }
        $base = $img['path_base'] ?? null;
        $ext = $img['ext'] ?? null;
        if (!is_string($base) || !is_string($ext)) {
            return '';
        }
        if (preg_match('~^/(?:files|uploads)/news/[a-z0-9-]+/[a-z0-9][a-z0-9._-]*$~D', $base) !== 1 || preg_match('~^[a-z]{3,4}$~D', $ext) !== 1) {
            return '';
        }
        $w = self::toInt($img['width'] ?? null);
        $h = self::toInt($img['height'] ?? null);
        if ($w <= 0 || $h <= 0) {
            return '';
        }
        $files = [];
        foreach (is_array($img['widths'] ?? null) ? $img['widths'] : [] as $x) {
            $x = self::toInt($x);
            if ($x > 0 && !in_array($x, $files, true)) {
                $files[] = $x;
            }
        }
        sort($files);
        $attrs = 'src="' . self::esc($base . '.' . $ext) . '"';
        if ($files) {
            // The Catalog::img rule: the first file of at least 960 pixels, else the largest.
            $src = $files[count($files) - 1];
            foreach ($files as $x) {
                if ($x >= 960) {
                    $src = $x;
                    break;
                }
            }
            $set = [];
            foreach ($files as $x) {
                $set[] = $base . '.' . $x . '.' . $ext . ' ' . $x . 'w';
            }
            $attrs = 'src="' . self::esc($base . '.' . $src . '.' . $ext) . '" srcset="' . self::esc(implode(', ', $set)) . '" sizes="' . self::NEWS_IMG_SIZES . '"';
        }
        return '<figure><img ' . $attrs . ' alt="' . self::esc($alt) . '" width="' . $w . '" height="' . $h . '" loading="lazy" decoding="async"></figure>';
    }

    /**
     * A news body as HTML. $images holds only the pictures of the post being rendered (a line naming any other id
     * renders nothing); $lang is the page language for link localisation ('en': links unchanged).
     * @param array<int, array{path_base: string, ext: string, widths?: list<int|string>, width: int|string, height: int|string}> $images
     */
    public static function news(?string $md, array $images = [], string $lang = 'en'): string
    {
        if ($md === null || $md === '') {
            return '';
        }
        $il = static fn (string $t): string => self::inlineCore($t, true, $lang);
        $out = [];
        $para = [];
        $items = [];
        $kind = '';
        $fence = null;
        $flushPara = static function () use (&$para, &$out, $il): void {
            if ($para) {
                $out[] = '<p>' . implode('<br>', array_map($il, $para)) . '</p>';
            }
            $para = [];
        };
        $flushList = static function () use (&$items, &$kind, &$out, $il): void {
            if ($items) {
                $lis = '';
                foreach ($items as $li) {
                    $lis .= '<li>' . $il($li) . '</li>';
                }
                $out[] = '<' . $kind . '>' . $lis . '</' . $kind . '>';
            }
            $items = [];
            $kind = '';
        };
        // A fence keeps its lines verbatim (escaped, never parsed) without the blank ones at either end.
        $flushFence = static function (array $lines) use (&$out): void {
            $a = 0;
            $b = count($lines);
            while ($a < $b && $lines[$a] === '') {
                $a++;
            }
            while ($b > $a && $lines[$b - 1] === '') {
                $b--;
            }
            if ($a < $b) {
                $out[] = '<pre tabindex="0">' . self::esc(implode("\n", array_slice($lines, $a, $b - $a))) . '</pre>';
            }
        };
        foreach (explode("\n", (string) preg_replace('~\r\n?~', "\n", $md)) as $raw) {
            $raw = (string) preg_replace('~[ \t]+$~D', '', $raw);
            $line = (string) preg_replace('~^[ \t]+~', '', $raw);
            if ($fence !== null) {
                if ($line === '```') {
                    $flushFence($fence);
                    $fence = null;
                } else {
                    $fence[] = $raw;
                }
                continue;
            }
            if ($line === '') {
                $flushPara();
                $flushList();
                continue;
            }
            if (preg_match('~^```[^`]*$~D', $line) === 1) {
                $flushPara();
                $flushList();
                $fence = [];
                continue;
            }
            if (preg_match('~^(#{2,3}) +([^\n]+)$~D', $line, $m) === 1) {
                $flushPara();
                $flushList();
                $n = strlen($m[1]);
                $out[] = '<h' . $n . '>' . $il(trim($m[2], " \t")) . '</h' . $n . '>';
                continue;
            }
            if (preg_match('~^!\[([^\]\n]*)\]\(image:([1-9][0-9]{0,9})\)$~D', $line, $m) === 1) {
                $flushPara();
                $flushList();
                $html = self::picture($m[1], $images[(int) $m[2]] ?? null);
                if ($html !== '') {
                    $out[] = $html;
                }
                continue;
            }
            // The number of an ordered item is ignored; an item never continues on the next line.
            if (preg_match('~^(?:(-)|[0-9]{1,9}\.) +([^\n]+)$~D', $line, $m) === 1) {
                $flushPara();
                $k = $m[1] === '-' ? 'ul' : 'ol';
                if ($kind !== $k) {
                    $flushList();
                }
                $kind = $k;
                $items[] = trim($m[2], " \t");
                continue;
            }
            $flushList();
            $para[] = $line;
        }
        if ($fence !== null) {
            $flushFence($fence);
        }
        $flushPara();
        $flushList();
        return implode("\n", $out);
    }

    /** The plain text of a news body (no pictures): block ends and line breaks become spaces, runs of space collapse. */
    public static function newsText(?string $md): string
    {
        $t = str_replace('<br>', ' ', self::news($md));
        $t = (string) preg_replace('~</(?:p|h2|h3|li|pre)>~', ' ', $t);
        $t = (string) preg_replace('~<[^>]*>~', '', $t);
        $t = strtr($t, ['&amp;' => '&', '&lt;' => '<', '&gt;' => '>', '&quot;' => '"', '&#039;' => "'"]);
        $t = (string) preg_replace('~[ \t\n\r\x0B\x0C]+~', ' ', $t);
        return trim($t, ' ');
    }

    /**
     * The excerpt derived from a news body (the import-news.mjs rule, counted in code points): the whole text when
     * it has at most $max code points; otherwise cut at the last space within $max - 1, without trailing space or
     * punctuation (, ; : - NBSP, narrow NBSP, en and em dashes), plus "…". Callers pass $max >= 2.
     */
    public static function newsExcerpt(?string $md, int $max = self::EXCERPT_MAX): string
    {
        $text = self::newsText($md);
        if (mb_strlen($text, 'UTF-8') <= $max) {
            return $text;
        }
        $hard = mb_substr($text, 0, $max - 1, 'UTF-8');
        $cut = $hard;
        $i = strrpos($cut, ' ');
        if ($i !== false && $i >= 1) {
            $cut = substr($cut, 0, $i);
        }
        $cut = (string) preg_replace('~(?:[ ,;:-]|\xC2\xA0|\xE2\x80\xAF|\xE2\x80\x93|\xE2\x80\x94)+$~D', '', $cut);
        return ($cut === '' ? $hard : $cut) . "\u{2026}";
    }
}
