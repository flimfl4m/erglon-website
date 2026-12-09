<?php
// Product images and documents.
// multipart POST action=upload_image {product_id, revision?, file}
// multipart POST action=add_doc {product_id (empty for a site-wide document), revision?, title, kind, access, file?}
// multipart POST action=replace_doc_file {id, revision?, file}
// JSON POST action=images {product_id, revision?, order:[ids], primary:id, alts:{id:text}}
// JSON POST action=delete_image {id, revision?}
// JSON POST action=save_doc {id, revision?, title, kind, access} | delete_doc {id, revision?} | docs_order {product_id, order:[ids]}
// GET ?site_docs=1  the site-wide documents
declare(strict_types=1);
require dirname(__DIR__) . '/bootstrap.php';
Admin::start();
$u = Admin::user();
$uid = (int) $u['id'];
const DOC_KINDS = ['datasheet', 'manual', 'software', 'catalog', 'other'];

if (!Admin::isPost()) {
    json_out(['ok' => true, 'documents' => array_map([ProductAdmin::class, 'docOut'], Catalog::siteDocuments())]);
}

$multipart = strpos(strtolower((string) ($_SERVER['CONTENT_TYPE'] ?? '')), 'multipart/form-data') === 0;
$in = Admin::post($u, $multipart ? Uploads::PDF_MAX_BYTES + 65536 : Admin::MAX_JSON);
$action = Admin::action($in);

/** The product a media change belongs to: checks and bumps its revision. @return array{0:?array,1:?int} [row, new revision] */
function touch_product(?int $productId, array $in, int $uid): array
{
    if ($productId === null) {
        return [null, null];
    }
    $row = ProductAdmin::requireRow($productId);
    if ($row['deleted_at'] !== null) {
        fail('trashed', 409);
    }
    return [$row, ProductAdmin::bump($productId, $uid, ProductAdmin::expected($in))];
}

/**
 * touch_product's checks, made before a file is stored: a stale tab or a product in the Trash then gets its 409
 * without leaving the file behind. touch_product still bumps the revision afterwards.
 */
function check_product(?int $productId, array $in): void
{
    if ($productId === null) {
        return;
    }
    $row = ProductAdmin::requireRow($productId);
    if ($row['deleted_at'] !== null) {
        fail('trashed', 409);
    }
    $expected = ProductAdmin::expected($in);
    if ($expected !== null && $expected !== (int) $row['revision']) {
        fail('conflict', 409, ['revision' => (int) $row['revision']]);
    }
}

function finish(?array $row, ?int $revision, array $extra = []): void
{
    $pub = $row === null ? Admin::changed() : ProductAdmin::published(ProductAdmin::isPublic($row));
    json_out(['ok' => true, 'revision' => $revision, 'publish' => $pub] + $extra);
}

function doc_fields(array $in, bool $hasFile): array
{
    $errors = [];
    $title = field($in, 'title', 191);
    if ($title === '') {
        $errors['title'] = 'required';
    } elseif (mb_strlen($title) > 190) {
        $errors['title'] = 'too_long';
    }
    $kind = field($in, 'kind', 20);
    if (!in_array($kind, DOC_KINDS, true)) {
        $errors['kind'] = 'invalid';
    }
    $access = field($in, 'access', 10);
    if (!in_array($access, ['public', 'request'], true)) {
        $errors['access'] = 'invalid';
    } elseif ($access === 'public' && !$hasFile) {
        $errors['file'] = 'pdf_required';
    }
    return [['title' => $title, 'kind' => $kind, 'access' => $access], $errors];
}

