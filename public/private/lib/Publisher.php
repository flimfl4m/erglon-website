<?php
// Database pages as static files. Templates and strings come from the build
// (private/templates, private/i18n, private/build.json); PHP fills tokens and slots and writes two parts:
// - catalog: product/<slug>/index.html, <lang>/product/<slug>/index.html, products/index.html (+ per language) and
//   sitemap-products.xml;
// - news: <slug>/index.html and <lang>/<slug>/index.html for every published post (7 per post), news/index.html
//   (+ per language) and sitemap-news.xml.
// A part that fails never stops the other. Missing news tables (a database before the news migrations) leave the news
// pages as they are. It deletes only files it recorded writing, never a reserved name, never outside the site folder,
// and it is inactive without private/build.json (the development server). It republishes on a new build, when the
// catalogue or news revision changes (an admin save, a migration, Set up), and when Deploy's health check
// (?deploy-check) finds a recorded file missing or changed.
declare(strict_types=1);

final class Publisher
{
    /** This build id has been fully published: every part ran and none failed. */
    private const MARKER = 'published-build.txt';
    /** {build, at, revisions: {catalog, news}, parts: {catalog, news}, files: {path: sha1}} */
    private const RECORD = 'published.json';
    /** A small copy of the record's revisions, read on every request. */
    private const REVS = 'published-revisions.json';
    /** "<build id>|<unix time>" of the last failed run: visitors' syncs wait a minute before trying again. */
    private const FAILED = 'publish-failed.txt';
    /** "<build id>|<unix time>" of the last deploy check that verified the files: at most one a minute. */
    private const VERIFIED = 'publish-verified.txt';
    private const LOCK = 'publish.lock';
    public const PARTS = ['catalog', 'news'];
    /**
     * What the publisher may write: a product page, the catalogue, the news page, a post page (one slug-shaped folder,
     * checked against the reserved names in pageKind) and the two sitemaps.
     */
    private const PAGE_RE = '~^(?:(?:fr|de|uk|it|es|bg)/)?(?:product/[a-z0-9][a-z0-9-]{0,80}/|products/|news/|[a-z0-9][a-z0-9-]{0,119}/)index\.html$|^sitemap-(?:products|news)\.xml$~D';
    private const PART_OF = ['product' => 'catalog', 'catalog' => 'catalog', 'sitemap-products' => 'catalog',
        'post' => 'news', 'news' => 'news', 'sitemap-news' => 'news'];
    /** Pages that go when their product or post goes; the lists and the sitemaps are only ever rewritten. */
    private const DELETABLE = ['product', 'post'];
    private const POST_SLOTS = ['head', 'data', 'note', 'cover', 'body', 'files'];
    private const NEWS_SLOTS = ['head', 'data', 'news'];
    private const URLSET = '<?xml version="1.0" encoding="UTF-8"?>' . "\n"
        . '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">' . "\n";

    /** The folder the site is served from (the request's document root, as 9.1 asks), else the API's parent. */
    public static function siteRoot(): string
    {
        $file = (string) ($_SERVER['SCRIPT_FILENAME'] ?? '');
        $name = (string) ($_SERVER['SCRIPT_NAME'] ?? '');
        if ($file !== '' && $name !== '' && str_ends_with($file, $name)) {
            $root = substr($file, 0, -strlen($name));
            if ($root !== '' && is_dir($root . '/private') && realpath($root . '/private') === realpath(ERG_PRIVATE)) {
                return rtrim($root, '/');
            }
        }
        return ERG_SITE_ROOT;
    }

    public static function build(): ?array
    {
        static $build = false;
        if ($build === false) {
            $file = ERG_PRIVATE . '/build.json';
            $data = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;
            $build = is_array($data) && is_string($data['id'] ?? null) ? $data : null;
        }
        return $build;
    }

    public static function active(): bool
    {
        return self::build() !== null;
    }

    private static function stateFile(string $name): string
    {
        return state_dir() . '/' . $name;
    }

    /** A state file's trimmed content, or '' when there is none. */
    private static function readState(string $name): string
    {
        $f = ERG_PRIVATE . '/state/' . $name;
        return is_file($f) ? trim((string) @file_get_contents($f)) : '';
    }

    /** The record of the last run, or [] before the first. */
    private static function record(): array
    {
        return json_decode_array(self::readState(self::RECORD));
    }

