<?php
// GET /api/product.php?slug=x&lang=fr: one product resolved for one language.
// A malformed slug or lang -> 400; unknown, draft or trashed -> 404 {"ok":false,"error":"not_found"};
// a retired slug -> {"redirect":"<slug>"}.
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

allow_methods('GET');
$lang = valid_lang($_GET['lang'] ?? ERG_DEFAULT_LANG);
if ($lang === '') {
    fail('invalid_lang', 400);
}
$slug = is_string($_GET['slug'] ?? null) ? $_GET['slug'] : '';
if (!slug_ok($slug)) {
    fail('invalid_slug', 400);
}
$row = Catalog::publishedRowBySlug($slug);
if ($row === null) {
    $to = Catalog::redirectFor($slug);
    if ($to !== null && $to !== $slug) {
        json_out(['redirect' => $to]);
    }
    fail('not_found', 404);
}
$id = (int) $row['id'];
$shaped = Catalog::shape([$row], $lang);
$p = $shaped[$id];
$relIds = array_slice(Catalog::relatedIds($id), 0, 4);
$related = [];
if ($relIds) {
    $in = implode(',', array_fill(0, count($relIds), '?'));
    $relRows = db_all("SELECT * FROM products WHERE id IN ($in) AND status = 'published' AND deleted_at IS NULL", $relIds);
    $relShaped = Catalog::shape($relRows, $lang);
    foreach ($relIds as $rid) {
        if (isset($relShaped[$rid])) {
            $related[] = $relShaped[$rid];
        }
    }
}
json_out(['ok' => true, 'product' => Render::productData($p, Catalog::documents($id), $lang, true, $related)]);
