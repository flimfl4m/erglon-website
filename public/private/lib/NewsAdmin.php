<?php
// News posts for the admin API, like ProductAdmin for products: raw rows in the post's original
// language, optimistic locking on news_posts.revision, translation states, picture and attachment lists, slug
// redirects, a new original language, permanent delete. Which languages have their own version is News::langs, the
// website's rule, so the admin's dots and filters say what the pages show. Publishing goes through Admin::changed('news').
declare(strict_types=1);

final class NewsAdmin
{
    /** Translatable fields, in this order: columns of news_posts and of news_translations. */
    public const FIELDS = News::FIELDS;
    public const TABLES = ['news_posts', 'news_translations', 'news_images', 'news_attachments', 'news_slug_redirects'];
    public const MAX_IMAGES = 30;
    public const MAX_ATTACHMENTS = 30;
    /** Posts read at a time when many need their translation states (their texts are loaded for the fingerprints). */
    private const CHUNK = 200;

    // ---------- readiness, rows, revisions ----------

    /** The news tables are in this database. A database set up before the news change has none until Apply runs. */
    public static function ready(): bool
    {
        static $ready = null;
        if ($ready === null) {
            $ready = true;
            foreach (self::TABLES as $t) {
                try {
                    db_val("SELECT 1 FROM $t LIMIT 1");
                } catch (PDOException $e) {
                    $ready = false;
                    break;
                }
            }
        }
        return $ready;
    }

    public static function requireReady(): void
    {
        if (!self::ready()) {
            fail('news_not_ready', 503);
        }
    }

    public static function row(int $id): ?array
    {
        return $id > 0 ? db_one('SELECT * FROM news_posts WHERE id = ?', [$id]) : null;
    }

    public static function requireRow(int $id): array
    {
        $r = self::row($id);
        if ($r === null) {
            fail('not_found', 404);
        }
        return $r;
    }

    public static function isPublic(array $row): bool
    {
        return $row['status'] === 'published' && $row['deleted_at'] === null;
    }

    /** The optional expected revision sent by the editor. */
    public static function expected(array $in): ?int
    {
        $v = $in['revision'] ?? null;
        return (is_int($v) || (is_string($v) && ctype_digit($v))) ? (int) $v : null;
    }

    /** Answers 409 when the editor loaded another revision than the stored one (before anything is written). */
    public static function checkRevision(array $row, ?int $expected): void
    {
        if ($expected !== null && $expected !== (int) $row['revision']) {
            fail('conflict', 409, ['revision' => (int) $row['revision']]);
        }
    }

    /** Bump the revision, checking the one the editor loaded when given. @return int|null the new revision, or null on a mismatch */
    public static function tryBump(int $id, int $userId, ?int $expected): ?int
    {
        $params = [$userId, $id];
        $sql = 'UPDATE news_posts SET revision = revision + 1, updated_by = ? WHERE id = ?';
        if ($expected !== null) {
            $sql .= ' AND revision = ?';
            $params[] = $expected;
        }
        if (db_exec($sql, $params) === 0) {
            return null;
        }
        return (int) db_val('SELECT revision FROM news_posts WHERE id = ?', [$id]);
    }

    /** tryBump, answering 409 with the current revision on a mismatch (404 when the post is gone). */
    public static function bump(int $id, int $userId, ?int $expected): int
    {
        $rev = self::tryBump($id, $userId, $expected);
        if ($rev === null) {
            fail('conflict', 409, ['revision' => (int) self::requireRow($id)['revision']]);
        }
        return $rev;
    }

    /** Republish the news pages when the website could show this post (before or after the change). */
    public static function published(bool ...$wasOrIsPublic): ?array
    {
        foreach ($wasOrIsPublic as $p) {
            if ($p) {
                return Admin::changed('news');
            }
        }
        return null;
    }

    // ---------- fields and translation states ----------

    /** The post's original language; an unknown code counts as English, as on the website. */
    public static function sourceLang(array $row): string
    {
        return valid_lang($row['source_lang'] ?? null) ?: ERG_DEFAULT_LANG;
    }

    /** The translatable fields as stored ('' for NULL): translations are checked against exactly these values. */
    public static function source(array $row): array
    {
        $out = [];
        foreach (self::FIELDS as $f) {
            $v = $row[$f] ?? null;
            $out[$f] = is_scalar($v) ? (string) $v : '';
        }
        return $out;
    }