    /** Every template and string file the build lists is on disk with the listed hash (no half-uploaded build). */
    private static function buildComplete(array $build): bool
    {
        foreach (['templates' => 'templates', 'i18n' => 'i18n'] as $key => $dir) {
            $list = $build[$key] ?? null;
            if (!is_array($list) || !$list) {
                return false;
            }
            foreach ($list as $name => $sha) {
                if (preg_match('/^[a-z]+\.?[a-z]*\.?(html|json)$/', (string) $name) !== 1) {
                    return false;
                }
                $f = ERG_PRIVATE . '/' . $dir . '/' . $name;
                if (!is_file($f) || sha1_file($f) !== $sha) {
                    return false;
                }
            }
        }
        return true;
    }

    /**
     * What a site-relative path the publisher writes is: product, catalog, post, news, sitemap-products or
     * sitemap-news; null when it may not write it. A post is one slug-shaped folder, with or without a language, whose
     * name the site doesn't use itself: fr/, news/, admin/, x-template/ … are never posts.
     */
    public static function pageKind(string $rel): ?string
    {
        if (preg_match(self::PAGE_RE, $rel) !== 1) {
            return null;
        }
        if ($rel === 'sitemap-products.xml' || $rel === 'sitemap-news.xml') {
            return substr($rel, 0, -4);
        }
        $rest = substr($rel, 0, -strlen('/index.html'));
        if (preg_match('~^(?:fr|de|uk|it|es|bg)/(.+)$~D', $rest, $m) === 1) {
            $rest = $m[1];
        }
        if ($rest === 'products') {
            return 'catalog';
        }
        if ($rest === 'news') {
            return 'news';
        }
        if (str_starts_with($rest, 'product/')) {
            return 'product';
        }
        return post_slug_reserved($rest) ? null : 'post';
    }

    /**
     * Cheap check on every API request (one marker read, one settings query, one small JSON read). Republishes every
     * part once per new build, and the parts whose revision changed since they were published (an admin save
     * elsewhere, a migration, Set up). With $deployCheck (Deploy's health check, after the upload and the removal of
     * stale files), at most once a minute per build, it also verifies that every recorded file is on disk as written.
     * Never throws past the caller's catch.
     */
    public static function syncIfNeeded(bool $deployCheck = false): void
    {
        $build = self::build();
        if ($build === null) {
            return;
        }
        $id = $build['id'];
        // The health check has 15 seconds: it may wait up to 5 in all for a publish a visitor started during the
        // upload. Visitors' syncs never wait.
        $until = microtime(true) + ($deployCheck ? 5.0 : 0.0);
        if (self::readState(self::MARKER) !== $id) {
            if (!self::recentlyFailed($id) && self::buildComplete($build)) {
                self::publishAll(false, null, self::left($until));
            }
            return;
        }
        $now = self::currentRevisions();
        if ($now !== null) {
            $done = self::recordedRevisions();
            $parts = array_values(array_filter(self::PARTS, static fn (string $p): bool => $now[$p] !== $done[$p]));
            if ($parts && !self::recentlyFailed($id) && self::buildComplete($build)) {
                self::publishAll(false, $parts, self::left($until));
            }
            // The deploy check goes on to verify: the build's own copies may have replaced pages of the other part.
            if ($parts && !$deployCheck) {
                return;
            }
        }
        if ($deployCheck && self::buildComplete($build) && self::verifyDue($id)) {
            self::heal($until);
        }
    }

    /** Seconds left until $until (a microtime), never below 0. */
    private static function left(float $until): float
    {
        return max(0.0, $until - microtime(true));
    }

    /** The last run of this build failed less than a minute ago. */
    private static function recentlyFailed(string $id): bool
    {
        [$failedId, $at] = array_pad(explode('|', self::readState(self::FAILED), 2), 2, '0');
        return $failedId === $id && time() - (int) $at < 60;
    }

    /**
     * The catalog_revision and news_revision settings, one query; an absent row counts as 0. Null when the database
     * can't tell (it is down, or has no settings table yet).
     * @return array{catalog:int,news:int}|null
     */
    private static function currentRevisions(): ?array
    {
        try {
            $rows = db_all("SELECT name, value FROM settings WHERE name IN ('catalog_revision', 'news_revision')");
        } catch (Throwable $e) {
            return null;
        }
        $revs = ['catalog' => 0, 'news' => 0];
        foreach ($rows as $r) {
            $revs[$r['name'] === 'news_revision' ? 'news' : 'catalog'] = (int) $r['value'];
        }
        return $revs;
    }

    /**
     * The revisions the last runs published, per part; -1 when unknown (a record from before revisions), which
     * publishes that part again.
     * @return array{catalog:int,news:int}
     */
    private static function recordedRevisions(): array
    {
        $revs = json_decode_array(self::readState(self::REVS));
        if (!$revs) {
            $record = self::record();
            $revs = is_array($record['revisions'] ?? null) ? $record['revisions'] : [];
        }
        $out = [];
        foreach (self::PARTS as $p) {
            $out[$p] = is_int($revs[$p] ?? null) ? $revs[$p] : -1;
        }
        return $out;
    }

