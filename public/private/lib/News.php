<?php
// News as the public site sees it, read-only like Catalog.php: published, non-trashed posts, each
// resolved for one page language. A translated field counts only while its source fingerprint matches the stored
// source field (Catalog::fingerprint) and that field is not empty. A language "has its own version" when its title and
// body count; a page without its own version shows the original. Every value that reaches a page, the page data or an
// API answer is normalised here, once (text, line), so the HTML parser can't change it and hydration stays exact.
// Missing news tables (the v1.0.0 schema) throw NewsUnavailable, so the API answers 503 and the publisher keeps the
// news pages it has.
declare(strict_types=1);

final class News
{
    /** Translatable post fields: columns of news_posts and of news_translations. */
    public const FIELDS = ['title', 'excerpt', 'description', 'cover_alt', 'body_md'];
    /** A language has its own version when these two count. */
    private const OWN = ['title', 'body_md'];
    /** A picture's path without its extension: a seed file, or an upload's 16 hex name. */
    private const IMG_PATH = '~^/(?:files/news/[a-z0-9-]+/[a-z0-9][a-z0-9._-]*|uploads/news/[0-9]+/[a-f0-9]{16})$~D';
    /** An attachment's path: a seed file, or an upload; PDF, DOC or DOCX. */
    private const FILE_PATH = '~^/(?:files/news/[a-z0-9-]+/[a-z0-9][a-z0-9._-]*|uploads/news/[0-9]+/[a-f0-9]{16}-[a-z0-9-]+)\.(pdf|doc|docx)$~D';
    private const DATE = '~^[0-9]{4}-[0-9]{2}-[0-9]{2}$~D';

    // ---------- text ----------

    /**
     * Text with several lines (a body): valid UTF-8 (bad bytes become '?'), LF line ends, and no control characters
     * but tab and LF. The HTML parser turns CR into LF and drops NUL, so a raw one would make the page differ from
     * its page data.
     */
    public static function text(mixed $s): string
    {
        if (!is_scalar($s)) {
            return '';
        }
        $s = (string) $s;
        if (!mb_check_encoding($s, 'UTF-8')) {
            $s = (string) mb_convert_encoding($s, 'UTF-8', 'UTF-8');
        }
        return (string) preg_replace('~[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]~', '', str_replace(["\r\n", "\r"], "\n", $s));
    }

    /** Text on one line (a title, excerpt, description, alt text or label): text(), each run of tabs and line ends as one space, trimmed. */
    public static function line(mixed $s): string
    {
        return trim((string) preg_replace('~[\t\n]+~', ' ', self::text($s)), ' ');
    }

    // ---------- reads (each may throw NewsUnavailable, or PDOException when the database is down) ----------

    /** The news revision, bumped on every news change. An absent row counts as 0. */
    public static function revision(): int
    {
        return self::q(static fn (): int => (int) (setting('news_revision', '0') ?? '0'));
    }

    /** Published, non-trashed post rows, newest first. */
    public static function publishedRows(): array
    {
        return self::q(static fn (): array => db_all(
            "SELECT * FROM news_posts WHERE status = 'published' AND deleted_at IS NULL
             ORDER BY post_date DESC, published_at DESC, id DESC"
        ));
    }

    public static function publishedRowBySlug(string $slug): ?array
    {
        return self::q(static fn (): ?array => db_one(
            "SELECT * FROM news_posts WHERE status = 'published' AND deleted_at IS NULL AND slug = ?",
            [$slug]
        ));
    }

    /** The slug an old slug now points to, if that post is public. */
    public static function redirectFor(string $oldSlug): ?string
    {
        if (!post_slug_ok($oldSlug)) {
            return null;
        }
        $to = self::q(static fn () => db_val(
            "SELECT p.slug FROM news_slug_redirects r JOIN news_posts p ON p.id = r.post_id
             WHERE r.old_slug = ? AND p.status = 'published' AND p.deleted_at IS NULL",
            [$oldSlug]
        ));
        return $to !== null && self::publicSlug((string) $to) ? (string) $to : null;
    }

