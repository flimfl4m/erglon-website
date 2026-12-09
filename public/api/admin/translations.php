<?php
// GET ?product=ID | ?category=ID | ?news=ID   the original and, per target language: values, states, origins
// POST action=save {product_id | category_id | news_id, lang, values:{field: value|null}, confirm:[fields],
//                   image_alts:{imageId: text}, document_titles:{docId: text}, attachment_labels:{attachmentId: text}}
// POST action=machine {product_id | category_id | news_id, langs:[...]}   fill missing and outdated fields (10.5)
// Products and categories are translated from English into the six other languages; a news post from its own
// original language into the six others, English included.
declare(strict_types=1);
require dirname(__DIR__) . '/bootstrap.php';
Admin::start();
$u = Admin::user();
$uid = (int) $u['id'];

/** @return array{0:string,1:array} [kind, row] */
function target(array $src): array
{
    $pid = Admin::id($src, 'product_id') ?: Admin::id($src, 'product');
    if ($pid > 0) {
        return ['product', ProductAdmin::requireRow($pid)];
    }
    $nid = Admin::id($src, 'news_id') ?: Admin::id($src, 'news');
    if ($nid > 0) {
        NewsAdmin::requireReady();
        return ['news', NewsAdmin::requireRow($nid)];
    }
    $cid = Admin::id($src, 'category_id') ?: Admin::id($src, 'category');
    $c = $cid > 0 ? db_one('SELECT * FROM categories WHERE id = ?', [$cid]) : null;
    if ($c === null) {
        fail('not_found', 404);
    }
    return ['category', $c];
}

/** The item as stored now, after a change. */
function reload(string $kind, int $id): array
{
    if ($kind === 'product') {
        return ProductAdmin::requireRow($id);
    }
    if ($kind === 'news') {
        return NewsAdmin::requireRow($id);
    }
    return (array) db_one('SELECT * FROM categories WHERE id = ?', [$id]);
}

/** The fields a complete translation has: the ones the original has text in (and a name or title always). */
function applicable(string $kind, array $row, array $orig): array
{
    if ($kind === 'product') {
        return ProductAdmin::applicableFields($orig);
    }
    if ($kind === 'news') {
        return NewsAdmin::applicable($row);
    }
    return array_values(array_filter(Catalog::CATEGORY_FIELDS, static fn ($f) => $f === 'name' || trim((string) ($orig[$f] ?? '')) !== ''));
}

/** The website shows the item, so a change to its translations is published. */
function shown(string $kind, array $row): bool
{
    if ($kind === 'product') {
        return ProductAdmin::isPublic($row);
    }
    return $kind === 'news' ? NewsAdmin::isPublic($row) : true;
}

function view_all(string $kind, array $row): array
{
    $id = (int) $row['id'];
    $orig = Translations::source($kind, $row);
    $fields = applicable($kind, $row, $orig);
    $targets = Translations::targets($kind, $row);
    $trs = [];
    $langs = [];
    foreach ($targets as $l) {
        $tr = Translations::row($kind, $id, $l);
        if ($tr !== null) {
            $trs[$l] = $tr;
        }
        $langs[$l] = Translations::view($kind, $orig, $tr, $fields);
    }
    $out = [
        'ok' => true,
        'kind' => $kind,
        'id' => $id,
        'name' => (string) ($kind === 'news' ? $row['title'] : $row['name']),
    ];
    if ($kind !== 'news') {
        // The name 'original' had before news posts, whose original is not always English.
        $out['english'] = $orig;
    }
    $out += [
        'source' => Translations::sourceLang($kind, $row),
        'targets' => $targets,
        'original' => $orig,
        'fields' => $fields,
        'langs' => $langs,
        'machine' => Translator::available(),
    ];
    if ($kind === 'product') {
        $out['revision'] = (int) $row['revision'];
        $out['images'] = array_map(static fn ($i) => ['id' => (int) $i['id'], 'alt' => (string) $i['alt'], 'alt_i18n' => (object) json_decode_array($i['alt_i18n']), 'src' => Catalog::img($i, 'en', 480)['src']], Catalog::images([(int) $row['id']])[(int) $row['id']] ?? []);
        $out['documents'] = array_map(static fn ($d) => ['id' => (int) $d['id'], 'title' => (string) $d['title'], 'title_i18n' => (object) json_decode_array($d['title_i18n'])], Catalog::documents((int) $row['id']));
    }
    if ($kind === 'news') {
        $out['official'] = (int) $row['official'] === 1;
        // The languages with their own version on the website (News::langs), the original first.
        $out['own'] = NewsAdmin::summary($row, $trs)['own'];
        $out['revision'] = (int) $row['revision'];
        $out['pictures'] = array_map(static fn (array $i): array => ['id' => $i['id'], 'src' => $i['src'], 'width' => $i['width'], 'height' => $i['height']], NewsAdmin::images($id));
        $out['attachments'] = array_map(static fn (array $a): array => ['id' => $a['id'], 'label' => $a['label'], 'label_i18n' => $a['label_i18n']], NewsAdmin::attachments($id, (string) $row['body_md']));
    }
    return $out;
}

if (!Admin::isPost()) {
    [$kind, $row] = target($_GET);
    json_out(view_all($kind, $row));
}