    /** At most once a minute per build; the first check of a new build id always runs. The time is written before verifying. */
    private static function verifyDue(string $buildId): bool
    {
        [$verifiedId, $at] = array_pad(explode('|', self::readState(self::VERIFIED), 2), 2, '0');
        if ($verifiedId === $buildId && time() - (int) $at < 60) {
            return false;
        }
        write_atomic(self::stateFile(self::VERIFIED), $buildId . '|' . time());
        return true;
    }

    /**
     * The deploy check's self-heal: Deploy removes the files the last deploy had and this one hasn't (the post pages
     * the old build prerendered) and uploads the build's own copies of some (news/index.html, the sitemaps), after a
     * visitor's request may already have published this build. Verifies under the lock, so a publish that is running
     * finishes first, then republishes the parts that need it. Waits for the lock until $until (a microtime) at most.
     */
    private static function heal(float $until): void
    {
        $fh = @fopen(self::stateFile(self::LOCK), 'c');
        if ($fh === false) {
            return;
        }
        $parts = [];
        try {
            if (!self::lock($fh, false, self::left($until))) {
                return;
            }
            try {
                $parts = self::verify(self::siteRoot());
            } finally {
                flock($fh, LOCK_UN);
            }
        } finally {
            fclose($fh);
        }
        if ($parts) {
            erg_log('publish', 'deploy check: republishing ' . implode(', ', $parts));
            $r = self::publishAll(false, $parts, self::left($until));
            if (!$r['ok']) {
                erg_log('publish', 'deploy check: ' . ($r['error'] ?? '?'));
            }
        }
    }

    /**
     * The parts with a recorded file missing or changed on disk, or left unavailable or failed by their last run.
     * @return string[]
     */
    private static function verify(string $root): array
    {
        $record = self::record();
        $need = [];
        foreach ((is_array($record['files'] ?? null) ? $record['files'] : []) as $rel => $sha) {
            $kind = self::pageKind((string) $rel);
            if ($kind === null || isset($need[self::PART_OF[$kind]])) {
                continue;
            }
            $abs = $root . '/' . $rel;
            if (!is_file($abs) || @sha1_file($abs) !== $sha) {
                $need[self::PART_OF[$kind]] = true;
            }
        }
        $states = is_array($record['parts'] ?? null) ? $record['parts'] : [];
        foreach (self::PARTS as $p) {
            if (in_array($states[$p] ?? 'ok', ['unavailable', 'failed'], true)) {
                $need[$p] = true;
            }
        }
        return array_values(array_filter(self::PARTS, static fn (string $p): bool => isset($need[$p])));
    }

    /**
     * Takes the publish lock: waits for it ($wait), else tries every 250 ms for $patience seconds (0: once).
     * @param resource $fh
     */
    private static function lock($fh, bool $wait, float $patience): bool
    {
        if ($wait) {
            return flock($fh, LOCK_EX);
        }
        $until = microtime(true) + $patience;
        while (!flock($fh, LOCK_EX | LOCK_NB)) {
            if (microtime(true) + 0.25 > $until) {
                return false;
            }
            usleep(250000);
        }
        return true;
    }

    /**
     * Rewrite the pages of some parts (default: every part); remove pages no longer published. A part that throws is
     * 'failed' and leaves its pages as they were; missing news tables make the news part 'unavailable', which is no
     * failure. The marker is written only after a run of every part with none failed.
     * @param bool $wait wait for a running publish (admin, dashboard) or not (visitors' syncs)
     * @param string[]|null $parts 'catalog' and/or 'news'; null for every part
     * @param float $patience without $wait: keep trying the lock this many seconds (the deploy check)
     * @return array{ok:bool,error?:string,ms?:int,written?:int,unchanged?:int,removed?:int,products?:int,posts?:int,post_errors?:int,parts?:array<string,string>}
     */
    public static function publishAll(bool $wait = true, ?array $parts = null, float $patience = 0.0): array
    {
        $build = self::build();
        if ($build === null) {
            return ['ok' => false, 'error' => 'inactive'];
        }
        $parts = $parts === null ? self::PARTS : array_values(array_intersect(self::PARTS, $parts));
        if (!$parts) {
            throw new InvalidArgumentException('publishAll: no part to publish');
        }
        $root = self::siteRoot();
        if (!is_writable($root)) {
            erg_log('publish', 'site folder not writable: static publishing unavailable');
            self::markFailed($build['id']);
            return ['ok' => false, 'error' => 'not_writable'];
        }
        $fh = @fopen(self::stateFile(self::LOCK), 'c');
        if ($fh === false) {
            return ['ok' => false, 'error' => 'lock'];
        }
        if (!self::lock($fh, $wait, $patience)) {
            fclose($fh);
            return ['ok' => false, 'error' => 'busy'];
        }
        $t0 = microtime(true);
        try {
            $result = self::run($root, $build, $parts);
            $ms = (int) round((microtime(true) - $t0) * 1000);
            $failed = array_values(array_filter($parts, static fn (string $p): bool => $result['parts'][$p] === 'failed'));
            if (!$failed) {
                if (count($parts) === count(self::PARTS)) {
                    write_atomic(self::stateFile(self::MARKER), $build['id']);
                }
                @unlink(self::stateFile(self::FAILED));
                return ['ok' => true, 'ms' => $ms] + $result;
            }
            self::markFailed($build['id']);
            return ['ok' => false, 'error' => count($failed) > 1 ? 'failed' : $failed[0] . '_failed', 'ms' => $ms] + $result;
        } catch (Throwable $e) {
            erg_log('publish', $e);
            self::markFailed($build['id']);
            return ['ok' => false, 'error' => 'failed'];
        } finally {
            flock($fh, LOCK_UN);
            fclose($fh);
        }
    }