    /**
     * Translation rows of these posts, keyed [post_id][locale]; with $lang, only that language's.
     * @param int[] $ids
     */
    public static function translations(array $ids, ?string $lang = null): array
    {
        [$in, $ids] = self::idList($ids);
        if (!$ids) {
            return [];
        }
        $sql = "SELECT * FROM news_translations WHERE post_id IN ($in)" . ($lang !== null ? ' AND locale = ?' : '');
        $params = $lang !== null ? array_merge($ids, [$lang]) : $ids;
        $out = [];
        foreach (self::q(static fn (): array => db_all($sql, $params)) as $t) {
            $out[(int) $t['post_id']][(string) $t['locale']] = $t;
        }
        return $out;
    }

    /**
     * Pictures of these posts, keyed [post_id][id], in their order.
     * @param int[] $ids
     */
    public static function images(array $ids): array
    {
        [$in, $ids] = self::idList($ids);
        if (!$ids) {
            return [];
        }
        $sql = "SELECT * FROM news_images WHERE post_id IN ($in) ORDER BY post_id, sort_order, id";
        $out = [];
        foreach (self::q(static fn (): array => db_all($sql, $ids)) as $r) {
            $out[(int) $r['post_id']][(int) $r['id']] = $r;
        }
        return $out;
    }

    /**
     * The cover picture of each of these post rows, keyed [post_id][id]. cover_image_id has no foreign key, so a
     * picture counts only for the post it belongs to: an id that names another post's picture gives no cover.
     */
    public static function coverImages(array $rows): array
    {
        $owners = [];
        foreach ($rows as $r) {
            $cover = (int) ($r['cover_image_id'] ?? 0);
            if ($cover > 0) {
                $owners[$cover][] = (int) $r['id'];
            }
        }
        [$in, $ids] = self::idList(array_keys($owners));
        if (!$ids) {
            return [];
        }
        $out = [];
        foreach (self::q(static fn (): array => db_all("SELECT * FROM news_images WHERE id IN ($in)", $ids)) as $img) {
            $post = (int) $img['post_id'];
            if (in_array($post, $owners[(int) $img['id']] ?? [], true)) {
                $out[$post][(int) $img['id']] = $img;
            }
        }
        return $out;
    }

    /**
     * Attachments of these posts, keyed [post_id][], in their order.
     * @param int[] $ids
     */
    public static function attachments(array $ids): array
    {
        [$in, $ids] = self::idList($ids);
        if (!$ids) {
            return [];
        }
        $sql = "SELECT * FROM news_attachments WHERE post_id IN ($in) ORDER BY post_id, sort_order, id";
        $out = [];
        foreach (self::q(static fn (): array => db_all($sql, $ids)) as $a) {
            $out[(int) $a['post_id']][] = $a;
        }
        return $out;
    }

    /** The news list in one page language: a card view of every public post, newest first. */
    public static function listCards(string $lang): array
    {
        $rows = array_values(array_filter(self::publishedRows(), static fn (array $r): bool => self::publicSlug((string) $r['slug'])));
        $ids = array_map(static fn (array $r): int => (int) $r['id'], $rows);
        $trs = self::translations($ids, $lang);
        $covers = self::coverImages($rows);
        $cards = [];
        foreach ($rows as $r) {
            $id = (int) $r['id'];
            $cards[] = self::card($r, $trs[$id][$lang] ?? null, $covers[$id] ?? [], $lang);
        }
        return $cards;
    }

    /** One public post in one page language, or null when no published post has this slug. */
    public static function viewForSlug(string $slug, string $lang): ?array
    {
        if (!self::publicSlug($slug)) {
            return null;
        }
        $row = self::publishedRowBySlug($slug);
        return $row === null ? null : self::viewForRow($row, $lang);
    }

    /**
     * One post row in one page language, in any status (drafts and Trash too: the admin preview), with its own
     * translations, pictures and attachments.
     */
    public static function viewForRow(array $row, string $lang): array
    {
        $id = (int) ($row['id'] ?? 0);
        $ids = $id > 0 ? [$id] : [];
        $trs = self::translations($ids);
        $images = self::images($ids);
        $attachments = self::attachments($ids);
        return self::view($row, $trs[$id] ?? [], $images[$id] ?? [], $attachments[$id] ?? [], $lang);
    }

    // ---------- resolution (no database) ----------

