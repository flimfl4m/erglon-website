<?php
// A news post's pictures and attachments, like media.php for products. Every action checks the
// post's revision before a file is stored, so a stale tab never leaves files behind. Every answer is
// {ok, revision, publish, …}: the post's new revision, and the republish result when the post is on the website (else null).
// multipart POST action=upload_image {post_id, revision?, file}: a post without a cover gets the picture as its cover
// JSON POST action=set_cover {post_id, revision?, cover: picture id | null, cover_alt}
// JSON POST action=delete_image {id, post_id?, revision?}: when it was the cover, the post shows its date instead
// multipart POST action=add_attachment {post_id, revision?, label, file}: a PDF, DOC or DOCX without macros
// multipart POST action=replace_attachment {id, post_id?, revision?, file}
// JSON POST action=save_attachment {id, post_id?, revision?, label} | delete_attachment {id, post_id?, revision?}
// JSON POST action=attachments_order {post_id, revision?, order: [ids]}
// With post_id, the picture or attachment id must be one of that post's, else 404.
// 503 news_not_ready while the database has no news tables.
declare(strict_types=1);
require dirname(__DIR__) . '/bootstrap.php';
Admin::start();
$u = Admin::user();
$uid = (int) $u['id'];
allow_methods('POST');

$multipart = strpos(strtolower((string) ($_SERVER['CONTENT_TYPE'] ?? '')), 'multipart/form-data') === 0;
$in = Admin::post($u, $multipart ? Uploads::ATTACHMENT_MAX_BYTES + 65536 : Admin::MAX_JSON);
NewsAdmin::requireReady();
$action = Admin::action($in);

/** The post a change belongs to: 404 when there is none, 409 while it is in the Trash. */
function post_for_change(int $postId): array
{
    $row = NewsAdmin::requireRow($postId);
    if ($row['deleted_at'] !== null) {
        fail('trashed', 409);
    }
    return $row;
}

/**
 * A picture or attachment by its id: 404 when there is none, or when the request names another post. The editor
 * sends post_id, so an id from another post's list can never change that post.
 */
function item_of_post(string $table, array $in): array
{
    $item = db_one("SELECT * FROM $table WHERE id = ?", [Admin::id($in)]);
    $post = $in['post_id'] ?? null;
    if ($item === null || ($post !== null && $post !== '' && Admin::id($in, 'post_id') !== (int) $item['post_id'])) {
        fail('not_found', 404);
    }
    return $item;
}

/**
 * The writes of a change, in one transaction with the post's revision bump (checked against the revision the editor
 * loaded, when it sent one). On a conflict or an error, $undo first deletes the files this request stored.
 * @return array{0:int,1:mixed} [the new revision, what $fn returned]
 */
function write_change(int $postId, int $uid, ?int $expected, callable $fn, ?callable $undo = null): array
{
    try {
        $done = db_tx(static function () use ($postId, $uid, $expected, $fn): ?array {
            $rev = NewsAdmin::tryBump($postId, $uid, $expected);
            return $rev === null ? null : [$rev, $fn()];
        });
    } catch (Throwable $e) {
        if ($undo !== null) {
            $undo();
        }
        throw $e;
    }
    if ($done === null) {
        if ($undo !== null) {
            $undo();
        }
        fail('conflict', 409, ['revision' => (int) NewsAdmin::requireRow($postId)['revision']]);
    }
    return $done;
}

/** The post's cover as the editor shows it: an id that is not one of its pictures is no cover (it has no foreign key). */
function cover_state(int $postId, array $images): array
{
    $post = db_one('SELECT cover_image_id, cover_alt FROM news_posts WHERE id = ?', [$postId]) ?? [];
    $cover = (int) ($post['cover_image_id'] ?? 0);
    return [
        'cover_image_id' => $cover > 0 && in_array($cover, array_column($images, 'id'), true) ? $cover : null,
        'cover_alt' => (string) ($post['cover_alt'] ?? ''),
    ];
}

/** The entry with this id in a list the editor gets (NewsAdmin::images or attachments), or null. */
function by_id(array $list, int $id): ?array
{
    foreach ($list as $x) {
        if ($x['id'] === $id) {
            return $x;
        }
    }
    return null;
}