    private static function markFailed(string $id): void
    {
        try {
            write_atomic(self::stateFile(self::FAILED), $id . '|' . time());
        } catch (Throwable $e) {
            // nothing more to do
        }
    }

    /** A template of the build; it must hold every one of $slots, else the part that needs it fails. */
    private static function template(string $name, string $lang, array $slots = ['head', 'data']): string
    {
        $f = ERG_PRIVATE . '/templates/' . $name . '.' . $lang . '.html';
        $tpl = is_file($f) ? (string) file_get_contents($f) : '';
        if ($tpl === '') {
            throw new RuntimeException('template missing or incomplete: ' . $name . '.' . $lang);
        }
        foreach ($slots as $slot) {
            if (strpos($tpl, '<!--slot:' . $slot . '-->') === false) {
                throw new RuntimeException('template missing or incomplete: ' . $name . '.' . $lang . ' has no <!--slot:' . $slot . '-->');
            }
        }
        return $tpl;
    }

    private static function dataScript(array $data): string
    {
        return '<script type="application/json" id="page-data">' . json_for_html($data) . '</script>';
    }

    /** One product page from the template. */
    /** The hero's mark for a product without a picture: exactly what Product.tsx renders then. */
    public const NO_IMAGE = '<span class="product-hero__noimg mono" aria-hidden="true">ERGLON</span>';

    public static function productPage(string $tpl, array $p, array $docs, array $related, string $lang): string
    {
        $path = Render::productPath($lang, $p['slug']);
        $img = $p['image'];
        // The page hydrates: React attaches to this HTML using the page data (#page-data), so the hero must be what
        // Product.tsx renders from that data. Without a picture: the plain mark, and no picture preloaded. Without
        // highlights: no list. Chips beyond the product's highlights are dropped, not left empty.
        if (!$img) {
            $tpl = (string) preg_replace('#<link rel="preload" as="image" imageSrcSet="%%IMG_SRCSET%%"[^>]*>#', '', $tpl, 1);
            $tpl = (string) preg_replace('#<img src="%%IMG_SRC%%"[^>]*>#', self::NO_IMAGE, $tpl, 1);
        }
        $highlights = array_values(array_slice($p['highlights'], 0, 6));
        if (!$highlights) {
            $tpl = (string) preg_replace('#<ul class="chips product-hero__chips">(?:<li class="chip">%%HL\d%%</li>)+</ul>#', '', $tpl, 1);
        }
        $tokens = [
            '%%PAGE_PATH%%' => e($path),
            '%%SLUG%%' => e($p['slug']),
            '%%NAME%%' => e($p['name']),
            '%%SUMMARY%%' => e($p['summary']),
            '%%SKU%%' => e($p['sku'] ?? ''),
            '%%CATEGORY_SLUG%%' => e($p['category']['slug']),
            '%%CATEGORY%%' => e($p['category']['name']),
            '%%IMG_SRC%%' => e($img ? $img['src'] : Render::PLACEHOLDER),
            '%%IMG_SRCSET%%' => e($img ? $img['srcset'] : Render::PLACEHOLDER), // never empty: an empty srcset makes the hero's preload invalid
            '%%IMG_ALT%%' => e($img ? ($img['alt'] !== '' ? $img['alt'] : $p['name']) : ''),
            '%%IMG_W%%' => (string) ($img ? $img['w'] : 800),
            '%%IMG_H%%' => (string) ($img ? $img['h'] : 800),
            '/product/x-template/' => '/product/' . $p['slug'] . '/',
            '<!--slot:head-->' => Render::productHead($p, $lang, self::ogImageFor($p)),
            '<!--slot:actions-->' => Render::heroActions(Render::datasheet($docs, $lang), $lang),
            '<!--slot:details-->' => Render::details($p, $docs, $related, $lang),
            '<!--slot:data-->' => self::dataScript(Render::productData($p, $docs, $lang, false)),
        ];
        for ($i = 0; $i < 6; $i++) {
            $tokens['<li class="chip">%%HL' . ($i + 1) . '%%</li>'] = isset($highlights[$i]) ? '<li class="chip">' . e($highlights[$i]) . '</li>' : '';
        }
        // strtr never rescans what it inserted, so product text can't smuggle in a token or a slot.
        return strtr($tpl, $tokens);
    }

