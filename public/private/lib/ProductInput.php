<?php
// Validation of the product editor's English fields. Mirrors scripts/lib/catalog-schema.mjs.
declare(strict_types=1);

final class ProductInput
{
    public const PINNED = ['truvision-640-pro', 'truvision-1280-pro-max', 'erg-1045'];

    private static function str($v, int $max): string
    {
        if (!is_string($v) && !is_int($v) && !is_float($v)) {
            return '';
        }
        $s = trim(str_replace(["\0", "\r\n", "\r"], ['', "\n", "\n"], (string) $v));
        return mb_check_encoding($s, 'UTF-8') ? $s : mb_convert_encoding($s, 'UTF-8', 'UTF-8');
    }

    /** Slugs PHP may not publish under (legacy stubs from the build, the template's own path). */
    public static function reserved(): array
    {
        return array_merge(['x-template'], array_map('strval', (array) (Publisher::build()['reserved'] ?? [])));
    }

    /** The slug made from a product or category name, at most 80 characters: the same as slugify in editor/draft.ts. */
    public static function slugify(string $s): string
    {
        return Slug::make($s, 80);
    }

    /**
     * @return array{0:array,1:array} [clean values for the products table + related ids, errors]
     */
    public static function validate(array $in, int $selfId = 0): array
    {
        $e = [];
        $c = [];
        $c['name'] = self::str($in['name'] ?? '', 191);
        if ($c['name'] === '') {
            $e['name'] = 'required';
        } elseif (mb_strlen($c['name']) > 190) {
            $e['name'] = 'too_long';
        }
        $slug = strtolower(self::str($in['slug'] ?? '', 100));
        if ($slug === '' && $c['name'] !== '') {
            $slug = self::slugify($c['name']);
        }
        if (!slug_ok($slug)) {
            $e['slug'] = $slug === '' ? 'required' : 'invalid_slug';
        } elseif (in_array($slug, self::reserved(), true)) {
            $e['slug'] = 'reserved';
        } elseif (db_val('SELECT id FROM products WHERE slug = ? AND id <> ?', [$slug, $selfId]) !== null) {
            $e['slug'] = 'slug_taken';
        }
        $c['slug'] = $slug;
        $cat = Admin::id($in, 'category_id');
        if ($cat === 0 || db_val('SELECT id FROM categories WHERE id = ?', [$cat]) === null) {
            $e['category_id'] = 'required';
        }
        $c['category_id'] = $cat;
        $sku = self::str($in['sku'] ?? '', 101);
        if (mb_strlen($sku) > 100) {
            $e['sku'] = 'too_long';
        }
        $c['sku'] = $sku === '' ? null : $sku;
        $c['summary'] = self::str($in['summary'] ?? '', 260);
        if ($c['summary'] === '') {
            $e['summary'] = 'required';
        } elseif (mb_strlen($c['summary']) > 200) {
            $e['summary'] = 'too_long';
        }
        $desc = self::str($in['description_md'] ?? '', 20001);
        if (mb_strlen($desc) > 20000) {
            $e['description_md'] = 'too_long';
        }
        $c['description_md'] = $desc === '' ? null : $desc;

        $hl = [];
        foreach (is_array($in['highlights'] ?? null) ? $in['highlights'] : [] as $h) {
            $h = self::str($h, 81);
            if ($h === '') {
                continue;
            }
            if (mb_strlen($h) > 80) {
                $e['highlights'] = 'too_long';
            }
            $hl[] = $h;
        }
        if (count($hl) > 6) {
            $e['highlights'] = 'too_many';
        }
        $c['highlights'] = json_store(array_slice($hl, 0, 6));

        $specs = [];
        $rawSpecs = is_array($in['specs'] ?? null) ? $in['specs'] : [];
        if (count($rawSpecs) > 12) {
            $e['specs'] = 'too_many';
        }
        foreach (array_slice($rawSpecs, 0, 12) as $gi => $g) {
            $title = self::str($g['title'] ?? '', 121);
            $rows = [];
            foreach (array_slice(is_array($g['rows'] ?? null) ? $g['rows'] : [], 0, 60) as $r) {
                $label = self::str($r['label'] ?? '', 161);
                $value = self::str($r['value'] ?? '', 601);
                if ($label === '' && $value === '') {
                    continue;
                }
                if ($label === '' || $value === '') {
                    $e["specs.$gi"] = 'row_incomplete';
                }
                if (mb_strlen($label) > 160 || mb_strlen($value) > 600) {
                    $e["specs.$gi"] = 'too_long';
                }
                $rows[] = ['label' => $label, 'value' => $value];
            }
            if ($title === '' && !$rows) {
                continue;
            }
            if ($title === '') {
                $e["specs.$gi"] = 'title_required';
            }
            if (!$rows) {
                $e["specs.$gi"] = 'rows_required';
            }
            $specs[] = ['title' => $title, 'rows' => $rows];
        }
        $c['specs'] = json_store($specs);

        $tables = [];
        $rawTables = is_array($in['spec_tables'] ?? null) ? $in['spec_tables'] : [];
        if (count($rawTables) > 8) {
            $e['spec_tables'] = 'too_many';
        }
        foreach (array_slice($rawTables, 0, 8) as $ti => $t) {
            $title = self::str($t['title'] ?? '', 161);
            $cols = array_map(static fn ($x) => self::str($x, 161), array_slice(is_array($t['columns'] ?? null) ? $t['columns'] : [], 0, 12));
            $rows = [];
            foreach (array_slice(is_array($t['rows'] ?? null) ? $t['rows'] : [], 0, 80) as $r) {
                $cells = array_map(static fn ($x) => self::str($x, 301), array_slice(is_array($r) ? $r : [], 0, 12));
                $cells = array_pad($cells, count($cols), '');
                if (implode('', $cells) === '') {
                    continue;
                }
                $rows[] = array_slice($cells, 0, count($cols));
            }
            if ($title === '' && !$rows) {
                continue;
            }
            if ($title === '') {
                $e["spec_tables.$ti"] = 'title_required';
            }
            if (count($cols) < 2) {
                $e["spec_tables.$ti"] = 'columns_required';
            }
            if (!$rows) {
                $e["spec_tables.$ti"] = 'rows_required';
            }
            $tables[] = ['title' => $title, 'columns' => $cols, 'rows' => $rows];
        }
        $c['spec_tables'] = json_store($tables);

        $video = self::str($in['video_url'] ?? '', 301);
        if ($video !== '' && Render::videoEmbed($video) === null) {
            $e['video_url'] = 'invalid_video';
        }
        $c['video_url'] = $video === '' ? null : $video;

        $fh = $in['fov_h'] ?? null;
        $fv = $in['fov_v'] ?? null;
        $fh = ($fh === null || $fh === '') ? null : (is_numeric($fh) ? (float) $fh : -1.0);
        $fv = ($fv === null || $fv === '') ? null : (is_numeric($fv) ? (float) $fv : -1.0);
        if (($fh === null) !== ($fv === null)) {
            $e['fov'] = 'both_or_neither';
        } elseif ($fh !== null && ($fh <= 0 || $fh > 360 || $fv <= 0 || $fv > 360)) {
            $e['fov'] = 'invalid_number';
        }
        $c['fov_h'] = $fh;
        $c['fov_v'] = $fv;

        $related = [];
        foreach (is_array($in['related'] ?? null) ? $in['related'] : [] as $r) {
            $rid = is_int($r) ? $r : (is_string($r) && ctype_digit($r) ? (int) $r : 0);
            if ($rid > 0 && $rid !== $selfId && !in_array($rid, $related, true)) {
                $related[] = $rid;
            }
        }
        if (count($related) > 4) {
            $e['related'] = 'too_many';
        }
        if ($related) {
            $in_ = implode(',', array_fill(0, count($related), '?'));
            if ((int) db_val("SELECT COUNT(*) FROM products WHERE id IN ($in_)", $related) !== count($related)) {
                $e['related'] = 'not_found';
            }
        }
        return [['fields' => $c, 'related' => array_slice($related, 0, 4)], $e];
    }
}