    /**
     * The fields a complete translation has, in FIELDS order: the title always; the text, excerpt and description
     * when the original has them; the cover description when the post has a cover and the original has one.
     */
    public static function applicable(array $row): array
    {
        $src = self::source($row);
        $out = [];
        foreach (self::FIELDS as $f) {
            $has = trim($src[$f]) !== '' && ($f !== 'cover_alt' || ($row['cover_image_id'] ?? null) !== null);
            if ($f === 'title' || $has) {
                $out[] = $f;
            }
        }
        return $out;
    }

    /** The languages a post is translated into: every site language but its original. */
    public static function targets(array $row): array
    {
        return array_values(array_diff(ERG_LANGS, [self::sourceLang($row)]));
    }

    /**
     * One post's translation states, from its row and its translation rows keyed by locale.
     * translations: each language's state in ERG_LANGS order, 'source' for the original; a translation is
     * 'complete' when every applicable field is current and the website shows the language's own version
     * (News::langs), else 'outdated' when a field is out of date, 'partial' when one is current, else 'none'.
     * own: the languages with their own version (News::langs), the original first, then in ERG_LANGS order.
     * @param array<string,array> $trs
     * @return array{translations: array<string,string>, own: string[]}
     */
    public static function summary(array $row, array $trs): array
    {
        $src = self::sourceLang($row);
        $source = self::source($row);
        $fields = self::applicable($row);
        $own = array_values(array_unique(array_merge([$src], News::langs($row, $trs))));
        $states = [];
        foreach (ERG_LANGS as $l) {
            if ($l === $src) {
                $states[$l] = 'source';
                continue;
            }
            $c = array_count_values(Catalog::fieldStates($source, $trs[$l] ?? null, $fields));
            $states[$l] = ($c['translated'] ?? 0) === count($fields) && in_array($l, $own, true) ? 'complete'
                : (($c['outdated'] ?? 0) > 0 ? 'outdated' : (($c['translated'] ?? 0) > 0 ? 'partial' : 'none'));
        }
        return ['translations' => $states, 'own' => $own];
    }

    /**
     * summary() for each of these post rows (they need the FIELDS, source_lang and cover_image_id), keyed by id.
     * One query, without the translations' texts: only whether a field is empty matters there (Catalog::fieldStates
     * counts NULL, '' and '[]' as missing), so a value longer than that comes back as one character.
     * @return array<int, array{translations: array<string,string>, own: string[]}>
     */
    public static function summaries(array $rows): array
    {
        $ids = array_values(array_unique(array_map(static fn (array $r): int => (int) $r['id'], $rows)));
        if (!$ids) {
            return [];
        }
        $cols = implode(', ', array_map(static fn (string $f): string => "CASE WHEN LENGTH($f) > 2 THEN '*' ELSE $f END AS $f", self::FIELDS));
        $in = implode(',', array_fill(0, count($ids), '?'));
        $trs = [];
        foreach (db_all("SELECT post_id, locale, source_hashes, $cols FROM news_translations WHERE post_id IN ($in)", $ids) as $t) {
            $trs[(int) $t['post_id']][(string) $t['locale']] = $t;
        }
        $out = [];
        foreach ($rows as $r) {
            $id = (int) $r['id'];
            $out[$id] = self::summary($r, $trs[$id] ?? []);
        }
        return $out;
    }

    /**
     * summaries() of the posts with these ids, read CHUNK posts at a time so a long list never holds all their
     * texts at once. Keyed by id; a missing id is left out.
     * @param int[] $ids
     */
    public static function summariesFor(array $ids): array
    {
        $out = [];
        foreach (array_chunk(array_values(array_unique(array_map('intval', $ids))), self::CHUNK) as $chunk) {
            $in = implode(',', array_fill(0, count($chunk), '?'));
            $out += self::summaries(db_all("SELECT * FROM news_posts WHERE id IN ($in)", $chunk));
        }
        return $out;
    }

    /**
     * The ids of the pictures a news body shows, in order of first use: its picture lines ![alt](image:N), outside
     * ``` fences. The grammar of Markdown::news: lines trimmed of spaces and tabs, a fence closed by ``` alone.
     * @return int[]
     */
    public static function pictureRefs(string $md): array
    {
        $ids = [];
        $fence = false;
        foreach (explode("\n", (string) preg_replace('~\r\n?~', "\n", $md)) as $line) {
            $t = trim($line, " \t");
            if ($fence) {
                $fence = $t !== '```';
                continue;
            }
            if (preg_match('~^```[^`]*$~D', $t) === 1) {
                $fence = true;
            } elseif (preg_match('~^!\[[^\]\n]*\]\(image:([1-9][0-9]{0,9})\)$~D', $t, $m) === 1) {
                $ids[] = (int) $m[1];
            }
        }
        return array_values(array_unique($ids));
    }

