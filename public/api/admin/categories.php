<?php
// GET                      every category with product counts and translation states
// POST action=create {name, slug?, intro_md, more_md, note_path} | save {id, name, intro_md, more_md, note_path, visible}
//      | reorder {ids} | delete {id} (only when no product, trashed ones included, uses it)
// A category's slug is fixed once created: the header menu and old links point at /products/#<slug>.
declare(strict_types=1);
require dirname(__DIR__) . '/bootstrap.php';
Admin::start();
$u = Admin::user();
$uid = (int) $u['id'];

function cat_fields(array $in): array
{
    $e = [];
    $name = field($in, 'name', 191);
    if ($name === '') {
        $e['name'] = 'required';
    } elseif (mb_strlen($name) > 190) {
        $e['name'] = 'too_long';
    }
    $intro = trim(str_replace("\r\n", "\n", is_string($in['intro_md'] ?? null) ? $in['intro_md'] : ''));
    $more = trim(str_replace("\r\n", "\n", is_string($in['more_md'] ?? null) ? $in['more_md'] : ''));
    if (mb_strlen($intro) > 6000) {
        $e['intro_md'] = 'too_long';
    }
    if (mb_strlen($more) > 8000) {
        $e['more_md'] = 'too_long';
    }
    $note = field($in, 'note_path', 191);
    if ($note !== '' && preg_match('~^/[a-z0-9-]+/$~', $note) !== 1) {
        $e['note_path'] = 'invalid';
    }
    return [['name' => $name, 'intro_md' => $intro === '' ? null : $intro, 'more_md' => $more === '' ? null : $more, 'note_path' => $note === '' ? null : $note], $e];
}

if (!Admin::isPost()) {
    $rows = db_all('SELECT * FROM categories ORDER BY sort_order, id');
    $counts = [];
    foreach (db_all("SELECT category_id, SUM(deleted_at IS NULL AND status = 'published') AS published, SUM(deleted_at IS NULL AND status = 'draft') AS draft, SUM(deleted_at IS NOT NULL) AS trash FROM products GROUP BY category_id") as $r) {
        $counts[(int) $r['category_id']] = ['published' => (int) $r['published'], 'draft' => (int) $r['draft'], 'trash' => (int) $r['trash']];
    }
    $tr = [];
    foreach (db_all('SELECT * FROM category_translations') as $t) {
        $tr[(int) $t['category_id']][(string) $t['locale']] = $t;
    }
    $items = [];
    foreach ($rows as $c) {
        $id = (int) $c['id'];
        $en = ['name' => $c['name'], 'intro_md' => $c['intro_md'], 'more_md' => $c['more_md']];
        $fields = array_values(array_filter(Catalog::CATEGORY_FIELDS, static fn ($f) => $f === 'name' || trim((string) ($en[$f] ?? '')) !== ''));
        $states = [];
        foreach (array_slice(ERG_LANGS, 1) as $l) {
            $s = array_count_values(Catalog::fieldStates($en, $tr[$id][$l] ?? null, $fields));
            $states[$l] = ($s['translated'] ?? 0) === count($fields) ? 'complete' : (($s['outdated'] ?? 0) > 0 ? 'outdated' : (($s['translated'] ?? 0) > 0 ? 'partial' : 'none'));
        }
        $items[] = [
            'id' => $id,
            'slug' => (string) $c['slug'],
            'name' => (string) $c['name'],
            'intro_md' => $c['intro_md'],
            'more_md' => $c['more_md'],
            'note_path' => $c['note_path'],
            'visible' => (int) $c['is_visible'] === 1,
            'counts' => $counts[$id] ?? ['published' => 0, 'draft' => 0, 'trash' => 0],
            'translations' => $states,
        ];
    }
    json_out(['ok' => true, 'items' => $items]);
}

$in = Admin::post($u);
$id = Admin::id($in);
switch (Admin::action($in)) {
    case 'create': {
        [$f, $e] = cat_fields($in);
        $slug = strtolower(field($in, 'slug', 100));
        if ($slug === '') {
            $slug = ProductInput::slugify($f['name']);
        }
        if (!slug_ok($slug)) {
            $e['slug'] = 'invalid_slug';
        } elseif (db_val('SELECT id FROM categories WHERE slug = ?', [$slug]) !== null) {
            $e['slug'] = 'slug_taken';
        }
        if ($e) {
            json_out(['ok' => false, 'errors' => $e], 422);
        }
        $newId = db_insert(
            'INSERT INTO categories (slug, name, intro_md, more_md, note_path, sort_order, is_visible, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, NOW())',
            [$slug, $f['name'], $f['intro_md'], $f['more_md'], $f['note_path'], (int) db_val('SELECT COALESCE(MAX(sort_order), -1) + 1 FROM categories')]
        );
        Audit::log($uid, 'create', 'category', $newId, ['name' => $f['name'], 'slug' => $slug]);
        // An empty category isn't shown publicly, so nothing to republish yet.
        json_out(['ok' => true, 'id' => $newId]);
    }
    case 'save': {
        $row = db_one('SELECT * FROM categories WHERE id = ?', [$id]);
        if ($row === null) {
            fail('not_found', 404);
        }
        [$f, $e] = cat_fields($in);
        if ($e) {
            json_out(['ok' => false, 'errors' => $e], 422);
        }
        $visible = !array_key_exists('visible', $in) ? (int) $row['is_visible'] : (($in['visible'] === true || $in['visible'] === '1' || $in['visible'] === 1) ? 1 : 0);
        db_exec(
            'UPDATE categories SET name = ?, intro_md = ?, more_md = ?, note_path = ?, is_visible = ?, revision = revision + 1 WHERE id = ?',
            [$f['name'], $f['intro_md'], $f['more_md'], $f['note_path'], $visible, $id]
        );
        Audit::log($uid, 'update', 'category', $id, ['visible' => $visible === 1]);
        json_out(['ok' => true, 'publish' => Admin::changed()]);
    }
    case 'reorder': {
        $ids = array_values(array_map('intval', is_array($in['ids'] ?? null) ? $in['ids'] : []));
        $all = array_map(static fn ($r) => (int) $r['id'], db_all('SELECT id FROM categories'));
        sort($all);
        $check = $ids;
        sort($check);
        if ($check !== $all) {
            fail('invalid', 400);
        }
        db_tx(static function () use ($ids): void {
            foreach ($ids as $i => $cid) {
                db_exec('UPDATE categories SET sort_order = ? WHERE id = ?', [$i, $cid]);
            }
        });
        Audit::log($uid, 'reorder', 'category', null, ['ids' => $ids]);
        json_out(['ok' => true, 'publish' => Admin::changed()]);
    }
    case 'delete': {
        $row = db_one('SELECT * FROM categories WHERE id = ?', [$id]);
        if ($row === null) {
            fail('not_found', 404);
        }
        if ((int) db_val('SELECT COUNT(*) FROM products WHERE category_id = ?', [$id]) > 0) {
            fail('category_not_empty', 409);
        }
        db_exec('DELETE FROM categories WHERE id = ?', [$id]);
        Audit::log($uid, 'delete', 'category', $id, ['name' => $row['name'], 'slug' => $row['slug']]);
        json_out(['ok' => true, 'publish' => Admin::changed()]);
    }
    default:
        fail('bad_action', 400);
}
