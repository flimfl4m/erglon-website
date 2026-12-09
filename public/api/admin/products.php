<?php
// GET ?id=N                         the editor's data for one product
// GET ?q=&category=&status=&page=   the list (status: all | published | draft | trash)
// GET ?options=1                    every product's id and name, for the related-products picker
// POST action=create | save | publish | unpublish | trash | restore | delete (owner) | duplicate | reorder
declare(strict_types=1);
require dirname(__DIR__) . '/bootstrap.php';
Admin::start();
$u = Admin::user();

if (!Admin::isPost()) {
    if (isset($_GET['id'])) {
        $id = Admin::intQuery('id', 0, 0, PHP_INT_MAX);
        json_out(['ok' => true, 'product' => ProductAdmin::editorData($id)]);
    }
    if (isset($_GET['options'])) {
        $rows = db_all('SELECT id, name, slug, status FROM products WHERE deleted_at IS NULL ORDER BY name');
        json_out(['ok' => true, 'items' => array_map(static fn ($r) => ['id' => (int) $r['id'], 'name' => (string) $r['name'], 'slug' => (string) $r['slug'], 'status' => (string) $r['status']], $rows)]);
    }
    [$page, $per, $offset] = Admin::paging(50);
    $where = [];
    $params = [];
    $status = (string) ($_GET['status'] ?? 'all');
    if ($status === 'trash') {
        $where[] = 'p.deleted_at IS NOT NULL';
    } else {
        $where[] = 'p.deleted_at IS NULL';
        if ($status === 'published' || $status === 'draft') {
            $where[] = 'p.status = ?';
            $params[] = $status;
        }
    }
    $cat = Admin::intQuery('category', 0, 0, PHP_INT_MAX);
    if ($cat > 0) {
        $where[] = 'p.category_id = ?';
        $params[] = $cat;
    }
    $q = trim(mb_substr((string) ($_GET['q'] ?? ''), 0, 100));
    if ($q !== '') {
        $where[] = '(p.name LIKE ? OR p.slug LIKE ? OR p.sku LIKE ?)';
        $like = Admin::like($q);
        array_push($params, $like, $like, $like);
    }
    $sqlWhere = ' WHERE ' . implode(' AND ', $where);
    $total = (int) db_val('SELECT COUNT(*) FROM products p' . $sqlWhere, $params);
    $order = $status === 'trash' ? 'p.deleted_at DESC' : 'c.sort_order, c.id, p.sort_order, p.id';
    $rows = db_all(
        'SELECT p.*, c.name AS category_name FROM products p JOIN categories c ON c.id = p.category_id' . $sqlWhere
        . ' ORDER BY ' . $order . ' LIMIT ' . $per . ' OFFSET ' . $offset,
        $params
    );
    $imgs = Catalog::images(array_map(static fn ($r) => (int) $r['id'], $rows));
    $tr = ProductAdmin::translationSummary($rows);
    $items = [];
    foreach ($rows as $r) {
        $id = (int) $r['id'];
        $first = $imgs[$id][0] ?? null;
        $items[] = [
            'id' => $id,
            'slug' => (string) $r['slug'],
            'name' => (string) $r['name'],
            'sku' => $r['sku'],
            'status' => (string) $r['status'],
            'trashed' => $r['deleted_at'] !== null,
            'deleted_at' => $r['deleted_at'],
            'category' => ['id' => (int) $r['category_id'], 'name' => (string) $r['category_name']],
            'sort_order' => (int) $r['sort_order'],
            'updated_at' => (string) $r['updated_at'],
            'thumb' => $first ? Catalog::img($first, 'en', 480)['src'] : null,
            'translations' => $tr[$id] ?? (object) [],
            'pinned' => in_array((string) $r['slug'], ProductInput::PINNED, true),
        ];
    }
    $counts = db_one(
        "SELECT SUM(deleted_at IS NULL AND status = 'published') AS published, SUM(deleted_at IS NULL AND status = 'draft') AS draft,
                SUM(deleted_at IS NOT NULL) AS trash FROM products"
    ) ?? [];
    json_out([
        'ok' => true,
        'items' => $items,
        'total' => $total,
        'page' => $page,
        'per' => $per,
        'counts' => array_map('intval', $counts),
    ]);
}