    // ---------- output for the editor ----------

    /** The post's address in each language: the same slug everywhere, English at the root. */
    public static function urls(string $slug): array
    {
        $out = [];
        foreach (ERG_LANGS as $l) {
            $out[$l] = Render::postUrl($l, $slug);
        }
        return $out;
    }

    /**
     * A picture for the editor (NewsImage in src/admin/types.ts): News::img's files, with the first width of at
     * least 480 as the thumbnail src. Pictures from the old website (widths '') are one file, path_base.ext.
     * A row News::img refuses (never one the admin or the import wrote) is shown from its columns as they are.
     * @param string[] $usedIn the languages whose text shows the picture
     */
    public static function imageOut(array $img, array $usedIn = []): array
    {
        $v = News::img($img);
        $base = $v['path_base'] ?? (string) ($img['path_base'] ?? '');
        $ext = $v['ext'] ?? (preg_match('~^[a-z]{3,4}$~D', (string) ($img['ext'] ?? '')) === 1 ? (string) $img['ext'] : 'webp');
        $widths = $v['widths'] ?? Catalog::widths(is_scalar($img['widths'] ?? null) ? (string) $img['widths'] : null);
        $file = static fn (?int $w): string => $base . ($w === null ? '' : '.' . $w) . '.' . $ext;
        $src = $large = $file(null);
        $set = [];
        if ($widths) {
            $large = $file($widths[count($widths) - 1]);
            $src = $large;
            foreach ($widths as $w) {
                if ($w >= 480) {
                    $src = $file($w);
                    break;
                }
            }
            foreach ($widths as $w) {
                $set[] = $file($w) . ' ' . $w . 'w';
            }
        }
        return [
            'id' => (int) $img['id'],
            'path_base' => $base,
            'ext' => $ext,
            'widths' => $widths,
            'width' => (int) $img['width'],
            'height' => (int) $img['height'],
            'src' => $src,
            'srcset' => implode(', ', $set),
            'large' => $large,
            'origin' => (string) $img['origin'],
            'used_in' => $usedIn,
        ];
    }

    /** The post's pictures in their order, each with the languages whose stored text shows it. */
    public static function images(int $postId): array
    {
        $row = self::row($postId);
        return $row === null ? [] : self::imageList($row, News::translations([$postId])[$postId] ?? []);
    }

    /**
     * images() from the post row and its translation rows (keyed by locale). A picture is used in a language when
     * that language's stored text shows it, whatever the state of the translation: the original first, then the
     * translations in ERG_LANGS order.
     */
    private static function imageList(array $row, array $trs): array
    {
        $id = (int) $row['id'];
        $src = self::sourceLang($row);
        $refs = [$src => self::pictureRefs((string) $row['body_md'])];
        foreach (ERG_LANGS as $l) {
            if ($l !== $src && isset($trs[$l])) {
                $refs[$l] = self::pictureRefs((string) ($trs[$l]['body_md'] ?? ''));
            }
        }
        $out = [];
        foreach (News::images([$id])[$id] ?? [] as $img) {
            $used = [];
            foreach ($refs as $l => $ids) {
                if (in_array((int) $img['id'], $ids, true)) {
                    $used[] = $l;
                }
            }
            $out[] = self::imageOut($img, $used);
        }
        return $out;
    }

    /** An attachment for the editor (NewsAttachment in src/admin/types.ts). linked: the original text links to its file. */
    public static function attachmentOut(array $a, string $sourceBody): array
    {
        $path = (string) $a['file_path'];
        return [
            'id' => (int) $a['id'],
            'label' => (string) $a['label'],
            'label_i18n' => (object) json_decode_array(is_string($a['label_i18n'] ?? null) ? $a['label_i18n'] : null),
            'file_path' => $path,
            'ext' => (string) $a['ext'],
            'file_bytes' => $a['file_bytes'] === null ? null : (int) $a['file_bytes'],
            'origin' => (string) $a['origin'],
            'linked' => $path !== '' && str_contains($sourceBody, '(' . $path . ')'),
        ];
    }

    /** The post's attachments in their order. $sourceBody: the original text, to tell which it links to. */
    public static function attachments(int $postId, string $sourceBody): array
    {
        return array_map(static fn (array $a): array => self::attachmentOut($a, $sourceBody), News::attachments([$postId])[$postId] ?? []);
    }