/** Store the uploaded attachment in the post's folder. A file that is not a PDF, DOC or DOCX without macros answers 422. */
function store_attachment(string $label, int $postId): array
{
    try {
        return Uploads::storeAttachment((string) $_FILES['file']['tmp_name'], $label, $postId);
    } catch (DomainException $e) {
        json_out(['ok' => false, 'errors' => ['file' => $e->getMessage()]], 422);
    }
}

/** The answer to a change. $row is the post as it was loaded: a post on the website is republished. */
function finish(array $row, int $revision, array $extra): void
{
    json_out(['ok' => true, 'revision' => $revision, 'publish' => NewsAdmin::published(NewsAdmin::isPublic($row))] + $extra);
}

switch ($action) {
    case 'upload_image': {
        $pid = Admin::id($in, 'post_id');
        $row = post_for_change($pid);
        if ((int) db_val('SELECT COUNT(*) FROM news_images WHERE post_id = ?', [$pid]) >= NewsAdmin::MAX_IMAGES) {
            json_out(['ok' => false, 'errors' => ['file' => 'too_many_images']], 422);
        }
        $problem = Uploads::fileProblem($_FILES['file'] ?? null, Uploads::IMAGE_MAX_BYTES);
        if ($problem !== '') {
            json_out(['ok' => false, 'errors' => ['file' => $problem]], $problem === 'too_large' ? 413 : 422);
        }
        $expected = NewsAdmin::expected($in);
        NewsAdmin::checkRevision($row, $expected);
        try {
            $img = Uploads::storeNewsImage((string) $_FILES['file']['tmp_name'], $pid);
        } catch (DomainException $e) {
            json_out(['ok' => false, 'errors' => ['file' => $e->getMessage()]], $e->getMessage() === 'gd_missing' ? 503 : 422);
        }
        [$rev, $imgId] = write_change($pid, $uid, $expected, static function () use ($pid, $img): int {
            $imgId = db_insert(
                "INSERT INTO news_images (post_id, path_base, ext, widths, width, height, sort_order, origin, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 'upload', NOW())",
                [$pid, $img['path_base'], $img['ext'], json_store($img['widths']), $img['width'], $img['height'],
                 (int) db_val('SELECT COALESCE(MAX(sort_order), -1) + 1 FROM news_images WHERE post_id = ?', [$pid])]
            );
            // A post without a cover of its own gets this picture, described by its title until someone writes an alt.
            $post = db_one('SELECT title, cover_image_id, cover_alt FROM news_posts WHERE id = ? FOR UPDATE', [$pid]) ?? [];
            $cover = (int) ($post['cover_image_id'] ?? 0);
            if ($cover === 0 || db_val('SELECT id FROM news_images WHERE id = ? AND post_id = ?', [$cover, $pid]) === null) {
                $alt = trim((string) ($post['cover_alt'] ?? ''));
                db_exec('UPDATE news_posts SET cover_image_id = ?, cover_alt = ? WHERE id = ?', [$imgId, $alt === '' ? (string) $post['title'] : $alt, $pid]);
            }
            return $imgId;
        }, static fn () => Uploads::deleteImageFiles(['origin' => 'upload', 'path_base' => $img['path_base']]));
        Audit::log($uid, 'upload_image', 'news', $pid, ['image' => $imgId, 'widths' => $img['widths']]);
        $images = NewsAdmin::images($pid);
        finish($row, $rev, ['image' => by_id($images, $imgId), 'images' => $images] + cover_state($pid, $images));
    }

    case 'set_cover': {
        $pid = Admin::id($in, 'post_id');
        $row = post_for_change($pid);
        $errors = [];
        $cover = null;
        if (($in['cover'] ?? null) !== null) {
            $cover = Admin::id($in, 'cover');
            if (db_val('SELECT id FROM news_images WHERE id = ? AND post_id = ?', [$cover, $pid]) === null) {
                $errors['cover'] = 'invalid';
            }
        }
        $alt = NewsInput::line($in['cover_alt'] ?? '', NewsInput::COVER_ALT_MAX);
        if ($cover !== null && $alt === '') {
            $errors['cover_alt'] = 'required';
        } elseif ($cover !== null && mb_strlen($alt, 'UTF-8') > NewsInput::COVER_ALT_MAX) {
            $errors['cover_alt'] = 'too_long';
        }
        if ($errors) {
            json_out(['ok' => false, 'errors' => $errors], 422);
        }
        // No cover: the post shows its date, and an alt text would describe nothing.
        [$rev] = write_change($pid, $uid, NewsAdmin::expected($in), static function () use ($pid, $cover, $alt): void {
            db_exec('UPDATE news_posts SET cover_image_id = ?, cover_alt = ? WHERE id = ?', [$cover, $cover === null ? null : $alt, $pid]);
        });
        Audit::log($uid, 'set_cover', 'news', $pid, ['image' => $cover]);
        $images = NewsAdmin::images($pid);
        finish($row, $rev, ['images' => $images] + cover_state($pid, $images));
    }

    case 'delete_image': {
        $img = item_of_post('news_images', $in);
        $pid = (int) $img['post_id'];
        $row = post_for_change($pid);
        [$rev] = write_change($pid, $uid, NewsAdmin::expected($in), static function () use ($pid, $img): void {
            db_exec('DELETE FROM news_images WHERE id = ?', [(int) $img['id']]);
            // No other picture becomes the cover by itself.
            db_exec('UPDATE news_posts SET cover_image_id = NULL, cover_alt = NULL WHERE id = ? AND cover_image_id = ?', [$pid, (int) $img['id']]);
        });
        if ((int) db_val('SELECT COUNT(*) FROM news_images WHERE path_base = ?', [$img['path_base']]) === 0) {
            Uploads::deleteImageFiles($img);
        }
        Audit::log($uid, 'delete_image', 'news', $pid, ['image' => (int) $img['id']]);
        $images = NewsAdmin::images($pid);
        finish($row, $rev, ['images' => $images] + cover_state($pid, $images));
    }

    case 'add_attachment': {
        $pid = Admin::id($in, 'post_id');
        $row = post_for_change($pid);
        [$label, $labelProblem] = NewsInput::label($in['label'] ?? '');
        $errors = $labelProblem !== '' ? ['label' => $labelProblem] : [];
        if ((int) db_val('SELECT COUNT(*) FROM news_attachments WHERE post_id = ?', [$pid]) >= NewsAdmin::MAX_ATTACHMENTS) {
            $errors['file'] = 'too_many_attachments';
        } else {
            $problem = Uploads::fileProblem($_FILES['file'] ?? null, Uploads::ATTACHMENT_MAX_BYTES);
            if ($problem !== '') {
                $errors['file'] = $problem;
            }
        }
        if ($errors) {
            json_out(['ok' => false, 'errors' => $errors], ($errors['file'] ?? '') === 'too_large' ? 413 : 422);
        }
        $expected = NewsAdmin::expected($in);
        NewsAdmin::checkRevision($row, $expected);
        $file = store_attachment($label, $pid);
        [$rev, $attId] = write_change($pid, $uid, $expected, static fn (): int => db_insert(
            "INSERT INTO news_attachments (post_id, label, label_i18n, file_path, ext, file_bytes, sort_order, origin, created_at)
             VALUES (?, ?, NULL, ?, ?, ?, ?, 'upload', NOW())",
            [$pid, $label, $file['file_path'], $file['ext'], $file['file_bytes'],
             (int) db_val('SELECT COALESCE(MAX(sort_order), -1) + 1 FROM news_attachments WHERE post_id = ?', [$pid])]
        ), static fn () => Uploads::deleteAttachmentFile(['origin' => 'upload', 'file_path' => $file['file_path']]));
        Audit::log($uid, 'add_attachment', 'news', $pid, ['attachment' => $attId, 'label' => $label]);
        $list = NewsAdmin::attachments($pid, (string) $row['body_md']);
        finish($row, $rev, ['attachment' => by_id($list, $attId), 'attachments' => $list]);
    }

    case 'replace_attachment': {
        $att = item_of_post('news_attachments', $in);
        $pid = (int) $att['post_id'];
        $row = post_for_change($pid);
        $problem = Uploads::fileProblem($_FILES['file'] ?? null, Uploads::ATTACHMENT_MAX_BYTES);
        if ($problem !== '') {
            json_out(['ok' => false, 'errors' => ['file' => $problem]], $problem === 'too_large' ? 413 : 422);
        }
        $expected = NewsAdmin::expected($in);
        NewsAdmin::checkRevision($row, $expected);
        // The new file is named after the label, as when it was added.
        $file = store_attachment((string) $att['label'], $pid);
        $undo = static fn () => Uploads::deleteAttachmentFile(['origin' => 'upload', 'file_path' => $file['file_path']]);
        [$rev, $replaced] = write_change($pid, $uid, $expected, static fn (): bool => db_exec(
            "UPDATE news_attachments SET file_path = ?, ext = ?, file_bytes = ?, origin = 'upload' WHERE id = ? AND post_id = ?",
            [$file['file_path'], $file['ext'], $file['file_bytes'], (int) $att['id'], $pid]
        ) > 0, $undo);
        if (!$replaced) {
            // Deleted in the meantime by someone who did not send a revision either.
            $undo();
            fail('not_found', 404);
        }
        // The old file goes when no attachment uses it any more. Files from the old website (/files/) always stay.
        if ((int) db_val('SELECT COUNT(*) FROM news_attachments WHERE file_path = ?', [$att['file_path']]) === 0) {
            Uploads::deleteAttachmentFile($att);
        }
        Audit::log($uid, 'replace_attachment', 'news', $pid, ['attachment' => (int) $att['id']]);
        $list = NewsAdmin::attachments($pid, (string) $row['body_md']);
        finish($row, $rev, ['attachment' => by_id($list, (int) $att['id']), 'attachments' => $list]);
    }

    case 'save_attachment': {
        $att = item_of_post('news_attachments', $in);
        $pid = (int) $att['post_id'];
        $row = post_for_change($pid);
        [$label, $problem] = NewsInput::label($in['label'] ?? '');
        if ($problem !== '') {
            json_out(['ok' => false, 'errors' => ['label' => $problem]], 422);
        }
        [$rev] = write_change($pid, $uid, NewsAdmin::expected($in), static function () use ($att, $label): void {
            db_exec('UPDATE news_attachments SET label = ? WHERE id = ?', [$label, (int) $att['id']]);
        });
        Audit::log($uid, 'update_attachment', 'news', $pid, ['attachment' => (int) $att['id'], 'label' => $label]);
        $list = NewsAdmin::attachments($pid, (string) $row['body_md']);
        finish($row, $rev, ['attachment' => by_id($list, (int) $att['id']), 'attachments' => $list]);
    }

    case 'delete_attachment': {
        $att = item_of_post('news_attachments', $in);
        $pid = (int) $att['post_id'];
        $row = post_for_change($pid);
        [$rev] = write_change($pid, $uid, NewsAdmin::expected($in), static function () use ($att): void {
            db_exec('DELETE FROM news_attachments WHERE id = ?', [(int) $att['id']]);
        });
        if ((int) db_val('SELECT COUNT(*) FROM news_attachments WHERE file_path = ?', [$att['file_path']]) === 0) {
            Uploads::deleteAttachmentFile($att);
        }
        Audit::log($uid, 'delete_attachment', 'news', $pid, ['attachment' => (int) $att['id'], 'label' => $att['label']]);
        finish($row, $rev, ['attachments' => NewsAdmin::attachments($pid, (string) $row['body_md'])]);
    }

    case 'attachments_order': {
        $pid = Admin::id($in, 'post_id');
        $row = post_for_change($pid);
        $have = array_map('intval', array_column(db_all('SELECT id FROM news_attachments WHERE post_id = ? ORDER BY sort_order, id', [$pid]), 'id'));
        $sent = $in['order'] ?? null;
        $order = is_array($sent) && array_is_list($sent) && count($sent) <= NewsAdmin::MAX_ATTACHMENTS
            ? array_map(static fn (mixed $v): int => is_int($v) || (is_string($v) && ctype_digit($v)) ? (int) $v : 0, $sent)
            : null;
        // Every id must be one of the post's attachments, once.
        if ($order === null || array_diff($order, $have) !== [] || count(array_unique($order)) !== count($order)) {
            fail('invalid', 400);
        }
        // Attachments the list leaves out follow, in their order.
        $order = array_merge($order, array_values(array_diff($have, $order)));
        [$rev] = write_change($pid, $uid, NewsAdmin::expected($in), static function () use ($order, $pid): void {
            foreach ($order as $i => $attId) {
                db_exec('UPDATE news_attachments SET sort_order = ? WHERE id = ? AND post_id = ?', [$i, $attId, $pid]);
            }
        });
        Audit::log($uid, 'reorder_attachments', 'news', $pid, ['order' => $order]);
        finish($row, $rev, ['attachments' => NewsAdmin::attachments($pid, (string) $row['body_md'])]);
    }

    default:
        fail('bad_action', 400);
}