    /**
     * A picture row as pages use it, or null when its path, type or size is not that of a news picture.
     * widths '' (seed pictures): one file, path_base.ext, and no srcset. Otherwise the files are path_base.<w>.ext:
     * src is the first of at least 960 pixels (else the largest), srcset lists them all, large is the largest.
     * og is the picture's own og.jpg when $withOg and it exists, else large.
     * @return array{src:string,srcset:string,w:int,h:int,large:string,og:string,path_base:string,ext:string,widths:int[]}|null
     */
    public static function img(?array $row, bool $withOg = false): ?array
    {
        $base = $row['path_base'] ?? null;
        $ext = $row['ext'] ?? null;
        $w = self::px($row['width'] ?? null);
        $h = self::px($row['height'] ?? null);
        if (!is_string($base) || preg_match(self::IMG_PATH, $base) !== 1 || !is_string($ext) || preg_match('~^[a-z]{3,4}$~D', $ext) !== 1
            || $w <= 0 || $h <= 0) {
            return null;
        }
        $list = $row['widths'] ?? null;
        $widths = Catalog::widths(is_array($list) ? json_store(array_values($list)) : (is_scalar($list) ? (string) $list : null));
        if ($widths) {
            $pick = $widths[count($widths) - 1];
            foreach ($widths as $x) {
                if ($x >= 960) {
                    $pick = $x;
                    break;
                }
            }
            $set = [];
            foreach ($widths as $x) {
                $set[] = $base . '.' . $x . '.' . $ext . ' ' . $x . 'w';
            }
            $src = $base . '.' . $pick . '.' . $ext;
            $srcset = implode(', ', $set);
            $large = $base . '.' . $widths[count($widths) - 1] . '.' . $ext;
        } else {
            $src = $large = $base . '.' . $ext;
            $srcset = '';
        }
        $og = $withOg && is_file(Publisher::siteRoot() . $base . '.og.jpg') ? $base . '.og.jpg' : $large;
        return ['src' => $src, 'srcset' => $srcset, 'w' => $w, 'h' => $h, 'large' => $large, 'og' => $og,
            'path_base' => $base, 'ext' => $ext, 'widths' => $widths];
    }

    /** The picture map Markdown::news takes: [id => {path_base, ext, widths, width, height}] for each valid picture. */
    public static function markdownImages(array $rowsById): array
    {
        $out = [];
        foreach ($rowsById as $key => $row) {
            $img = is_array($row) ? self::img($row) : null;
            if ($img !== null) {
                $out[(int) ($row['id'] ?? $key)] = ['path_base' => $img['path_base'], 'ext' => $img['ext'], 'widths' => $img['widths'],
                    'width' => $img['w'], 'height' => $img['h']];
            }
        }
        return $out;
    }

    /**
     * The languages with their own version of a post, in ERG_LANGS order: its source language, and every language
     * whose title and body translations count. The admin's translation dots and filters use this rule too.
     * @param array<string,array> $trsByLocale
     */
    public static function langs(array $post, array $trsByLocale): array
    {
        $src = self::source($post);
        $raw = self::raw($post);
        $out = [];
        foreach (ERG_LANGS as $l) {
            $tr = $trsByLocale[$l] ?? null;
            if ($l === $src || self::owns(self::current($raw, is_array($tr) ? $tr : null, $l, self::OWN))) {
                $out[] = $l;
            }
        }
        return $out;
    }

    /**
     * One post in one page language, as the news list shows it: id, slug, lang, sourceLang, textLang (the language of
     * the title and body shown), own, translated, machine, official, title, excerpt, description, coverAlt,
     * coverAltLang, body, image (img() with og, or null), date (Y-m-d), dateText (Render::date) and revision.
     * @param array|null $tr the post's translation row for $lang
     * @param array $imagesById the post's pictures (at least its cover), keyed by id
     */
    public static function card(array $post, ?array $tr, array $imagesById, string $lang): array
    {
        return self::base($post, $tr, self::ownImages($imagesById, (int) ($post['id'] ?? 0)), $lang);
    }