    /** Everything the editor needs for one post (NewsPost in src/admin/types.ts); translations come from translations.php. */
    public static function editorData(int $id): array
    {
        $r = self::requireRow($id);
        $trs = News::translations([$id])[$id] ?? [];
        $images = self::imageList($r, $trs);
        // cover_image_id has no foreign key: an id that is not one of the post's pictures is no cover, as on the website.
        $cover = (int) ($r['cover_image_id'] ?? 0);
        $hasCover = $cover > 0 && in_array($cover, array_column($images, 'id'), true);
        $state = self::summary($r, $trs);
        $src = self::sourceLang($r);
        $urls = self::urls((string) $r['slug']);
        $old = db_all('SELECT old_slug FROM news_slug_redirects WHERE post_id = ? ORDER BY created_at DESC, old_slug', [$id]);
        return [
            'id' => $id,
            'slug' => (string) $r['slug'],
            'status' => (string) $r['status'],
            'trashed' => $r['deleted_at'] !== null,
            'revision' => (int) $r['revision'],
            'published_at' => $r['published_at'],
            'updated_at' => (string) $r['updated_at'],
            'created_at' => (string) $r['created_at'],
            'source_lang' => $src,
            'official' => (int) $r['official'] === 1,
            'post_date' => (string) $r['post_date'],
            'title' => (string) $r['title'],
            'excerpt' => (string) ($r['excerpt'] ?? ''),
            'description' => (string) ($r['description'] ?? ''),
            'body_md' => (string) $r['body_md'],
            'cover_image_id' => $hasCover ? $cover : null,
            'cover_alt' => (string) ($r['cover_alt'] ?? ''),
            'images' => $images,
            'attachments' => self::attachments($id, (string) $r['body_md']),
            'translations' => $state['translations'],
            'own' => $state['own'],
            'urls' => $urls,
            'url' => $urls[$src],
            'old_slugs' => array_map(static fn (array $x): string => (string) $x['old_slug'], $old),
            'slug_reserved' => post_slug_reserved((string) $r['slug']),
        ];
    }

    // ---------- slugs, defaults, counts ----------

    /** Point a published post's retired slug at it; a slug the post takes back is no longer a redirect. */
    public static function slugChanged(int $id, string $old, string $new): void
    {
        db_exec('DELETE FROM news_slug_redirects WHERE old_slug = ? AND post_id = ?', [$new, $id]);
        db_exec(
            'INSERT INTO news_slug_redirects (old_slug, post_id, created_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE post_id = VALUES(post_id)',
            [$old, $id]
        );
    }

    /**
     * The original language a new post starts with: that of the post an editor created last, else the most common
     * one (the posts from the old website give 'bg'), else English.
     */
    public static function defaultSource(): string
    {
        $last = valid_lang(db_val('SELECT source_lang FROM news_posts WHERE created_by IS NOT NULL ORDER BY id DESC LIMIT 1'));
        if ($last !== '') {
            return $last;
        }
        $common = valid_lang(db_val('SELECT source_lang FROM news_posts GROUP BY source_lang ORDER BY COUNT(*) DESC, source_lang LIMIT 1'));
        return $common !== '' ? $common : ERG_DEFAULT_LANG;
    }

    /**
     * For the dashboard: posts on the website, drafts, the Trash, and how many posts on the website lack their own
     * version in at least one language.
     * @return array{published:int,draft:int,trash:int,untranslated:int}
     */
    public static function dashboardCounts(): array
    {
        $c = db_one(
            "SELECT SUM(deleted_at IS NULL AND status = 'published') AS published, SUM(deleted_at IS NULL AND status = 'draft') AS draft,
                    SUM(deleted_at IS NOT NULL) AS trash FROM news_posts"
        ) ?? [];
        $ids = array_map(static fn (array $r): int => (int) $r['id'], db_all("SELECT id FROM news_posts WHERE status = 'published' AND deleted_at IS NULL"));
        $untranslated = 0;
        foreach (self::summariesFor($ids) as $s) {
            if (count($s['own']) < count(ERG_LANGS)) {
                $untranslated++;
            }
        }
        return [
            'published' => (int) ($c['published'] ?? 0),
            'draft' => (int) ($c['draft'] ?? 0),
            'trash' => (int) ($c['trash'] ?? 0),
            'untranslated' => $untranslated,
        ];
    }

    // ---------- the original language ----------