    private static function ogImageFor(array $p): ?string
    {
        if (!$p['image']) {
            return null;
        }
        $og = $p['image']['og'];
        return is_file(self::siteRoot() . $og) ? $og : $p['image']['large'];
    }

    public static function catalogPage(string $tpl, array $catalog, string $lang): string
    {
        $data = [
            'kind' => 'catalog',
            'lang' => $lang,
            'revision' => Catalog::revision(),
            'categories' => array_map(static fn ($c) => ['slug' => $c['slug'], 'name' => $c['name'], 'count' => $c['count'], 'notePath' => $c['notePath'], 'cardsHtml' => ''], $catalog['categories']),
        ];
        return strtr($tpl, [
            '%%PAGE_PATH%%' => e(Render::url($lang, '/products/')),
            '<!--slot:head-->' => Render::catalogHead($lang),
            '<!--slot:catalog-->' => $catalog['html'],
            '<!--slot:data-->' => self::dataScript($data),
        ]);
    }

    /**
     * One post page in one language ($v from News::view). The page hydrates: the tokens and the page data carry the
     * same values, and the four blocks are read back from their wrappers, so the page data leaves them out. strtr
     * never rescans what it inserted, so post text can't smuggle in a token or a slot.
     */
    public static function postPage(string $tpl, array $v): string
    {
        // The slug goes into paths as it is ('/x-template/'): only a post slug may.
        if (!post_slug_ok((string) $v['slug'])) {
            throw new InvalidArgumentException('postPage: not a post slug');
        }
        $b = Render::postBlocks($v);
        return strtr($tpl, [
            '%%PAGE_PATH%%' => e(Render::postUrl($v['lang'], $v['slug'])),
            '%%SLUG%%' => e($v['slug']),
            '%%TITLE%%' => e($v['title']),
            '%%DATE_ISO%%' => e($v['date']),
            '%%DATE%%' => e($v['dateText']),
            '%%TEXT_LANG%%' => e($v['textLang']),
            '/x-template/' => '/' . $v['slug'] . '/',
            '<!--slot:head-->' => Render::postHead($v),
            '<!--slot:note-->' => $b['noteHtml'],
            '<!--slot:cover-->' => $b['coverHtml'],
            '<!--slot:body-->' => $b['bodyHtml'],
            '<!--slot:files-->' => $b['filesHtml'],
            '<!--slot:data-->' => self::dataScript(Render::postData($v)),
        ]);
    }

    /** The news page in one language: $cards are the posts' views, newest first. The list is read back from [data-news]. */
    public static function newsPage(string $tpl, string $lang, array $cards, int $revision): string
    {
        return strtr($tpl, [
            '%%PAGE_PATH%%' => e(Render::url($lang, '/news/')),
            '<!--slot:head-->' => Render::newsHead($lang),
            '<!--slot:news-->' => Render::newsList($lang, $cards),
            '<!--slot:data-->' => self::dataScript(Render::newsData($lang, $revision, count($cards))),
        ]);
    }

