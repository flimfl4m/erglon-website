<?php
// GET ?id=N                       the editor's data for one post
// GET ?options=1                  the original language a new post starts with
// GET ?preview=N&lang=L           the post's page in one language as the website shows it, in any status
// GET ?status=&lang=&tr=&q=&page= the list (status: all | published | draft | trash; lang: original language;
//                                 tr: missing:<lang> | outdated:<lang>, translation states in a language)
// POST action=create | save | publish | unpublish | trash | restore | delete (owner) | set_source
// Every action answers {ok, id, post, publish}: post is null after a delete, publish null when nothing was republished.
// 503 news_not_ready while the database has no news tables.
declare(strict_types=1);
require dirname(__DIR__) . '/bootstrap.php';
Admin::start();
$u = Admin::user();
NewsAdmin::requireReady();

/** Post rows with the columns of their cover (cover_*: NULL when the post has no picture of its own as its cover). */
function news_rows(string $tail, array $params): array
{
    return db_all(
        'SELECT p.*, ci.id AS cover_id, ci.path_base AS cover_path_base, ci.ext AS cover_ext, ci.widths AS cover_widths,
                ci.width AS cover_width, ci.height AS cover_height, ci.origin AS cover_origin
         FROM news_posts p LEFT JOIN news_images ci ON ci.id = p.cover_image_id AND ci.post_id = p.id' . $tail,
        $params
    );
}

/** One row of the list (NewsRow in src/admin/types.ts). $state: the post's NewsAdmin::summary(). */
function news_item(array $r, array $state): array
{
    $thumb = null;
    if ($r['cover_id'] !== null) {
        $thumb = NewsAdmin::imageOut([
            'id' => $r['cover_id'], 'post_id' => $r['id'], 'path_base' => $r['cover_path_base'], 'ext' => $r['cover_ext'],
            'widths' => $r['cover_widths'], 'width' => $r['cover_width'], 'height' => $r['cover_height'], 'origin' => $r['cover_origin'],
        ])['src'];
    }
    $slug = (string) $r['slug'];
    $src = NewsAdmin::sourceLang($r);
    return [
        'id' => (int) $r['id'],
        'slug' => $slug,
        'title' => (string) $r['title'],
        'source_lang' => $src,
        'status' => (string) $r['status'],
        'trashed' => $r['deleted_at'] !== null,
        'deleted_at' => $r['deleted_at'],
        'official' => (int) $r['official'] === 1,
        'post_date' => (string) $r['post_date'],
        'published_at' => $r['published_at'],
        'updated_at' => (string) $r['updated_at'],
        'thumb' => $thumb,
        'translations' => $state['translations'],
        'own' => $state['own'],
        'url' => Render::postUrl($src, $slug),
    ];
}

/** Runs a write of a post's slug: one another post took in the meantime (the unique key) answers as the check would. */
function news_write(callable $fn): mixed
{
    try {
        return $fn();
    } catch (PDOException $e) {
        if ((int) ($e->errorInfo[1] ?? 0) === 1062) {
            json_out(['ok' => false, 'errors' => ['slug' => 'post_slug_taken']], 422);
        }
        throw $e;
    }
}

