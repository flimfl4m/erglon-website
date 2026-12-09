<?php
// The catalogue as the public site sees it: published, non-trashed products, each field resolved for one
// language by the translation rule (a translation counts only while its source fingerprint matches
// the current English field). The admin API reads raw rows itself; this class is read-only.
declare(strict_types=1);

final class Catalog
{
    /** Translatable product fields; JSON-array fields are decoded. */
    public const PRODUCT_FIELDS = ['name', 'summary', 'description_md', 'highlights', 'specs', 'spec_tables'];
    public const JSON_FIELDS = ['highlights', 'specs', 'spec_tables'];
    public const CATEGORY_FIELDS = ['name', 'intro_md', 'more_md'];

    private const US = "\x1f";
    private const RS = "\x1e";
    private const GS = "\x1d";

    // ---------- fingerprints (twin of scripts/lib/fingerprint.mjs) ----------

    private static function norm($s): string
    {
        $s = is_scalar($s) ? (string) $s : '';
        return trim((string) preg_replace('~\r\n?~', "\n", $s), " \t\n\r\0\x0B");
    }

    /** @param mixed $value a string, or the decoded array for highlights/specs/spec_tables */
    public static function flatten(string $field, $value): string
    {
        $value = $value ?? [];
        switch ($field) {
            case 'highlights':
                return implode(self::US, array_map([self::class, 'norm'], is_array($value) ? $value : []));
            case 'specs':
                $groups = [];
                foreach (is_array($value) ? $value : [] as $g) {
                    $rows = [];
                    foreach ((array) ($g['rows'] ?? []) as $r) {
                        $rows[] = self::norm($r['label'] ?? '') . self::US . self::norm($r['value'] ?? '');
                    }
                    $groups[] = self::norm($g['title'] ?? '') . self::RS . implode(self::RS, $rows);
                }
                return implode(self::GS, $groups);
            case 'spec_tables':
                $tables = [];
                foreach (is_array($value) ? $value : [] as $t) {
                    $rows = [];
                    foreach ((array) ($t['rows'] ?? []) as $r) {
                        $rows[] = implode(self::US, array_map([self::class, 'norm'], (array) $r));
                    }
                    $tables[] = self::norm($t['title'] ?? '') . self::RS
                        . implode(self::US, array_map([self::class, 'norm'], (array) ($t['columns'] ?? []))) . self::RS
                        . implode(self::RS, $rows);
                }
                return implode(self::GS, $tables);
            default:
                return self::norm(is_array($value) ? '' : $value);
        }
    }

    /** @param mixed $value */
    public static function fingerprint(string $field, $value): string
    {
        return sha1(self::flatten($field, $value));
    }

    // ---------- resolution ----------

    /** A product row's English values, JSON fields decoded. */
    public static function english(array $row): array
    {
        $en = [];
        foreach (self::PRODUCT_FIELDS as $f) {
            $en[$f] = in_array($f, self::JSON_FIELDS, true) ? json_decode_array($row[$f] ?? null) : ($row[$f] ?? null);
        }
        return $en;
    }

    /**
     * Status of each field of one translation row: 'translated', 'outdated' or 'missing'.
     * @return array<string,string>
     */
    public static function fieldStates(array $english, ?array $tr, array $fields): array
    {
        $hashes = $tr ? json_decode_array($tr['source_hashes'] ?? null) : [];
        $out = [];
        foreach ($fields as $f) {
            $raw = $tr[$f] ?? null;
            if ($raw === null || $raw === '' || $raw === '[]') {
                $out[$f] = 'missing';
                continue;
            }
            $out[$f] = (($hashes[$f] ?? '') === self::fingerprint($f, $english[$f] ?? null)) ? 'translated' : 'outdated';
        }
        return $out;
    }

    /** English values with every current translation applied. */
    public static function resolve(array $english, ?array $tr, array $fields, array $jsonFields = []): array
    {
        if ($tr === null) {
            return $english;
        }
        $out = $english;
        foreach (self::fieldStates($english, $tr, $fields) as $f => $state) {
            if ($state === 'translated') {
                $out[$f] = in_array($f, $jsonFields, true) ? json_decode_array($tr[$f]) : $tr[$f];
            }
        }
        // A translated spec or table must keep the English shape, or it falls back as a whole.
        foreach (['specs', 'spec_tables'] as $f) {
            if (isset($out[$f]) && $out[$f] !== $english[$f] && !self::sameShape($f, $english[$f] ?? [], $out[$f])) {
                $out[$f] = $english[$f];
            }
        }
        return $out;
    }