    /**
     * One run under the lock. The revisions are read before any data, so a change made during the run publishes
     * once more. Each requested part writes through $put, which refuses any path that isn't that part's; then the
     * record is reconciled, stale pages removed, and the record and the revisions written.
     * @param string[] $parts
     */
    private static function run(string $root, array $build, array $parts): array
    {
        $revs = self::currentRevisions();
        $old = self::record();
        $oldFiles = is_array($old['files'] ?? null) ? $old['files'] : [];
        $oldRevs = is_array($old['revisions'] ?? null) ? $old['revisions'] : [];
        $oldParts = is_array($old['parts'] ?? null) ? $old['parts'] : [];

        $files = [];
        $written = 0;
        $unchanged = 0;
        $put = static function (string $part, string $relPath, string $content) use ($root, &$files, &$written, &$unchanged): void {
            $kind = self::pageKind($relPath);
            if ($kind === null || self::PART_OF[$kind] !== $part) {
                throw new RuntimeException('refusing to write ' . $relPath);
            }
            $abs = $root . '/' . $relPath;
            $sha = sha1($content);
            if (is_file($abs) && sha1_file($abs) === $sha) {
                $unchanged++;
            } else {
                write_atomic($abs, $content);
                $written++;
            }
            $files[$relPath] = $sha;
        };

        $states = [];
        $carry = [];
        $products = 0;
        $posts = 0;
        foreach (self::PARTS as $part) {
            if (!in_array($part, $parts, true)) {
                $states[$part] = 'skipped';
                continue;
            }
            try {
                if ($part === 'catalog') {
                    $products = self::publishCatalog($build, $put);
                } else {
                    [$posts, $kept] = self::publishNews($put, $revs['news'] ?? 0);
                    $carry = array_merge($carry, $kept);
                }
                $states[$part] = 'ok';
            } catch (NewsUnavailable $e) {
                erg_log('publish', $part . ' part unavailable: ' . $e->getMessage());
                $states[$part] = 'unavailable';
            } catch (Throwable $e) {
                erg_log('publish', $part . ' part failed: ' . get_class($e) . ': ' . $e->getMessage() . ' @ ' . basename($e->getFile()) . ':' . $e->getLine());
                $states[$part] = 'failed';
            }
        }

        $plan = self::reconcile($oldFiles, $files, $states, $carry);
        $removed = 0;
        foreach ($plan['delete'] as $relPath) {
            $abs = $root . '/' . $relPath;
            if (is_file($abs) && @unlink($abs)) {
                $removed++;
            }
            // Empty folders answer 403 under Options -Indexes: remove them up to (not including) the root.
            $dir = dirname($abs);
            while (strlen($dir) > strlen($root) && is_dir($dir) && count((array) @scandir($dir)) === 2) {
                @rmdir($dir);
                $dir = dirname($dir);
            }
        }

        // A part that ran (ok, or unavailable until the migrations bump its revision) records the revision it saw; a
        // failed or skipped one keeps the last, so the next sync tries it again only when that differs.
        $revisions = [];
        $partStates = [];
        foreach (self::PARTS as $p) {
            $ran = $states[$p] === 'ok' || $states[$p] === 'unavailable';
            $revisions[$p] = $ran ? ($revs[$p] ?? -1) : (is_int($oldRevs[$p] ?? null) ? $oldRevs[$p] : -1);
            $partStates[$p] = $states[$p] !== 'skipped' ? $states[$p] : (is_string($oldParts[$p] ?? null) ? $oldParts[$p] : 'ok');
        }
        write_atomic(self::stateFile(self::RECORD), json_store([
            'build' => $build['id'], 'at' => now_utc(), 'revisions' => $revisions, 'parts' => $partStates, 'files' => $plan['files'],
        ]));
        write_atomic(self::stateFile(self::REVS), json_store($revisions));
        return ['written' => $written, 'unchanged' => $unchanged, 'removed' => $removed, 'products' => $products, 'posts' => $posts,
            'post_errors' => count($carry), 'parts' => $states];
    }

    /**
     * The record after a run, and what to delete. Pure.
     * - Files of a part that was skipped, unavailable or failed are carried forward unchanged and never deleted.
     * - Paths in $carry (post pages that failed to render) are carried forward.
     * - An old file of an 'ok' part that was not rewritten is deleted if it is a product or post page.
     * - An old path that pageKind() no longer accepts (a slug that became a reserved name) is forgotten, never deleted:
     *   it is the build's own file now.
     * @param array<string,string> $old the last record's files
     * @param array<string,string> $new the files this run wrote
     * @param array<string,string> $states per part: ok, unavailable, failed or skipped
     * @param string[] $carry
     * @return array{files: array<string,string>, delete: string[]}
     */
    public static function reconcile(array $old, array $new, array $states, array $carry): array
    {
        $files = $new;
        $delete = [];
        $keep = array_flip($carry);
        foreach ($old as $rel => $sha) {
            $rel = (string) $rel;
            if (isset($files[$rel])) {
                continue;
            }
            $kind = self::pageKind($rel);
            if ($kind === null) {
                continue;
            }
            if (($states[self::PART_OF[$kind]] ?? 'skipped') !== 'ok' || isset($keep[$rel])) {
                $files[$rel] = is_string($sha) ? $sha : '';
                continue;
            }
            if (in_array($kind, self::DELETABLE, true)) {
                $delete[] = $rel;
            }
        }
        return ['files' => $files, 'delete' => $delete];
    }