if (!Admin::isPost()) {
    if (isset($_GET['id'])) {
        json_out(['ok' => true, 'post' => NewsAdmin::editorData(Admin::intQuery('id', 0, 0, PHP_INT_MAX))]);
    }
    if (isset($_GET['options'])) {
        json_out(['ok' => true, 'default_source' => NewsAdmin::defaultSource()]);
    }
    if (isset($_GET['preview'])) {
        $lang = valid_lang($_GET['lang'] ?? null);
        if ($lang === '') {
            fail('invalid_lang', 400);
        }
        $row = NewsAdmin::requireRow(Admin::intQuery('preview', 0, 0, PHP_INT_MAX));
        $data = null;
        try {
            $v = News::viewForRow($row, $lang);
            $data = Render::postData($v, Render::postBlocks($v));
        } catch (Throwable $e) {
            erg_log('news', $e);
            fail('preview_failed', 500);
        }
        json_out(['ok' => true, 'page' => $data, 'url' => Render::postUrl($lang, (string) $row['slug']), 'public' => NewsAdmin::isPublic($row)]);
    }

    [$page, $per, $offset] = Admin::paging(50);
    $where = [];
    $params = [];
    $status = is_string($_GET['status'] ?? null) ? $_GET['status'] : 'all';
    if ($status === 'trash') {
        $where[] = 'p.deleted_at IS NOT NULL';
    } else {
        $where[] = 'p.deleted_at IS NULL';
        if ($status === 'published' || $status === 'draft') {
            $where[] = 'p.status = ?';
            $params[] = $status;
        }
    }
    $lang = valid_lang($_GET['lang'] ?? null);
    if ($lang !== '') {
        $where[] = 'p.source_lang = ?';
        $params[] = $lang;
    }
    $q = is_string($_GET['q'] ?? null) ? trim(mb_substr($_GET['q'], 0, 100)) : '';
    if ($q !== '') {
        $where[] = '(p.title LIKE ? OR p.slug LIKE ? OR EXISTS (SELECT 1 FROM news_translations t WHERE t.post_id = p.id AND t.title LIKE ?))';
        $like = Admin::like($q);
        array_push($params, $like, $like, $like);
    }
    $sqlWhere = ' WHERE ' . implode(' AND ', $where);
    $order = ' ORDER BY ' . ($status === 'trash' ? 'p.deleted_at DESC, p.id DESC' : 'p.post_date DESC, p.published_at DESC, p.id DESC');
    $tr = is_string($_GET['tr'] ?? null) && preg_match('~^(missing|outdated):(en|fr|de|uk|it|es|bg)$~D', $_GET['tr'], $m) === 1 ? [$m[1], $m[2]] : null;
    $capped = false;
    if ($tr === null) {
        $total = (int) db_val('SELECT COUNT(*) FROM news_posts p' . $sqlWhere, $params);
        $rows = news_rows($sqlWhere . $order . ' LIMIT ' . $per . ' OFFSET ' . $offset, $params);
        $states = NewsAdmin::summaries($rows);
    } else {
        // Translation states are worked out in PHP, so this filter looks at the newest 2000 posts at most.
        [$kind, $l] = $tr;
        $ids = array_map(static fn (array $r): int => (int) $r['id'], db_all('SELECT p.id FROM news_posts p' . $sqlWhere . $order . ' LIMIT 2001', $params));
        $capped = count($ids) > 2000;
        $ids = array_slice($ids, 0, 2000);
        $states = NewsAdmin::summariesFor($ids);
        $keep = array_values(array_filter($ids, static function (int $id) use ($states, $kind, $l): bool {
            $s = $states[$id] ?? null;
            if ($s === null || $s['translations'][$l] === 'source') {
                return false;
            }
            return $kind === 'missing' ? !in_array($l, $s['own'], true) : $s['translations'][$l] === 'outdated';
        }));
        $total = count($keep);
        $pageIds = array_slice($keep, $offset, $per);
        $rows = [];
        if ($pageIds) {
            $byId = [];
            foreach (news_rows(' WHERE p.id IN (' . implode(',', array_fill(0, count($pageIds), '?')) . ')', $pageIds) as $r) {
                $byId[(int) $r['id']] = $r;
            }
            foreach ($pageIds as $pid) {
                if (isset($byId[$pid])) {
                    $rows[] = $byId[$pid];
                }
            }
        }
    }
    $counts = db_one(
        "SELECT SUM(deleted_at IS NULL AND status = 'published') AS published, SUM(deleted_at IS NULL AND status = 'draft') AS draft,
                SUM(deleted_at IS NOT NULL) AS trash FROM news_posts"
    ) ?? [];
    json_out([
        'ok' => true,
        'items' => array_map(static fn (array $r): array => news_item($r, $states[(int) $r['id']]), $rows),
        'total' => $total,
        'page' => $page,
        'per' => $per,
        'counts' => array_map('intval', $counts),
        'capped' => $capped,
    ]);
}