$in = Admin::post($u);
[$kind, $row] = target($in);
$id = (int) $row['id'];
$source = Translations::sourceLang($kind, $row);
$orig = Translations::source($kind, $row);
$public = shown($kind, $row);
$part = $kind === 'news' ? 'news' : 'catalog';

switch (Admin::action($in)) {
    case 'save': {
        $lang = field($in, 'lang', 2);
        if (!Translations::langOk($lang, $source)) {
            fail('invalid_lang', 400);
        }
        $values = is_array($in['values'] ?? null) ? $in['values'] : [];
        $confirm = is_array($in['confirm'] ?? null) ? $in['confirm'] : [];
        $errors = db_tx(static function () use ($kind, $id, $lang, $orig, $values, $confirm, $uid, $in): array {
            $errors = Translations::apply($kind, $id, $lang, $orig, $values, $confirm, 'manual', $uid);
            if ($errors) {
                return $errors;
            }
            if ($kind === 'product') {
                foreach ((is_array($in['image_alts'] ?? null) ? $in['image_alts'] : []) as $imgId => $text) {
                    if (db_val('SELECT id FROM product_images WHERE id = ? AND product_id = ?', [(int) $imgId, $id]) !== null && is_string($text)) {
                        Translations::setI18nColumn('product_images', 'alt_i18n', (int) $imgId, $lang, mb_substr(trim($text), 0, 300));
                    }
                }
                foreach ((is_array($in['document_titles'] ?? null) ? $in['document_titles'] : []) as $docId => $text) {
                    if (db_val('SELECT id FROM product_documents WHERE id = ? AND product_id = ?', [(int) $docId, $id]) !== null && is_string($text)) {
                        Translations::setI18nColumn('product_documents', 'title_i18n', (int) $docId, $lang, mb_substr(trim($text), 0, 190));
                    }
                }
            } elseif ($kind === 'news') {
                // Attachment labels translate like product document titles (cut, not refused), cleaned like the
                // original label; the files stay the same in every language.
                foreach ((is_array($in['attachment_labels'] ?? null) ? $in['attachment_labels'] : []) as $aid => $text) {
                    if (is_string($text) && db_val('SELECT id FROM news_attachments WHERE id = ? AND post_id = ?', [(int) $aid, $id]) !== null) {
                        $label = rtrim(mb_substr(NewsInput::line($text, NewsInput::LABEL_MAX), 0, NewsInput::LABEL_MAX, 'UTF-8'), ' ');
                        Translations::setI18nColumn('news_attachments', 'label_i18n', (int) $aid, $lang, $label);
                    }
                }
            }
            return [];
        });
        if ($errors) {
            json_out(['ok' => false, 'errors' => $errors], 422);
        }
        Audit::log($uid, 'translate', $kind, $id, ['lang' => $lang, 'fields' => array_keys($values), 'confirmed' => array_values(array_filter($confirm, 'is_string'))]);
        $pub = $public ? Admin::changed($part) : null;
        json_out(['publish' => $pub] + view_all($kind, reload($kind, $id)));
    }

    case 'machine': {
        if (!Translator::available()) {
            fail('translator_off', 409);
        }
        $langs = array_values(array_unique(array_filter(is_array($in['langs'] ?? null) ? $in['langs'] : [], static fn ($l) => is_string($l) && Translations::langOk($l, $source))));
        if (!$langs) {
            fail('invalid_lang', 400);
        }
        $fields = applicable($kind, $row, $orig);
        $done = [];
        $skipped = [];
        try {
            foreach ($langs as $lang) {
                // Each language gets its own time: a long post takes DeepL several requests.
                @set_time_limit(120);
                $states = Catalog::fieldStates($orig, Translations::row($kind, $id, $lang), $fields);
                $todo = array_keys(array_filter($states, static fn ($s) => $s !== 'translated'));
                if (!$todo) {
                    $skipped[] = $lang;
                    continue;
                }
                $values = Translator::translateFields(array_intersect_key($orig, array_flip($todo)), $lang, $source);
                $errors = Translations::apply($kind, $id, $lang, $orig, $values, [], 'machine', $uid);
                if ($errors) {
                    erg_log('translator', ['lang' => $lang, 'errors' => $errors]);
                }
                $done[$lang] = array_values(array_diff(array_keys($values), array_keys($errors)));
            }
        } catch (TranslatorException $e) {
            // The languages finished before the error are saved: record them and put them on the website.
            if ($done) {
                Audit::log($uid, 'machine_translate', $kind, $id, ['done' => $done]);
            }
            $pub = ($public && $done) ? Admin::changed($part) : null;
            json_out(['ok' => false, 'error' => 'translator', 'message' => $e->getMessage(), 'done' => (object) $done, 'skipped' => $skipped, 'publish' => $pub], 502);
        }
        Audit::log($uid, 'machine_translate', $kind, $id, ['done' => $done]);
        $pub = ($public && $done) ? Admin::changed($part) : null;
        json_out(['publish' => $pub, 'done' => (object) $done, 'skipped' => $skipped] + view_all($kind, reload($kind, $id)));
    }

    default:
        fail('bad_action', 400);
}