    /**
     * A new original language for the post, inside the caller's transaction; the caller has checked $lang and $mode.
     * relabel: the text is already in $lang and only the label was wrong. The text stays, so the other translations
     * stay current; a translation into $lang is deleted (it must be, $discard says so when it has any text).
     * swap: the complete $lang translation becomes the original and the old original its translation. The other
     * translations turn outdated by their fingerprints until someone checks them against the new original.
     */
    public static function setSource(array $row, string $lang, string $mode, bool $discard, int $userId, int $expected): void
    {
        $id = (int) $row['id'];
        $old = self::sourceLang($row);
        self::checkRevision($row, $expected);
        $tr = db_one('SELECT * FROM news_translations WHERE post_id = ? AND locale = ?', [$id, $lang]);
        if ($mode === 'relabel') {
            if ($tr !== null && !$discard && self::hasText($tr)) {
                fail('translation_exists', 409, ['lang' => $lang]);
            }
            self::bump($id, $userId, $expected);
            db_exec('DELETE FROM news_translations WHERE post_id = ? AND locale = ?', [$id, $lang]);
            db_exec('UPDATE news_posts SET source_lang = ? WHERE id = ?', [$lang, $id]);
            return;
        }

        if ($tr === null || self::summary($row, [$lang => $tr])['translations'][$lang] !== 'complete') {
            fail('translation_incomplete', 409, ['lang' => $lang]);
        }
        self::bump($id, $userId, $expected);
        $applicable = self::applicable($row);
        $new = [];
        foreach (self::FIELDS as $f) {
            $new[$f] = in_array($f, $applicable, true) ? (string) $tr[$f] : '';
        }
        // The old original becomes a translation, current against the new original.
        $was = [];
        $hashes = [];
        $origins = [];
        foreach (self::source($row) as $f => $value) {
            $was[$f] = trim($value) === '' ? null : $value;
            if ($was[$f] !== null) {
                $hashes[$f] = Catalog::fingerprint($f, $new[$f]);
                $origins[$f] = 'manual';
            }
        }
        db_exec(
            'INSERT INTO news_translations (post_id, locale, title, excerpt, description, cover_alt, body_md, source_hashes, origins, updated_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE title = VALUES(title), excerpt = VALUES(excerpt), description = VALUES(description),
               cover_alt = VALUES(cover_alt), body_md = VALUES(body_md), source_hashes = VALUES(source_hashes),
               origins = VALUES(origins), updated_by = VALUES(updated_by)',
            [$id, $old, $was['title'], $was['excerpt'], $was['description'], $was['cover_alt'], $was['body_md'],
             json_store((object) $hashes), json_store((object) $origins), $userId]
        );
        db_exec('DELETE FROM news_translations WHERE post_id = ? AND locale = ?', [$id, $lang]);
        db_exec(
            'UPDATE news_posts SET source_lang = ?, title = ?, excerpt = ?, description = ?, cover_alt = ?, body_md = ? WHERE id = ?',
            [$lang, $new['title'], $new['excerpt'], $new['description'] === '' ? null : $new['description'],
             $new['cover_alt'] === '' ? null : $new['cover_alt'], $new['body_md'], $id]
        );
        // A label translated into $lang becomes the label; the old one is kept as its translation.
        foreach (News::attachments([$id])[$id] ?? [] as $a) {
            $labels = json_decode_array(is_string($a['label_i18n'] ?? null) ? $a['label_i18n'] : null);
            $label = is_string($labels[$lang] ?? null) ? trim($labels[$lang]) : '';
            if ($label === '') {
                continue;
            }
            unset($labels[$lang]);
            $labels[$old] = (string) $a['label'];
            db_exec('UPDATE news_attachments SET label = ?, label_i18n = ? WHERE id = ?', [$label, json_store($labels), (int) $a['id']]);
        }
    }

    /** A translation row with any text in it. */
    private static function hasText(array $tr): bool
    {
        foreach (self::FIELDS as $f) {
            if (($tr[$f] ?? null) !== null && $tr[$f] !== '') {
                return true;
            }
        }
        return false;
    }

    // ---------- permanent delete ----------

    /**
     * Remove the post (its translations, pictures, attachments and old slugs go by cascade) and the uploaded files
     * no row uses any more. Files from the old website (/files/) are never deleted: Uploads deletes uploads only.
     */
    public static function deletePermanently(int $id): void
    {
        $images = News::images([$id])[$id] ?? [];
        $files = News::attachments([$id])[$id] ?? [];
        db_exec('DELETE FROM news_posts WHERE id = ?', [$id]);
        foreach ($images as $img) {
            if ((int) db_val('SELECT COUNT(*) FROM news_images WHERE path_base = ?', [$img['path_base']]) === 0) {
                Uploads::deleteImageFiles($img);
            }
        }
        foreach ($files as $a) {
            if ((int) db_val('SELECT COUNT(*) FROM news_attachments WHERE file_path = ?', [$a['file_path']]) === 0) {
                Uploads::deleteAttachmentFile($a);
            }
        }
        Uploads::pruneNewsFolder($id);
    }
}