    /**
     * One post page in one page language: card() plus langs, xDefault, bodyImages (for Markdown::news), attachments
     * and lastmod. Pure, so the admin preview and the tests can use it on any rows.
     * @param array<string,array> $trs the post's translation rows, keyed by locale
     * @param array $imagesById the post's pictures, keyed by id
     * @param array $attachments the post's attachment rows, in order
     * @param string[]|null $langs langs($post, $trs) when the caller has it already
     */
    public static function view(array $post, array $trs, array $imagesById, array $attachments, string $lang, ?array $langs = null): array
    {
        $pictures = self::ownImages($imagesById, (int) ($post['id'] ?? 0));
        $tr = is_array($trs[$lang] ?? null) ? $trs[$lang] : null;
        $v = self::base($post, $tr, $pictures, $lang);
        $src = $v['sourceLang'];
        $langs ??= self::langs($post, $trs);
        $files = [];
        foreach ($attachments as $a) {
            $path = is_array($a) && is_string($a['file_path'] ?? null) ? $a['file_path'] : '';
            if (preg_match(self::FILE_PATH, $path, $m) !== 1) {
                continue;
            }
            $orig = self::line($a['label'] ?? '');
            if ($orig === '') {
                $orig = basename($path);
            }
            // Labels translate like product document titles: shown in the page language wherever one is stored.
            $labels = $lang !== $src ? self::jsonMap($a['label_i18n'] ?? null) : [];
            $t = is_string($labels[$lang] ?? null) ? self::line($labels[$lang]) : '';
            $files[] = [
                'href' => $path,
                'ext' => $m[1],
                'bytes' => max(0, (int) ($a['file_bytes'] ?? 0)),
                'label' => $t !== '' ? $t : $orig,
                'labelLang' => $t !== '' ? $lang : $src,
                'original' => $t !== '' && $t !== $orig ? $orig : null,
            ];
        }
        $stamp = self::line($post['updated_at'] ?? '');
        if ($v['translated'] && $tr !== null) {
            $stamp = max($stamp, self::line($tr['updated_at'] ?? ''));
        }
        $day = substr($stamp, 0, 10);
        return $v + [
            'langs' => $langs,
            'xDefault' => in_array(ERG_DEFAULT_LANG, $langs, true) ? ERG_DEFAULT_LANG : $src,
            'bodyImages' => self::markdownImages($pictures),
            'attachments' => $files,
            'lastmod' => preg_match(self::DATE, $day) === 1 ? $day : '',
        ];
    }

    /** The fields both card() and view() give. */
    private static function base(array $post, ?array $tr, array $pictures, string $lang): array
    {
        if (valid_lang($lang) === '') {
            throw new InvalidArgumentException('unknown page language: ' . $lang);
        }
        $src = self::source($post);
        $raw = self::raw($post);
        $cur = $lang !== $src ? self::current($raw, $tr, $lang, self::FIELDS) : [];
        $own = $lang === $src || self::owns($cur);
        $translated = $own && $lang !== $src;
        // A field comes from the translation only on a translated page, and only while it counts.
        $from = static fn (string $f): bool => $translated && isset($cur[$f]);

        $title = self::line($translated ? $tr['title'] : $raw['title']);
        if ($title === '') {
            $title = (string) ($post['slug'] ?? '');
        }
        $body = self::text($translated ? $tr['body_md'] : $raw['body_md']);
        // A translated page never shows the original's excerpt or description, which would put the source language
        // under the page's lang: an outdated or missing one is derived from the translated body, which counts.
        $excerpt = $from('excerpt') ? self::line($tr['excerpt']) : ($translated ? '' : self::line($raw['excerpt']));
        if ($excerpt === '') {
            $excerpt = self::line(Markdown::newsExcerpt($body));
        }
        $description = $from('description') ? self::line($tr['description']) : ($translated ? '' : self::line($raw['description']));
        if ($description === '') {
            $description = $excerpt !== '' ? $excerpt : $title;
        }
        $altFromTr = $from('cover_alt');
        $machine = false;
        if ($translated) {
            $origins = self::jsonMap($tr['origins'] ?? null);
            foreach (array_keys($cur) as $f) {
                if (($origins[$f] ?? null) === 'machine') {
                    $machine = true;
                    break;
                }
            }
        }
        $stored = self::line($post['post_date'] ?? '');
        $date = preg_match(self::DATE, $stored) === 1 ? $stored : mb_substr($stored, 0, 10, 'UTF-8');
        $cover = (int) ($post['cover_image_id'] ?? 0);
        return [
            'id' => (int) ($post['id'] ?? 0),
            'slug' => (string) ($post['slug'] ?? ''),
            'lang' => $lang,
            'sourceLang' => $src,
            'textLang' => $own ? $lang : $src,
            'own' => $own,
            'translated' => $translated,
            'machine' => $machine,
            'official' => (int) ($post['official'] ?? 0) === 1,
            'title' => $title,
            'excerpt' => $excerpt,
            'description' => $description,
            'coverAlt' => self::line($altFromTr ? $tr['cover_alt'] : $raw['cover_alt']),
            'coverAltLang' => $altFromTr ? $lang : $src,
            'body' => $body,
            'image' => $cover > 0 && isset($pictures[$cover]) ? self::img($pictures[$cover], true) : null,
            'date' => $date,
            'dateText' => Render::date($date, $lang),
            'revision' => (int) ($post['revision'] ?? 1),
        ];
    }