$in = Admin::post($u);
$action = Admin::action($in);
$id = Admin::id($in);
$uid = (int) $u['id'];

switch ($action) {
    case 'create': {
        [$v, $errors] = NewsInput::validate($in, null);
        if ($errors) {
            json_out(['ok' => false, 'errors' => $errors], 422);
        }
        $newId = news_write(static fn (): int => db_insert(
            "INSERT INTO news_posts (slug, source_lang, status, official, post_date, title, excerpt, description, cover_image_id, cover_alt,
               body_md, revision, created_by, updated_by, created_at)
             VALUES (?, ?, 'draft', ?, ?, ?, ?, ?, NULL, NULL, ?, 1, ?, ?, NOW())",
            [$v['slug'], $v['source_lang'], $v['official'], $v['post_date'], $v['title'], $v['excerpt'],
             $v['description'] === '' ? null : $v['description'], $v['body_md'], $uid, $uid]
        ));
        Audit::log($uid, 'create', 'news', $newId, ['title' => $v['title'], 'slug' => $v['slug'], 'lang' => $v['source_lang']]);
        json_out(['ok' => true, 'id' => $newId, 'post' => NewsAdmin::editorData($newId), 'publish' => null]);
    }

    case 'save': {
        $row = NewsAdmin::requireRow($id);
        if ($row['deleted_at'] !== null) {
            fail('trashed', 409);
        }
        [$v, $errors] = NewsInput::validate($in, $row);
        if ($errors) {
            json_out(['ok' => false, 'errors' => $errors], 422);
        }
        $expected = NewsAdmin::expected($in);
        if ($expected === null) {
            fail('revision_required', 400);
        }
        news_write(static fn () => db_tx(static function () use ($v, $id, $uid, $expected, $row): void {
            $n = db_exec(
                'UPDATE news_posts SET slug = ?, official = ?, post_date = ?, title = ?, excerpt = ?, description = ?, body_md = ?,
                   revision = revision + 1, updated_by = ?
                 WHERE id = ? AND revision = ? AND deleted_at IS NULL',
                [$v['slug'], $v['official'], $v['post_date'], $v['title'], $v['excerpt'], $v['description'] === '' ? null : $v['description'],
                 $v['body_md'], $uid, $id, $expected]
            );
            if ($n === 0) {
                fail('conflict', 409, ['revision' => (int) db_val('SELECT revision FROM news_posts WHERE id = ?', [$id])]);
            }
            if ($v['slug'] !== $row['slug']) {
                // Only a post that has been on the website keeps its old address.
                if ($row['published_at'] !== null) {
                    NewsAdmin::slugChanged($id, (string) $row['slug'], $v['slug']);
                } else {
                    db_exec('DELETE FROM news_slug_redirects WHERE old_slug = ? AND post_id = ?', [$v['slug'], $id]);
                }
            }
        }));
        $changed = [];
        foreach (['title', 'slug', 'post_date', 'official', 'excerpt', 'description', 'body_md'] as $k) {
            if ((string) $v[$k] !== (string) ($row[$k] ?? '')) {
                $changed[] = $k;
            }
        }
        Audit::log($uid, 'update', 'news', $id, ['fields' => $changed]);
        $pub = NewsAdmin::published(NewsAdmin::isPublic($row));
        json_out(['ok' => true, 'id' => $id, 'post' => NewsAdmin::editorData($id), 'publish' => $pub]);
    }

    case 'publish':
    case 'unpublish': {
        $row = NewsAdmin::requireRow($id);
        if ($row['deleted_at'] !== null) {
            fail('trashed', 409);
        }
        $expected = NewsAdmin::expected($in);
        NewsAdmin::checkRevision($row, $expected);
        if ($action === 'publish') {
            $errors = NewsInput::publishable($row);
            if ($errors) {
                json_out(['ok' => false, 'errors' => $errors], 422);
            }
        }
        db_tx(static function () use ($id, $uid, $expected, $action): void {
            NewsAdmin::bump($id, $uid, $expected);
            db_exec(
                $action === 'publish'
                    ? "UPDATE news_posts SET status = 'published', published_at = COALESCE(published_at, NOW()) WHERE id = ?"
                    : "UPDATE news_posts SET status = 'draft' WHERE id = ?",
                [$id]
            );
        });
        Audit::log($uid, $action, 'news', $id, ['slug' => $row['slug'], 'title' => $row['title']]);
        $pub = NewsAdmin::published(true);
        json_out(['ok' => true, 'id' => $id, 'post' => NewsAdmin::editorData($id), 'publish' => $pub]);
    }

    case 'trash':
    case 'restore': {
        $row = NewsAdmin::requireRow($id);
        if (($action === 'trash') === ($row['deleted_at'] !== null)) {
            fail($action === 'trash' ? 'already_trashed' : 'not_trashed', 409);
        }
        $expected = NewsAdmin::expected($in);
        db_tx(static function () use ($id, $uid, $expected, $action): void {
            NewsAdmin::bump($id, $uid, $expected);
            db_exec('UPDATE news_posts SET deleted_at = ' . ($action === 'trash' ? 'NOW()' : 'NULL') . ' WHERE id = ?', [$id]);
        });
        Audit::log($uid, $action, 'news', $id, ['slug' => $row['slug'], 'title' => $row['title']]);
        $pub = NewsAdmin::published($row['status'] === 'published');
        json_out(['ok' => true, 'id' => $id, 'post' => NewsAdmin::editorData($id), 'publish' => $pub]);
    }

    case 'delete': {
        Admin::user('owner');
        $row = NewsAdmin::requireRow($id);
        if ($row['deleted_at'] === null) {
            fail('not_trashed', 409);
        }
        NewsAdmin::deletePermanently($id);
        Audit::log($uid, 'delete', 'news', $id, ['slug' => $row['slug'], 'title' => $row['title']]);
        json_out(['ok' => true, 'id' => $id, 'post' => null, 'publish' => null]);
    }

    case 'set_source': {
        $row = NewsAdmin::requireRow($id);
        if ($row['deleted_at'] !== null) {
            fail('trashed', 409);
        }
        $expected = NewsAdmin::expected($in);
        if ($expected === null) {
            fail('revision_required', 400);
        }
        $from = NewsAdmin::sourceLang($row);
        $lang = valid_lang($in['lang'] ?? null);
        $mode = field($in, 'mode', 20);
        $errors = [];
        if ($lang === '') {
            $errors['lang'] = 'invalid';
        } elseif ($lang === $from) {
            $errors['lang'] = 'unchanged';
        }
        if ($mode !== 'relabel' && $mode !== 'swap') {
            $errors['mode'] = 'invalid';
        }
        if ($errors) {
            json_out(['ok' => false, 'errors' => $errors], 422);
        }
        $d = $in['discard'] ?? false;
        $discard = $d === true || $d === 1 || $d === '1';
        db_tx(static fn () => NewsAdmin::setSource($row, $lang, $mode, $discard, $uid, $expected));
        Audit::log($uid, 'set_source', 'news', $id, ['from' => $from, 'to' => $lang, 'mode' => $mode]);
        $pub = NewsAdmin::published(NewsAdmin::isPublic($row));
        json_out(['ok' => true, 'id' => $id, 'post' => NewsAdmin::editorData($id), 'publish' => $pub]);
    }

    default:
        fail('bad_action', 400);
}