    private static function sameShape(string $field, $en, $tr): bool
    {
        if (!is_array($en) || !is_array($tr) || count($en) !== count($tr)) {
            return false;
        }
        foreach ($en as $i => $g) {
            $t = $tr[$i] ?? null;
            if (!is_array($t)) {
                return false;
            }
            if ($field === 'specs' && count((array) ($g['rows'] ?? [])) !== count((array) ($t['rows'] ?? []))) {
                return false;
            }
            if ($field === 'spec_tables' && (count((array) ($g['columns'] ?? [])) !== count((array) ($t['columns'] ?? []))
                || count((array) ($g['rows'] ?? [])) !== count((array) ($t['rows'] ?? [])))) {
                return false;
            }
        }
        return true;
    }

    // ---------- reads ----------

    /** Visible categories, in order, resolved for $lang. */
    public static function categories(string $lang, bool $visibleOnly = true): array
    {
        $rows = db_all('SELECT * FROM categories' . ($visibleOnly ? ' WHERE is_visible = 1' : '') . ' ORDER BY sort_order, id');
        $tr = [];
        if ($lang !== ERG_DEFAULT_LANG && $rows) {
            foreach (db_all('SELECT * FROM category_translations WHERE locale = ?', [$lang]) as $t) {
                $tr[(int) $t['category_id']] = $t;
            }
        }
        $out = [];
        foreach ($rows as $c) {
            $en = ['name' => $c['name'], 'intro_md' => $c['intro_md'], 'more_md' => $c['more_md']];
            $r = self::resolve($en, $tr[(int) $c['id']] ?? null, self::CATEGORY_FIELDS);
            $out[] = [
                'id' => (int) $c['id'],
                'slug' => (string) $c['slug'],
                'name' => (string) $r['name'],
                'intro_md' => $r['intro_md'],
                'more_md' => $r['more_md'],
                'note_path' => $c['note_path'] !== null && $c['note_path'] !== '' ? (string) $c['note_path'] : null,
                'visible' => (int) $c['is_visible'] === 1,
            ];
        }
        return $out;
    }

    /** One category by id (any visibility), resolved. */
    public static function category(int $id, string $lang): ?array
    {
        foreach (self::categories($lang, false) as $c) {
            if ($c['id'] === $id) {
                return $c;
            }
        }
        return null;
    }

    /** Published, non-trashed product rows, in catalogue order (category order, then product order). */
    public static function publishedRows(): array
    {
        return db_all(
            "SELECT p.* FROM products p JOIN categories c ON c.id = p.category_id
             WHERE p.status = 'published' AND p.deleted_at IS NULL
             ORDER BY c.sort_order, c.id, p.sort_order, p.id"
        );
    }

    public static function publishedRowBySlug(string $slug): ?array
    {
        return db_one("SELECT * FROM products WHERE slug = ? AND status = 'published' AND deleted_at IS NULL", [$slug]);
    }

    /** The slug a retired slug now points to, if that product is public. */
    public static function redirectFor(string $oldSlug): ?string
    {
        $v = db_val(
            "SELECT p.slug FROM slug_redirects r JOIN products p ON p.id = r.product_id
             WHERE r.old_slug = ? AND p.status = 'published' AND p.deleted_at IS NULL",
            [$oldSlug]
        );
        return $v === null ? null : (string) $v;
    }

    /** Translation rows for these products in one language, keyed by product id. */
    public static function translations(array $ids, string $lang): array
    {
        if (!$ids || $lang === ERG_DEFAULT_LANG) {
            return [];
        }
        $in = implode(',', array_fill(0, count($ids), '?'));
        $out = [];
        foreach (db_all("SELECT * FROM product_translations WHERE locale = ? AND product_id IN ($in)", array_merge([$lang], $ids)) as $t) {
            $out[(int) $t['product_id']] = $t;
        }
        return $out;
    }

    /** Images per product id, primary first. */
    public static function images(array $ids): array
    {
        if (!$ids) {
            return [];
        }
        $in = implode(',', array_fill(0, count($ids), '?'));
        $out = [];
        foreach (db_all("SELECT * FROM product_images WHERE product_id IN ($in) ORDER BY product_id, is_primary DESC, sort_order, id", $ids) as $r) {
            $out[(int) $r['product_id']][] = $r;
        }
        return $out;
    }

    public static function documents(int $productId): array
    {
        return db_all('SELECT * FROM product_documents WHERE product_id = ? ORDER BY sort_order, id', [$productId]);
    }

    /** Site-wide documents (product_id NULL), e.g. the component catalogue PDF. */
    public static function siteDocuments(): array
    {
        return db_all('SELECT * FROM product_documents WHERE product_id IS NULL ORDER BY sort_order, id');
    }

    /** Ids of public related products, in order. */
    public static function relatedIds(int $productId): array
    {
        $rows = db_all(
            "SELECT r.related_id FROM product_related r JOIN products p ON p.id = r.related_id
             WHERE r.product_id = ? AND p.status = 'published' AND p.deleted_at IS NULL
             ORDER BY r.sort_order, r.related_id",
            [$productId]
        );
        return array_map(static fn ($r) => (int) $r['related_id'], $rows);
    }