    /** The catalogue part: every product page in every language, the catalogue pages and sitemap-products.xml. */
    private static function publishCatalog(array $build, callable $put): int
    {
        $reserved = array_map('strval', (array) ($build['reserved'] ?? []));
        $rows = array_values(array_filter(Catalog::publishedRows(), static function ($r) use ($reserved) {
            if (in_array((string) $r['slug'], $reserved, true)) {
                erg_log('publish', 'skipped reserved slug ' . $r['slug']);
                return false;
            }
            return slug_ok((string) $r['slug']);
        }));
        $docs = [];
        foreach (db_all('SELECT * FROM product_documents WHERE product_id IS NOT NULL ORDER BY product_id, sort_order, id') as $d) {
            $docs[(int) $d['product_id']][] = $d;
        }
        $rel = [];
        foreach (db_all('SELECT product_id, related_id FROM product_related ORDER BY product_id, sort_order, related_id') as $r) {
            $rel[(int) $r['product_id']][] = (int) $r['related_id'];
        }

        $sitemap = [];
        foreach (ERG_LANGS as $lang) {
            $tplProduct = self::template('product', $lang);
            $tplCatalog = self::template('products', $lang);
            $cats = [];
            foreach (Catalog::categories($lang, false) as $c) {
                $cats[$c['id']] = $c;
            }
            $shaped = Catalog::shape($rows, $lang, $cats);
            foreach ($shaped as $id => $p) {
                $related = [];
                foreach ($rel[$id] ?? [] as $rid) {
                    if (isset($shaped[$rid]) && $rid !== $id) {
                        $related[] = $shaped[$rid];
                    }
                }
                $html = self::productPage($tplProduct, $p, $docs[$id] ?? [], array_slice($related, 0, 4), $lang);
                $put('catalog', ltrim(Render::productPath($lang, $p['slug']), '/') . 'index.html', $html);
                if ($lang === ERG_DEFAULT_LANG) {
                    $sitemap[] = ['slug' => $p['slug'], 'lastmod' => substr($p['updated_at'], 0, 10)];
                }
            }
            $put('catalog', ltrim(Render::url($lang, '/products/'), '/') . 'index.html', self::catalogPage($tplCatalog, Render::catalog($lang), $lang));
        }
        $put('catalog', 'sitemap-products.xml', self::sitemap($sitemap));
        return count($rows);
    }

    /**
     * The news part. Every database read happens before the first write, so missing tables (NewsUnavailable) write
     * nothing.
     * @return array{0:int,1:string[]} posts published, and the paths whose page failed to render (their recorded file stays)
     */
    private static function publishNews(callable $put, int $revision): array
    {
        $rows = News::publishedRows();
        $ids = array_map(static fn (array $r): int => (int) $r['id'], $rows);
        $trs = News::translations($ids);
        $images = News::images($ids);
        $atts = News::attachments($ids);
        $kept = [];
        $posts = 0;
        foreach (self::newsFiles($rows, $trs, $images, $atts, $revision) as $relPath => $html) {
            if ($html === null) {
                $kept[] = $relPath;
                continue;
            }
            $put('news', $relPath, $html);
            if (substr_count($relPath, '/') === 1 && self::pageKind($relPath) === 'post') {
                $posts++; // the English pages: one per post
            }
        }
        return [$posts, $kept];
    }