    /** The post's source language; an invalid one counts as English. */
    private static function source(array $post): string
    {
        return valid_lang($post['source_lang'] ?? null) ?: ERG_DEFAULT_LANG;
    }

    /** The post's source fields as stored ('' for NULL): fingerprints are taken of exactly these values. */
    private static function raw(array $post): array
    {
        $raw = [];
        foreach (self::FIELDS as $f) {
            $v = $post[$f] ?? '';
            $raw[$f] = is_scalar($v) ? (string) $v : '';
        }
        return $raw;
    }

    /**
     * The fields of a translation row that count, as [field => true]: translated from the stored source field (the
     * fingerprints match) while that source field is not empty. A row of another language counts for nothing.
     */
    private static function current(array $raw, ?array $tr, string $lang, array $fields): array
    {
        if ($tr === null || (string) ($tr['locale'] ?? $lang) !== $lang) {
            return [];
        }
        $out = [];
        foreach (Catalog::fieldStates($raw, $tr, $fields) as $f => $state) {
            if ($state === 'translated' && trim($raw[$f]) !== '') {
                $out[$f] = true;
            }
        }
        return $out;
    }

    private static function owns(array $current): bool
    {
        return isset($current['title'], $current['body_md']);
    }

    /** Only this post's pictures: a row of another post is dropped. */
    private static function ownImages(array $rowsById, int $postId): array
    {
        return array_filter($rowsById, static fn (mixed $r): bool => is_array($r) && (int) ($r['post_id'] ?? $postId) === $postId);
    }

    /** A slug a post may be published at: the post slug rule, and not a name the site uses itself. */
    private static function publicSlug(string $slug): bool
    {
        return post_slug_ok($slug) && !post_slug_reserved($slug);
    }

    /** A picture size from a column: an int, or a string of up to 9 digits (as Markdown::news reads it); else 0. */
    private static function px(mixed $v): int
    {
        if (is_int($v)) {
            return $v >= 0 && $v <= 999999999 ? $v : 0;
        }
        return is_string($v) && preg_match('~^[0-9]{1,9}$~D', $v) === 1 ? (int) $v : 0;
    }

    /** A JSON object column (origins, label_i18n) as an array; anything else is []. */
    private static function jsonMap(mixed $v): array
    {
        return is_array($v) ? $v : json_decode_array(is_string($v) ? $v : null);
    }

    /**
     * "?,?,…" and the distinct positive ids, for "IN (…)".
     * @return array{0:string,1:int[]}
     */
    private static function idList(array $ids): array
    {
        $ids = array_values(array_unique(array_filter(array_map('intval', $ids), static fn (int $n): bool => $n > 0)));
        return [implode(',', array_fill(0, count($ids), '?')), $ids];
    }

    /** Runs one read. A missing table or column (SQLSTATE 42S02 or 42S22 on MySQL 5.7, 8 and MariaDB) is NewsUnavailable. */
    private static function q(callable $fn): mixed
    {
        try {
            return $fn();
        } catch (PDOException $e) {
            $state = (string) ($e->errorInfo[0] ?? $e->getCode());
            if ($state === '42S02' || $state === '42S22') {
                throw new NewsUnavailable($e->getMessage(), 0, $e);
            }
            throw $e; // anything else, such as a lost connection, is "database down"
        }
    }
}