    // ---------- shaping ----------

    /** Image widths from the column (JSON array, or a comma list in old rows). @return int[] */
    public static function widths(?string $raw): array
    {
        $w = json_decode_array($raw);
        if (!$w && $raw !== null && $raw !== '') {
            $w = explode(',', $raw);
        }
        $w = array_values(array_unique(array_filter(array_map('intval', $w), static fn ($n) => $n > 0)));
        sort($w);
        return $w;
    }

    /** An image row -> the Img shape the front end uses ({src, srcset, alt, w, h}) plus the largest file. */
    public static function img(array $row, string $lang, int $prefer = 960): array
    {
        $widths = self::widths($row['widths'] ?? null) ?: [(int) $row['width']];
        $base = (string) $row['path_base'];
        $ext = preg_match('/^[a-z]{3,4}$/', (string) $row['ext']) === 1 ? (string) $row['ext'] : 'webp';
        $src = $widths[count($widths) - 1];
        foreach ($widths as $w) {
            if ($w >= $prefer) {
                $src = $w;
                break;
            }
        }
        $set = [];
        foreach ($widths as $w) {
            $set[] = $base . '.' . $w . '.' . $ext . ' ' . $w . 'w';
        }
        $alts = json_decode_array($row['alt_i18n'] ?? null);
        $alt = ($lang !== ERG_DEFAULT_LANG && is_string($alts[$lang] ?? null) && $alts[$lang] !== '') ? $alts[$lang] : (string) $row['alt'];
        return [
            'src' => $base . '.' . $src . '.' . $ext,
            'srcset' => implode(', ', $set),
            'alt' => $alt,
            'w' => (int) $row['width'],
            'h' => (int) $row['height'],
            'large' => $base . '.' . $widths[count($widths) - 1] . '.' . $ext,
            'og' => $base . '.og.jpg',
        ];
    }

    public static function docTitle(array $doc, string $lang): string
    {
        $t = json_decode_array($doc['title_i18n'] ?? null);
        return ($lang !== ERG_DEFAULT_LANG && is_string($t[$lang] ?? null) && $t[$lang] !== '') ? $t[$lang] : (string) $doc['title'];
    }

    /**
     * Products ready to render for one language: resolved fields, category, primary image.
     * @param array $rows product rows
     * @return array<int,array> keyed by id, in the rows' order
     */
    public static function shape(array $rows, string $lang, ?array $categoriesById = null): array
    {
        if (!$rows) {
            return [];
        }
        $ids = array_map(static fn ($r) => (int) $r['id'], $rows);
        $tr = self::translations($ids, $lang);
        $imgs = self::images($ids);
        if ($categoriesById === null) {
            $categoriesById = [];
            foreach (self::categories($lang, false) as $c) {
                $categoriesById[$c['id']] = $c;
            }
        }
        $out = [];
        foreach ($rows as $r) {
            $id = (int) $r['id'];
            $v = self::resolve(self::english($r), $tr[$id] ?? null, self::PRODUCT_FIELDS, self::JSON_FIELDS);
            $cat = $categoriesById[(int) $r['category_id']] ?? ['slug' => '', 'name' => '', 'id' => 0];
            $images = array_map(static fn ($i) => self::img($i, $lang), $imgs[$id] ?? []);
            $out[$id] = [
                'id' => $id,
                'slug' => (string) $r['slug'],
                'name' => (string) $v['name'],
                'sku' => $r['sku'] !== null && $r['sku'] !== '' ? (string) $r['sku'] : null,
                'summary' => (string) $v['summary'],
                'description_md' => $v['description_md'],
                'highlights' => array_values(array_filter(array_map('strval', (array) $v['highlights']), static fn ($h) => $h !== '')),
                'specs' => (array) $v['specs'],
                'tables' => (array) $v['spec_tables'],
                'video_url' => $r['video_url'] !== null && $r['video_url'] !== '' ? (string) $r['video_url'] : null,
                'fov' => ($r['fov_h'] !== null && $r['fov_v'] !== null) ? ['h' => (float) $r['fov_h'], 'v' => (float) $r['fov_v']] : null,
                'category' => ['id' => (int) ($cat['id'] ?? 0), 'slug' => (string) $cat['slug'], 'name' => (string) $cat['name']],
                'images' => $images,
                'image' => $images[0] ?? null,
                'revision' => (int) $r['revision'],
                'updated_at' => (string) $r['updated_at'],
            ];
        }
        return $out;
    }

    /** The current catalogue revision (bumped on every product or category change). */
    public static function revision(): int
    {
        return (int) (setting('catalog_revision', '1') ?? '1');
    }
}