switch ($action) {
    case 'upload_image': {
        $pid = Admin::id($in, 'product_id');
        $row = ProductAdmin::requireRow($pid);
        if ($row['deleted_at'] !== null) {
            fail('trashed', 409);
        }
        if ((int) db_val('SELECT COUNT(*) FROM product_images WHERE product_id = ?', [$pid]) >= 20) {
            json_out(['ok' => false, 'errors' => ['file' => 'too_many_images']], 422);
        }
        $problem = Uploads::fileProblem($_FILES['file'] ?? null, Uploads::IMAGE_MAX_BYTES);
        if ($problem !== '') {
            json_out(['ok' => false, 'errors' => ['file' => $problem]], $problem === 'too_large' ? 413 : 422);
        }
        check_product($pid, $in);
        try {
            $img = Uploads::storeImage((string) $_FILES['file']['tmp_name'], $pid);
        } catch (DomainException $e) {
            json_out(['ok' => false, 'errors' => ['file' => $e->getMessage()]], $e->getMessage() === 'gd_missing' ? 503 : 422);
        }
        [, $rev] = touch_product($pid, $in, $uid);
        $hasPrimary = (int) db_val('SELECT COUNT(*) FROM product_images WHERE product_id = ? AND is_primary = 1', [$pid]) > 0;
        $alt = field($in, 'alt', 300);
        $imgId = db_insert(
            "INSERT INTO product_images (product_id, path_base, ext, widths, width, height, alt, alt_i18n, sort_order, is_primary, origin, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 'upload', NOW())",
            [$pid, $img['path_base'], $img['ext'], json_store($img['widths']), $img['width'], $img['height'], $alt !== '' ? $alt : (string) $row['name'],
             (int) db_val('SELECT COALESCE(MAX(sort_order), -1) + 1 FROM product_images WHERE product_id = ?', [$pid]), $hasPrimary ? 0 : 1]
        );
        Audit::log($uid, 'upload_image', 'product', $pid, ['image' => $imgId, 'widths' => $img['widths']]);
        $out = ProductAdmin::imageOut((array) db_one('SELECT * FROM product_images WHERE id = ?', [$imgId]));
        finish($row, $rev, ['image' => $out]);
    }

    case 'images': {
        $pid = Admin::id($in, 'product_id');
        $existing = [];
        foreach (db_all('SELECT * FROM product_images WHERE product_id = ?', [$pid]) as $r) {
            $existing[(int) $r['id']] = $r;
        }
        $order = array_values(array_filter(array_map('intval', is_array($in['order'] ?? null) ? $in['order'] : []), static fn ($x) => isset($existing[$x])));
        foreach (array_keys($existing) as $x) {
            if (!in_array($x, $order, true)) {
                $order[] = $x;
            }
        }
        $primary = Admin::id($in, 'primary');
        if (!isset($existing[$primary])) {
            $primary = $order[0] ?? 0;
        }
        $alts = is_array($in['alts'] ?? null) ? $in['alts'] : [];
        $errors = [];
        foreach ($alts as $k => $a) {
            $a = is_string($a) ? trim($a) : '';
            if (!isset($existing[(int) $k])) {
                continue;
            }
            if ($a === '') {
                $errors['alt.' . $k] = 'required';
            } elseif (mb_strlen($a) > 300) {
                $errors['alt.' . $k] = 'too_long';
            }
        }
        if ($errors) {
            json_out(['ok' => false, 'errors' => $errors], 422);
        }
        [$row, $rev] = touch_product($pid, $in, $uid);
        db_tx(static function () use ($order, $primary, $alts, $existing): void {
            foreach ($order as $i => $imgId) {
                $alt = isset($alts[(string) $imgId]) && is_string($alts[(string) $imgId]) ? trim($alts[(string) $imgId]) : (string) $existing[$imgId]['alt'];
                db_exec('UPDATE product_images SET sort_order = ?, is_primary = ?, alt = ? WHERE id = ?', [$i, $imgId === $primary ? 1 : 0, $alt, $imgId]);
            }
        });
        Audit::log($uid, 'update_images', 'product', $pid);
        finish($row, $rev, ['images' => array_map([ProductAdmin::class, 'imageOut'], Catalog::images([$pid])[$pid] ?? [])]);
    }

    case 'delete_image': {
        $img = db_one('SELECT * FROM product_images WHERE id = ?', [Admin::id($in)]);
        if ($img === null) {
            fail('not_found', 404);
        }
        $pid = (int) $img['product_id'];
        [$row, $rev] = touch_product($pid, $in, $uid);
        db_exec('DELETE FROM product_images WHERE id = ?', [(int) $img['id']]);
        if ((int) $img['is_primary'] === 1) {
            $next = db_val('SELECT id FROM product_images WHERE product_id = ? ORDER BY sort_order, id LIMIT 1', [$pid]);
            if ($next !== null) {
                db_exec('UPDATE product_images SET is_primary = 1 WHERE id = ?', [(int) $next]);
            }
        }
        if ((int) db_val('SELECT COUNT(*) FROM product_images WHERE path_base = ?', [$img['path_base']]) === 0) {
            Uploads::deleteImageFiles($img);
        }
        Audit::log($uid, 'delete_image', 'product', $pid, ['image' => (int) $img['id']]);
        finish($row, $rev, ['images' => array_map([ProductAdmin::class, 'imageOut'], Catalog::images([$pid])[$pid] ?? [])]);
    }

    case 'add_doc': {
        $pidRaw = $in['product_id'] ?? '';
        $pid = ($pidRaw === '' || $pidRaw === null) ? null : Admin::id($in, 'product_id');
        if ($pid === 0) {
            fail('invalid', 400);
        }
        $hasFile = isset($_FILES['file']) && is_array($_FILES['file']) && (int) ($_FILES['file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE;
        [$f, $errors] = doc_fields($in, $hasFile);
        if ($hasFile) {
            $p = Uploads::fileProblem($_FILES['file'], Uploads::PDF_MAX_BYTES);
            if ($p !== '') {
                $errors['file'] = $p;
            }
        }
        if ($errors) {
            json_out(['ok' => false, 'errors' => $errors], isset($errors['file']) && $errors['file'] === 'too_large' ? 413 : 422);
        }
        $file = null;
        if ($hasFile) {
            check_product($pid, $in);
            try {
                $file = Uploads::storePdf((string) $_FILES['file']['tmp_name'], $f['title']);
            } catch (DomainException $e) {
                json_out(['ok' => false, 'errors' => ['file' => $e->getMessage()]], 422);
            }
        }
        [$row, $rev] = touch_product($pid, $in, $uid);
        $docId = db_insert(
            "INSERT INTO product_documents (product_id, title, title_i18n, kind, access, file_path, file_bytes, sort_order, origin, created_at)
             VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 'upload', NOW())",
            [$pid, $f['title'], $f['kind'], $f['access'], $file['file_path'] ?? null, $file['file_bytes'] ?? null,
             (int) db_val('SELECT COALESCE(MAX(sort_order), -1) + 1 FROM product_documents WHERE ' . ($pid === null ? 'product_id IS NULL' : 'product_id = ?'), $pid === null ? [] : [$pid])]
        );
        Audit::log($uid, 'add_document', $pid === null ? 'site' : 'product', $pid, ['document' => $docId, 'title' => $f['title']]);
        finish($row, $rev, ['document' => ProductAdmin::docOut((array) db_one('SELECT * FROM product_documents WHERE id = ?', [$docId]))]);
    }

    case 'replace_doc_file': {
        $doc = db_one('SELECT * FROM product_documents WHERE id = ?', [Admin::id($in)]);
        if ($doc === null) {
            fail('not_found', 404);
        }
        $p = Uploads::fileProblem($_FILES['file'] ?? null, Uploads::PDF_MAX_BYTES);
        if ($p !== '') {
            json_out(['ok' => false, 'errors' => ['file' => $p]], $p === 'too_large' ? 413 : 422);
        }
        $pid = $doc['product_id'] === null ? null : (int) $doc['product_id'];
        check_product($pid, $in);
        try {
            $file = Uploads::storePdf((string) $_FILES['file']['tmp_name'], (string) $doc['title']);
        } catch (DomainException $e) {
            json_out(['ok' => false, 'errors' => ['file' => $e->getMessage()]], 422);
        }
        [$row, $rev] = touch_product($pid, $in, $uid);
        db_exec("UPDATE product_documents SET file_path = ?, file_bytes = ?, origin = 'upload' WHERE id = ?", [$file['file_path'], $file['file_bytes'], (int) $doc['id']]);
        if ($doc['file_path'] !== null && (int) db_val('SELECT COUNT(*) FROM product_documents WHERE file_path = ?', [$doc['file_path']]) === 0) {
            Uploads::deleteDocFile($doc);
        }
        Audit::log($uid, 'replace_document', $pid === null ? 'site' : 'product', $pid, ['document' => (int) $doc['id']]);
        finish($row, $rev, ['document' => ProductAdmin::docOut((array) db_one('SELECT * FROM product_documents WHERE id = ?', [(int) $doc['id']]))]);
    }

    case 'save_doc': {
        $doc = db_one('SELECT * FROM product_documents WHERE id = ?', [Admin::id($in)]);
        if ($doc === null) {
            fail('not_found', 404);
        }
        [$f, $errors] = doc_fields($in, $doc['file_path'] !== null);
        if ($errors) {
            json_out(['ok' => false, 'errors' => $errors], 422);
        }
        $pid = $doc['product_id'] === null ? null : (int) $doc['product_id'];
        [$row, $rev] = touch_product($pid, $in, $uid);
        db_exec('UPDATE product_documents SET title = ?, kind = ?, access = ? WHERE id = ?', [$f['title'], $f['kind'], $f['access'], (int) $doc['id']]);
        Audit::log($uid, 'update_document', $pid === null ? 'site' : 'product', $pid, ['document' => (int) $doc['id']]);
        finish($row, $rev, ['document' => ProductAdmin::docOut((array) db_one('SELECT * FROM product_documents WHERE id = ?', [(int) $doc['id']]))]);
    }

    case 'delete_doc': {
        $doc = db_one('SELECT * FROM product_documents WHERE id = ?', [Admin::id($in)]);
        if ($doc === null) {
            fail('not_found', 404);
        }
        $pid = $doc['product_id'] === null ? null : (int) $doc['product_id'];
        [$row, $rev] = touch_product($pid, $in, $uid);
        db_exec('DELETE FROM product_documents WHERE id = ?', [(int) $doc['id']]);
        if ($doc['file_path'] !== null && (int) db_val('SELECT COUNT(*) FROM product_documents WHERE file_path = ?', [$doc['file_path']]) === 0) {
            Uploads::deleteDocFile($doc);
        }
        Audit::log($uid, 'delete_document', $pid === null ? 'site' : 'product', $pid, ['document' => (int) $doc['id'], 'title' => $doc['title']]);
        finish($row, $rev);
    }

    case 'docs_order': {
        $pidRaw = $in['product_id'] ?? null;
        $pid = ($pidRaw === null || $pidRaw === '') ? null : Admin::id($in, 'product_id');
        $ids = array_map('intval', is_array($in['order'] ?? null) ? $in['order'] : []);
        [$row, $rev] = touch_product($pid, $in, $uid);
        db_tx(static function () use ($ids, $pid): void {
            foreach ($ids as $i => $docId) {
                db_exec('UPDATE product_documents SET sort_order = ? WHERE id = ? AND ' . ($pid === null ? 'product_id IS NULL' : 'product_id = ?'),
                    $pid === null ? [$i, $docId] : [$i, $docId, $pid]);
            }
        });
        Audit::log($uid, 'reorder_documents', $pid === null ? 'site' : 'product', $pid);
        finish($row, $rev);
    }

    default:
        fail('bad_action', 400);
}
