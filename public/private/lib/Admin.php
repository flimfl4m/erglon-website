<?php
// Shared prelude for /api/admin/*: noindex, setup token, signed-in user and role, CSRF + Origin on POST,
// paging, and small input helpers. Endpoints stay thin.
declare(strict_types=1);

final class Admin
{
    public const MAX_JSON = 1048576;

    public static function start(): void
    {
        header('X-Robots-Tag: noindex, nofollow');
        header('Cache-Control: no-store');
        if (Auth::setupRequired()) {
            Auth::ensureSetupToken();
        }
    }

    /** The signed-in user with at least $role ('editor' or 'owner'). */
    public static function user(string $role = 'editor', bool $allowPasswordChange = false): array
    {
        $u = Auth::user();
        if ($u === null) {
            fail('unauthorized', 401);
        }
        if ($u['must_change_password'] && !$allowPasswordChange) {
            fail('must_change_password', 403);
        }
        if ($role === 'owner' && $u['role'] !== 'owner') {
            fail('forbidden', 403);
        }
        return $u;
    }

    /** A POST from the admin app: same-origin, CSRF header, size limit. Returns the input. */
    public static function post(?array $u, int $max = self::MAX_JSON): array
    {
        if (strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? '')) !== 'POST') {
            json_out(['ok' => false, 'error' => 'method_not_allowed'], 405, ['Allow' => 'GET, POST']);
        }
        check_origin(true);
        if ($u !== null) {
            $sent = (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
            if ($sent === '' || !hash_equals((string) $u['csrf_token'], $sent)) {
                fail('csrf', 403);
            }
        }
        if (body_too_large($max)) {
            fail('too_large', 413);
        }
        // PHP drops the whole body when it is over post_max_size: say so instead of "bad action".
        if (!$_POST && !$_FILES && (int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 0
            && strpos(strtolower((string) ($_SERVER['CONTENT_TYPE'] ?? '')), 'multipart/form-data') === 0) {
            fail('too_large', 413);
        }
        return input();
    }

    public static function isPost(): bool
    {
        return allow_methods('GET', 'POST') === 'POST';
    }

    public static function action(array $in): string
    {
        $a = field($in, 'action', 40);
        return preg_match('/^[a-z_]{2,40}$/', $a) === 1 ? $a : '';
    }

    public static function id(array $in, string $name = 'id'): int
    {
        $v = $in[$name] ?? null;
        return (is_int($v) || (is_string($v) && preg_match('/^[0-9]{1,10}$/', $v) === 1)) ? (int) $v : 0;
    }

    public static function intQuery(string $name, int $default, int $min, int $max): int
    {
        $v = $_GET[$name] ?? null;
        $n = (is_string($v) && preg_match('/^[0-9]{1,9}$/', $v) === 1) ? (int) $v : $default;
        return max($min, min($max, $n));
    }

    /** [page, per, offset] from ?page=&per= */
    public static function paging(int $defaultPer = 25): array
    {
        $page = self::intQuery('page', 1, 1, 100000);
        $per = self::intQuery('per', $defaultPer, 5, 200);
        return [$page, $per, ($page - 1) * $per];
    }

    /** A LIKE pattern with the wildcards in the search text escaped. */
    public static function like(string $q): string
    {
        return '%' . strtr($q, ['\\' => '\\\\', '%' => '\\%', '_' => '\\_']) . '%';
    }

    public static function csvOut(string $filename, array $header, iterable $rows): void
    {
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="' . preg_replace('/[^a-z0-9._-]/i', '', $filename) . '"');
        header('Cache-Control: no-store');
        $out = fopen('php://output', 'w');
        fwrite($out, "\xEF\xBB\xBF");
        fputcsv($out, $header);
        foreach ($rows as $r) {
            // Cells that a spreadsheet would run as a formula start with a quote instead.
            fputcsv($out, array_map(static fn ($v) => is_string($v) && preg_match('/^[=+\-@\t\r]/', $v) === 1 ? "'" . $v : $v, $r));
        }
        fclose($out);
        exit;
    }

    /** The largest upload this PHP accepts, in bytes (upload_max_filesize and post_max_size). */
    public static function uploadLimit(): int
    {
        $bytes = static function (string $v): int {
            $v = trim($v);
            $n = (int) $v;
            $unit = strtolower(substr($v, -1));
            return $unit === 'g' ? $n * 1073741824 : ($unit === 'm' ? $n * 1048576 : ($unit === 'k' ? $n * 1024 : $n));
        };
        $up = $bytes((string) ini_get('upload_max_filesize'));
        $post = $bytes((string) ini_get('post_max_size'));
        return max(0, min($up > 0 ? $up : PHP_INT_MAX, $post > 0 ? $post - 65536 : PHP_INT_MAX));
    }

    /**
     * After any change that affects the public site: bump that part's revision and republish that part.
     * 'catalog' is products and categories (every caller from before the news), 'news' is news posts.
     */
    public static function changed(string $part = 'catalog'): array
    {
        if ($part === 'news') {
            bump_news_revision();
        } elseif ($part === 'catalog') {
            bump_catalog_revision();
        } else {
            throw new InvalidArgumentException('unknown part: ' . $part);
        }
        $r = Publisher::publishAll(true, [$part]);
        if (!$r['ok'] && ($r['error'] ?? '') !== 'inactive') {
            erg_log('publish', 'after admin change: ' . ($r['error'] ?? '?'));
        }
        return $r;
    }
}