$in = Admin::post($u);
$action = Admin::action($in);
$id = Admin::id($in);
$uid = (int) $u['id'];

switch ($action) {
    case 'create': {
        [$v, $errors] = ProductInput::validate($in);
        if ($errors) {
            json_out(['ok' => false, 'errors' => $errors], 422);
        }
        $f = $v['fields'];
        $newId = db_tx(static function () use ($f, $v, $uid): int {
            $id = db_insert(
                "INSERT INTO products (slug, category_id, status, name, sku, summary, description_md, highlights, specs, spec_tables,
                   video_url, fov_h, fov_v, sort_order, revision, created_by, updated_by, created_at)
                 VALUES (?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, NOW())",
                [$f['slug'], $f['category_id'], $f['name'], $f['sku'], $f['summary'], $f['description_md'], $f['highlights'], $f['specs'],
                 $f['spec_tables'], $f['video_url'], $f['fov_h'], $f['fov_v'], ProductAdmin::nextSort($f['category_id']), $uid, $uid]
            );
            ProductAdmin::setRelated($id, $v['related']);
            db_exec('DELETE FROM slug_redirects WHERE old_slug = ?', [$f['slug']]);
            return $id;
        });
        Audit::log($uid, 'create', 'product', $newId, ['name' => $f['name'], 'slug' => $f['slug']]);
        json_out(['ok' => true, 'id' => $newId, 'product' => ProductAdmin::editorData($newId)]);
    }

    case 'save': {
        $row = ProductAdmin::requireRow($id);
        if ($row['deleted_at'] !== null) {
            fail('trashed', 409);
        }
        [$v, $errors] = ProductInput::validate($in, $id);
        if ($errors) {
            json_out(['ok' => false, 'errors' => $errors], 422);
        }
        $expected = ProductAdmin::expected($in);
        if ($expected === null) {
            fail('revision_required', 400);
        }
        $f = $v['fields'];
        $sortChange = (int) $f['category_id'] !== (int) $row['category_id'];
        db_tx(static function () use ($f, $v, $id, $uid, $expected, $row, $sortChange): void {
            $n = db_exec(
                'UPDATE products SET slug = ?, category_id = ?, name = ?, sku = ?, summary = ?, description_md = ?, highlights = ?, specs = ?,
                   spec_tables = ?, video_url = ?, fov_h = ?, fov_v = ?, sort_order = ?, revision = revision + 1, updated_by = ?
                 WHERE id = ? AND revision = ? AND deleted_at IS NULL',
                [$f['slug'], $f['category_id'], $f['name'], $f['sku'], $f['summary'], $f['description_md'], $f['highlights'], $f['specs'],
                 $f['spec_tables'], $f['video_url'], $f['fov_h'], $f['fov_v'],
                 $sortChange ? ProductAdmin::nextSort($f['category_id']) : (int) $row['sort_order'], $uid, $id, $expected]
            );
            if ($n === 0) {
                fail('conflict', 409, ['revision' => (int) db_val('SELECT revision FROM products WHERE id = ?', [$id])]);
            }
            ProductAdmin::setRelated($id, $v['related']);
            if ($f['slug'] !== $row['slug']) {
                if ($row['published_at'] !== null) {
                    ProductAdmin::slugChanged($id, (string) $row['slug'], $f['slug']);
                } else {
                    db_exec('DELETE FROM slug_redirects WHERE old_slug = ?', [$f['slug']]);
                }
            }
        });
        $changed = [];
        foreach (['name', 'slug', 'category_id', 'sku', 'summary', 'description_md', 'highlights', 'specs', 'spec_tables', 'video_url', 'fov_h', 'fov_v'] as $k) {
            if ((string) $f[$k] !== (string) $row[$k]) {
                $changed[] = $k;
            }
        }
        Audit::log($uid, 'update', 'product', $id, ['fields' => $changed]);
        $pub = ProductAdmin::published(ProductAdmin::isPublic($row));
        json_out(['ok' => true, 'product' => ProductAdmin::editorData($id), 'publish' => $pub]);
    }

    case 'publish':
    case 'unpublish': {
        $row = ProductAdmin::requireRow($id);
        if ($row['deleted_at'] !== null) {
            fail('trashed', 409);
        }
        if ($action === 'publish') {
            if (in_array((string) $row['slug'], ProductInput::reserved(), true)) {
                json_out(['ok' => false, 'errors' => ['slug' => 'reserved']], 422);
            }
            if (trim((string) $row['summary']) === '') {
                json_out(['ok' => false, 'errors' => ['summary' => 'required']], 422);
            }
        }
        ProductAdmin::bump($id, $uid, ProductAdmin::expected($in));
        if ($action === 'publish') {
            db_exec("UPDATE products SET status = 'published', published_at = COALESCE(published_at, NOW()) WHERE id = ?", [$id]);
        } else {
            db_exec("UPDATE products SET status = 'draft' WHERE id = ?", [$id]);
        }
        Audit::log($uid, $action, 'product', $id, ['slug' => $row['slug']]);
        $pub = ProductAdmin::published(true);
        json_out(['ok' => true, 'product' => ProductAdmin::editorData($id), 'publish' => $pub]);
    }

    case 'trash':
    case 'restore': {
        $row = ProductAdmin::requireRow($id);
        if (($action === 'trash') === ($row['deleted_at'] !== null)) {
            fail($action === 'trash' ? 'already_trashed' : 'not_trashed', 409);
        }
        ProductAdmin::bump($id, $uid, ProductAdmin::expected($in));
        db_exec('UPDATE products SET deleted_at = ' . ($action === 'trash' ? 'NOW()' : 'NULL') . ' WHERE id = ?', [$id]);
        Audit::log($uid, $action, 'product', $id, ['slug' => $row['slug']]);
        $pub = ProductAdmin::published($row['status'] === 'published');
        json_out(['ok' => true, 'publish' => $pub, 'pinned' => in_array((string) $row['slug'], ProductInput::PINNED, true)]);
    }

    case 'delete': {
        Admin::user('owner');
        $row = ProductAdmin::requireRow($id);
        if ($row['deleted_at'] === null) {
            fail('not_trashed', 409);
        }
        ProductAdmin::deletePermanently($id);
        Audit::log($uid, 'delete', 'product', $id, ['slug' => $row['slug'], 'name' => $row['name']]);
        json_out(['ok' => true]);
    }

    case 'duplicate': {
        $row = ProductAdmin::requireRow($id);
        $newId = ProductAdmin::duplicate($id, $uid);
        Audit::log($uid, 'duplicate', 'product', $newId, ['from' => $id, 'slug' => $row['slug']]);
        json_out(['ok' => true, 'id' => $newId]);
    }

    case 'reorder': {
        $cat = Admin::id($in, 'category_id');
        $ids = array_values(array_filter(array_map(static fn ($x) => is_int($x) ? $x : (is_string($x) && ctype_digit($x) ? (int) $x : 0), is_array($in['ids'] ?? null) ? $in['ids'] : [])));
        if ($cat === 0 || !$ids || count($ids) > 500) {
            fail('invalid', 400);
        }
        $marks = implode(',', array_fill(0, count($ids), '?'));
        $found = (int) db_val("SELECT COUNT(*) FROM products WHERE category_id = ? AND id IN ($marks)", array_merge([$cat], $ids));
        if ($found !== count(array_unique($ids))) {
            fail('invalid', 400);
        }
        $wasPublic = (int) db_val("SELECT COUNT(*) FROM products WHERE id IN ($marks) AND status = 'published' AND deleted_at IS NULL", $ids) > 0;
        db_tx(static function () use ($ids): void {
            foreach ($ids as $i => $pid) {
                db_exec('UPDATE products SET sort_order = ? WHERE id = ?', [$i, $pid]);
            }
        });
        Audit::log($uid, 'reorder', 'category', $cat, ['ids' => $ids]);
        $pub = ProductAdmin::published($wasPublic);
        json_out(['ok' => true, 'publish' => $pub]);
    }

    default:
        fail('bad_action', 400);
}
