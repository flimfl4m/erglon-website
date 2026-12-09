<?php
// Product reads and writes for the admin API: raw English rows, optimistic locking on
// products.revision, slug redirects, duplicate, permanent delete. Publishing goes through Admin::changed().
declare(strict_types=1);

final class ProductAdmin
{
    public static function row(int $id): ?array
    {
        return $id > 0 ? db_one('SELECT * FROM products WHERE id = ?', [$id]) : null;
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

    /**
     * Bump the revision, checking the one the editor loaded when given. Answers 409 on a mismatch.
     * @return int the new revision
     */
    public static function bump(int $id, int $userId, ?int $expected): int
    {
        $params = [$userId, $id];
        $sql = 'UPDATE products SET revision = revision + 1, updated_by = ? WHERE id = ?';
        if ($expected !== null) {
            $sql .= ' AND revision = ?';
            $params[] = $expected;
        }
        if (db_exec($sql, $params) === 0) {
            $cur = self::requireRow($id);
            fail('conflict', 409, ['revision' => (int) $cur['revision']]);
        }
        return (int) db_val('SELECT revision FROM products WHERE id = ?', [$id]);
    }

    /** The optional expected revision sent by the editor. */
    public static function expected(array $in): ?int
    {
        $v = $in['revision'] ?? null;
        return (is_int($v) || (is_string($v) && ctype_digit($v))) ? (int) $v : null;
    }

    /** Republish when the public site could show this product (before or after the change). */
    public static function published(bool ...$wasOrIsPublic): ?array
    {
        foreach ($wasOrIsPublic as $p) {
            if ($p) {
                return Admin::changed();
            }
        }
        return null;
    }

    /** Fields that have English content (translation completeness counts only these). */
    public static function applicableFields(array $en): array
    {
        $out = [];
        foreach (Catalog::PRODUCT_FIELDS as $f) {
            $v = $en[$f] ?? null;
            if ($f === 'name' || (is_array($v) ? count($v) > 0 : ($v !== null && trim((string) $v) !== ''))) {
                $out[] = $f;
            }
        }
        return $out;
    }

    /** Per product and language: 'complete', 'outdated', 'partial' or 'none'. */
    public static function translationSummary(array $rows): array
    {
        if (!$rows) {
            return [];
        }
        $ids = array_map(static fn ($r) => (int) $r['id'], $rows);
        $in = implode(',', array_fill(0, count($ids), '?'));
        $tr = [];
        foreach (db_all("SELECT * FROM product_translations WHERE product_id IN ($in)", $ids) as $t) {
            $tr[(int) $t['product_id']][(string) $t['locale']] = $t;
        }
        $out = [];
        foreach ($rows as $r) {
            $id = (int) $r['id'];
            $en = Catalog::english($r);
            $fields = self::applicableFields($en);
            foreach (array_slice(ERG_LANGS, 1) as $lang) {
                $states = Catalog::fieldStates($en, $tr[$id][$lang] ?? null, $fields);
                $c = array_count_values($states);
                $out[$id][$lang] = ($c['translated'] ?? 0) === count($fields) ? 'complete'
                    : (($c['outdated'] ?? 0) > 0 ? 'outdated' : (($c['translated'] ?? 0) > 0 ? 'partial' : 'none'));
            }
        }
        return $out;
    }

    public static function imageOut(array $i): array
    {
        $img = Catalog::img($i, 'en', 480);
        return [
            'id' => (int) $i['id'],
            'src' => $img['src'],
            'large' => $img['large'],
            'width' => (int) $i['width'],
            'height' => (int) $i['height'],
            'alt' => (string) $i['alt'],
            'alt_i18n' => (object) json_decode_array($i['alt_i18n'] ?? null),
            'is_primary' => (int) $i['is_primary'] === 1,
            'origin' => (string) $i['origin'],
        ];
    }

    public static function docOut(array $d): array
    {
        return [
            'id' => (int) $d['id'],
            'title' => (string) $d['title'],
            'title_i18n' => (object) json_decode_array($d['title_i18n'] ?? null),
            'kind' => (string) $d['kind'],
            'access' => (string) $d['access'],
            'file_path' => $d['file_path'],
            'file_bytes' => $d['file_bytes'] === null ? null : (int) $d['file_bytes'],
            'origin' => (string) $d['origin'],
        ];
    }

    /** Everything the editor needs for one product (English only; translations come from translations.php). */
    public static function editorData(int $id): array
    {
        $r = self::requireRow($id);
        $related = db_all(
            'SELECT p.id, p.name, p.slug, p.status, p.deleted_at FROM product_related r JOIN products p ON p.id = r.related_id
             WHERE r.product_id = ? ORDER BY r.sort_order, r.related_id',
            [$id]
        );
        $imgs = Catalog::images([$id])[$id] ?? [];
        return [
            'id' => $id,
            'slug' => (string) $r['slug'],
            'status' => (string) $r['status'],
            'trashed' => $r['deleted_at'] !== null,
            'revision' => (int) $r['revision'],
            'published_at' => $r['published_at'],
            'updated_at' => $r['updated_at'],
            'created_at' => $r['created_at'],
            'category_id' => (int) $r['category_id'],
            'name' => (string) $r['name'],
            'sku' => $r['sku'],
            'summary' => (string) $r['summary'],
            'description_md' => $r['description_md'],
            'highlights' => json_decode_array($r['highlights']),
            'specs' => json_decode_array($r['specs']),
            'spec_tables' => json_decode_array($r['spec_tables']),
            'video_url' => $r['video_url'],
            'fov_h' => $r['fov_h'] === null ? null : (float) $r['fov_h'],
            'fov_v' => $r['fov_v'] === null ? null : (float) $r['fov_v'],
            'related' => array_map(static fn ($x) => [
                'id' => (int) $x['id'], 'name' => (string) $x['name'], 'slug' => (string) $x['slug'],
                'public' => $x['status'] === 'published' && $x['deleted_at'] === null,
            ], $related),
            'images' => array_map([self::class, 'imageOut'], $imgs),
            'documents' => array_map([self::class, 'docOut'], Catalog::documents($id)),
            'pinned' => in_array((string) $r['slug'], ProductInput::PINNED, true),
            'url' => '/product/' . $r['slug'] . '/',
        ];
    }

    public static function setRelated(int $id, array $related): void
    {
        db_exec('DELETE FROM product_related WHERE product_id = ?', [$id]);
        foreach (array_values($related) as $i => $rid) {
            db_exec('INSERT INTO product_related (product_id, related_id, sort_order) VALUES (?, ?, ?)', [$id, (int) $rid, $i]);
        }
    }

    /** Point a retired slug at its product; a slug in use by a product is never a redirect. */
    public static function slugChanged(int $id, string $old, string $new): void
    {
        db_exec('DELETE FROM slug_redirects WHERE old_slug = ?', [$new]);
        db_exec(
            'INSERT INTO slug_redirects (old_slug, product_id, created_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE product_id = VALUES(product_id)',
            [$old, $id]
        );
    }

    public static function nextSort(int $categoryId): int
    {
        return (int) db_val('SELECT COALESCE(MAX(sort_order), -1) + 1 FROM products WHERE category_id = ?', [$categoryId]);
    }

    private static function freeSlug(string $base): string
    {
        $reserved = ProductInput::reserved();
        $base = substr($base, 0, 74);
        for ($n = 1; $n < 1000; $n++) {
            $s = $n === 1 ? $base : $base . '-' . $n;
            if (!in_array($s, $reserved, true) && db_val('SELECT id FROM products WHERE slug = ?', [$s]) === null) {
                return $s;
            }
        }
        return $base . '-' . random_hex(3);
    }

    /** A draft copy with its translations, images (files copied), documents and related products. */
    public static function duplicate(int $id, int $userId): int
    {
        $src = self::requireRow($id);
        $imgs = Catalog::images([$id])[$id] ?? [];
        $docs = Catalog::documents($id);
        $newId = db_tx(static function () use ($src, $id, $userId): int {
            $name = mb_substr((string) $src['name'], 0, 182) . ' (copy)';
            $slug = self::freeSlug((string) $src['slug'] . '-copy');
            $newId = db_insert(
                "INSERT INTO products (slug, category_id, status, name, sku, summary, description_md, highlights, specs, spec_tables,
                   video_url, fov_h, fov_v, sort_order, revision, created_by, updated_by, created_at)
                 VALUES (?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, NOW())",
                [$slug, (int) $src['category_id'], $name, $src['sku'], $src['summary'], $src['description_md'], $src['highlights'],
                 $src['specs'], $src['spec_tables'], $src['video_url'], $src['fov_h'], $src['fov_v'], self::nextSort((int) $src['category_id']),
                 $userId, $userId]
            );
            db_exec(
                'INSERT INTO product_translations (product_id, locale, name, summary, description_md, highlights, specs, spec_tables, source_hashes, origins, updated_by)
                 SELECT ?, locale, name, summary, description_md, highlights, specs, spec_tables, source_hashes, origins, ? FROM product_translations WHERE product_id = ?',
                [$newId, $userId, $id]
            );
            db_exec(
                'INSERT INTO product_related (product_id, related_id, sort_order) SELECT ?, related_id, sort_order FROM product_related WHERE product_id = ?',
                [$newId, $id]
            );
            return $newId;
        });
        foreach ($imgs as $img) {
            $c = Uploads::copyImage($img, $newId);
            db_insert(
                'INSERT INTO product_images (product_id, path_base, ext, widths, width, height, alt, alt_i18n, sort_order, is_primary, origin, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())',
                [$newId, $c['path_base'], $c['ext'], $c['widths'], $c['width'], $c['height'], $c['alt'], $c['alt_i18n'], $c['sort_order'], $c['is_primary'], $c['origin']]
            );
        }
        foreach ($docs as $doc) {
            $c = Uploads::copyDoc($doc);
            db_insert(
                'INSERT INTO product_documents (product_id, title, title_i18n, kind, access, file_path, file_bytes, sort_order, origin, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())',
                [$newId, $c['title'], $c['title_i18n'], $c['kind'], $c['access'], $c['file_path'], $c['file_bytes'], $c['sort_order'], $c['origin']]
            );
        }
        return $newId;
    }

    /** Remove the row (cascades) and the uploaded files nothing else uses. */
    public static function deletePermanently(int $id): void
    {
        $imgs = Catalog::images([$id])[$id] ?? [];
        $docs = Catalog::documents($id);
        db_exec('DELETE FROM products WHERE id = ?', [$id]);
        foreach ($imgs as $img) {
            if ((int) db_val('SELECT COUNT(*) FROM product_images WHERE path_base = ?', [$img['path_base']]) === 0) {
                Uploads::deleteImageFiles($img);
            }
        }
        foreach ($docs as $doc) {
            if ($doc['file_path'] !== null && (int) db_val('SELECT COUNT(*) FROM product_documents WHERE file_path = ?', [$doc['file_path']]) === 0) {
                Uploads::deleteDocFile($doc);
            }
        }
        $dir = Publisher::siteRoot() . '/uploads/products/' . $id;
        if (is_dir($dir)) {
            @unlink($dir . '/index.html');
            @rmdir($dir);
        }
    }
}