    /**
     * Every news file in write order: per language its post pages, then its news page; then sitemap-news.xml. Pure but
     * for the build's templates and strings, and News::img looking for an og.jpg. A post whose slug isn't a post slug,
     * or is a name the site uses itself, is logged and never published. A page that fails to render is
     * logged and yields null (its last published file stays); that post is then left out of that language's list.
     * A missing or incomplete template throws: the part fails.
     * @param array $rows published post rows, newest first (News::publishedRows)
     * @param array $trs translation rows, keyed [post_id][locale]
     * @param array $images picture rows, keyed [post_id][id]
     * @param array $attachments attachment rows, keyed [post_id][]
     * @return Generator<string, ?string>
     */
    public static function newsFiles(array $rows, array $trs, array $images, array $attachments, int $revision): Generator
    {
        $posts = [];
        foreach ($rows as $row) {
            $slug = is_array($row) && is_string($row['slug'] ?? null) ? $row['slug'] : '';
            if (!post_slug_ok($slug) || post_slug_reserved($slug)) {
                erg_log('publish', 'skipped post with a reserved or malformed slug: ' . News::line($slug));
                continue;
            }
            $posts[] = $row;
        }
        $langs = [];
        // Per post, in list order: its slug, x-default and the languages with their own version (=> lastmod).
        $site = [];
        foreach (ERG_LANGS as $lang) {
            $tplPost = self::template('post', $lang, self::POST_SLOTS);
            $tplNews = self::template('news', $lang, self::NEWS_SLOTS);
            $cards = [];
            foreach ($posts as $i => $row) {
                $id = (int) ($row['id'] ?? 0);
                $relPath = ltrim(Render::postUrl($lang, $row['slug']), '/') . 'index.html';
                $html = null;
                try {
                    $langs[$i] ??= News::langs($row, $trs[$id] ?? []);
                    $v = News::view($row, $trs[$id] ?? [], $images[$id] ?? [], $attachments[$id] ?? [], $lang, $langs[$i]);
                    $html = self::postPage($tplPost, $v);
                } catch (Throwable $e) {
                    erg_log('publish', 'post ' . $row['slug'] . ' (' . $lang . '): ' . get_class($e) . ': ' . $e->getMessage());
                }
                yield $relPath => $html;
                if ($html === null) {
                    continue;
                }
                $cards[] = $v;
                $site[$i] ??= ['slug' => $row['slug'], 'xDefault' => $v['xDefault'], 'langs' => []];
                if ($v['own']) {
                    $site[$i]['langs'][$lang] = $v['lastmod'];
                }
            }
            yield ltrim(Render::url($lang, '/news/'), '/') . 'index.html' => self::newsPage($tplNews, $lang, $cards, $revision);
        }
        ksort($site);
        yield 'sitemap-news.xml' => self::newsSitemap(array_values($site));
    }

    private static function sitemap(array $items): string
    {
        $x = static fn (string $s): string => htmlspecialchars($s, ENT_XML1 | ENT_QUOTES, 'UTF-8');
        $out = self::URLSET;
        foreach ($items as $it) {
            $rest = '/product/' . $it['slug'] . '/';
            $alts = '';
            foreach (ERG_LANGS as $l) {
                $alts .= '<xhtml:link rel="alternate" hreflang="' . $l . '" href="' . $x(site_url() . Render::url($l, $rest)) . '"/>';
            }
            $alts .= '<xhtml:link rel="alternate" hreflang="x-default" href="' . $x(site_url() . $rest) . '"/>';
            foreach (ERG_LANGS as $l) {
                $out .= '<url><loc>' . $x(site_url() . Render::url($l, $rest)) . '</loc><lastmod>' . $x($it['lastmod']) . '</lastmod>' . $alts . "</url>\n";
            }
        }
        return $out . "</urlset>\n";
    }

    /**
     * sitemap-news.xml: one URL per post per language with its own version (pages without one point their canonical
     * at the original). Alternates among those languages, then x-default, when there are two or more.
     * @param array $items [{slug, xDefault, langs: {lang: lastmod}}], langs in ERG_LANGS order
     */
    private static function newsSitemap(array $items): string
    {
        $x = static fn (string $s): string => htmlspecialchars($s, ENT_XML1 | ENT_QUOTES, 'UTF-8');
        $out = self::URLSET;
        foreach ($items as $it) {
            $alts = '';
            if (count($it['langs']) >= 2) {
                foreach (array_keys($it['langs']) as $l) {
                    $alts .= '<xhtml:link rel="alternate" hreflang="' . $l . '" href="' . $x(site_url() . Render::postUrl($l, $it['slug'])) . '"/>';
                }
                $alts .= '<xhtml:link rel="alternate" hreflang="x-default" href="' . $x(site_url() . Render::postUrl($it['xDefault'], $it['slug'])) . '"/>';
            }
            foreach ($it['langs'] as $l => $lastmod) {
                $out .= '<url><loc>' . $x(site_url() . Render::postUrl($l, $it['slug'])) . '</loc>'
                    . ($lastmod !== '' ? '<lastmod>' . $x($lastmod) . '</lastmod>' : '') . $alts . "</url>\n";
            }
        }
        return $out . "</urlset>\n";
    }

    /** For the dashboard. parts: each part's last state (ok, unavailable or failed); revisions: what each part last published. */
    public static function status(): array
    {
        $build = self::build();
        $record = self::record();
        $marker = ERG_PRIVATE . '/state/' . self::MARKER;
        return [
            'active' => $build !== null,
            'build' => $build['id'] ?? null,
            'built' => $build['built'] ?? null,
            'published_build' => is_file($marker) ? trim((string) file_get_contents($marker)) : null,
            'last_run' => $record['at'] ?? null,
            'files' => is_array($record['files'] ?? null) ? count($record['files']) : 0,
            'writable' => is_writable(self::siteRoot()),
            'parts' => $record['parts'] ?? null,
            'revisions' => $record['revisions'] ?? null,
        ];
    }
}
