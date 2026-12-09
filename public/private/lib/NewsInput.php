<?php
// Validation of the news editor's fields, like ProductInput for products: the post's own
// fields, in its original language. Text is cleaned as News reads it (News::text), so the editor keeps what the
// website shows. The limits are the admin's; the columns are wider.
declare(strict_types=1);

final class NewsInput
{
    public const TITLE_MAX = 190;
    public const SLUG_MAX = 120;
    public const EXCERPT_MAX = 220;
    public const DESCRIPTION_MAX = 200;
    public const COVER_ALT_MAX = 300;
    public const BODY_MAX = 60000;
    public const LABEL_MAX = 190;

    /**
     * Text on one line (a title, excerpt, description, alt text or label): each run of spaces, tabs and line ends
     * becomes one space. Like text(), it keeps one character more than $cap, so a check can tell "too long".
     */
    public static function line(mixed $v, int $cap): string
    {
        return mb_substr(trim((string) preg_replace('~[ \t\r\n]+~', ' ', News::text($v))), 0, $cap + 1, 'UTF-8');
    }

    /** Text with lines (a body): LF line ends, trimmed, cut to $cap + 1 characters. */
    public static function text(mixed $v, int $cap): string
    {
        return mb_substr(trim(News::text($v)), 0, $cap + 1, 'UTF-8');
    }

    /**
     * '' when $slug may be the address of post $selfId (0 for a new post), else the error code. A slug must not be
     * a name the site uses at the top level, nor another post's slug or old slug; a post may take back its own old slug.
     */
    public static function slugProblem(string $slug, int $selfId): string
    {
        if ($slug === '') {
            return 'required';
        }
        if (strlen($slug) > self::SLUG_MAX) {
            return 'too_long';
        }
        if (!post_slug_ok($slug)) {
            return 'invalid_slug';
        }
        if (post_slug_reserved($slug)) {
            return 'reserved_top';
        }
        if (db_val('SELECT id FROM news_posts WHERE slug = ? AND id <> ?', [$slug, $selfId]) !== null
            || db_val('SELECT post_id FROM news_slug_redirects WHERE old_slug = ? AND post_id <> ?', [$slug, $selfId]) !== null) {
            return 'post_slug_taken';
        }
        return '';
    }

    /**
     * The editor's fields, cleaned. $row is the stored post, or null for a new one; only a new post takes
     * source_lang (a saved one changes it with set_source).
     * @return array{0:array,1:array} [values for news_posts, errors keyed by field]
     */
    public static function validate(array $in, ?array $row): array
    {
        $e = [];
        $v = [];
        $v['title'] = self::line($in['title'] ?? '', self::TITLE_MAX);
        if ($v['title'] === '') {
            $e['title'] = 'required';
        } elseif (mb_strlen($v['title'], 'UTF-8') > self::TITLE_MAX) {
            $e['title'] = 'too_long';
        }

        $slug = strtolower(field($in, 'slug', 130));
        if ($slug === '' && $v['title'] !== '') {
            $slug = Slug::make($v['title']);
        }
        $problem = self::slugProblem($slug, $row === null ? 0 : (int) $row['id']);
        if ($problem !== '') {
            $e['slug'] = $problem;
        }
        $v['slug'] = $slug;

        $date = field($in, 'post_date', 20);
        if ($date === '') {
            $e['post_date'] = 'required';
        } elseif (!self::dateOk($date)) {
            $e['post_date'] = 'invalid_date';
        }
        $v['post_date'] = $date;

        if ($row === null) {
            $v['source_lang'] = valid_lang($in['source_lang'] ?? null);
            if ($v['source_lang'] === '') {
                $e['source_lang'] = 'invalid';
            }
        }
        $official = $in['official'] ?? false;
        $v['official'] = ($official === true || $official === 1 || $official === '1') ? 1 : 0;

        // The excerpt and description may be empty: the website derives them from the text.
        foreach (['excerpt' => self::EXCERPT_MAX, 'description' => self::DESCRIPTION_MAX] as $f => $max) {
            $v[$f] = self::line($in[$f] ?? '', $max);
            if (mb_strlen($v[$f], 'UTF-8') > $max) {
                $e[$f] = 'too_long';
            }
        }
        // The text may be empty until the post is published.
        $v['body_md'] = self::text($in['body_md'] ?? '', self::BODY_MAX);
        if (mb_strlen($v['body_md'], 'UTF-8') > self::BODY_MAX) {
            $e['body_md'] = 'too_long';
        }
        return [$v, $e];
    }

    /**
     * What a stored post still lacks before it can be published, keyed by field (empty when it can be). Its slug is
     * checked again because the site may have taken the name since it was saved.
     */
    public static function publishable(array $row): array
    {
        $e = [];
        if (trim((string) $row['title']) === '') {
            $e['title'] = 'required';
        }
        if (trim((string) $row['body_md']) === '') {
            $e['body_md'] = 'required';
        }
        $slug = (string) $row['slug'];
        if (!post_slug_ok($slug)) {
            $e['slug'] = 'invalid_slug';
        } elseif (post_slug_reserved($slug)) {
            $e['slug'] = 'reserved_top';
        }
        if (!self::dateOk((string) $row['post_date'])) {
            $e['post_date'] = 'invalid_date';
        }
        // A cover needs its description; an id that is not one of the post's pictures is no cover.
        $cover = (int) ($row['cover_image_id'] ?? 0);
        if ($cover > 0 && trim((string) ($row['cover_alt'] ?? '')) === ''
            && db_val('SELECT id FROM news_images WHERE id = ? AND post_id = ?', [$cover, (int) $row['id']]) !== null) {
            $e['cover_alt'] = 'required';
        }
        return $e;
    }

    /**
     * An attachment's label, in the post's original language.
     * @return array{0:string,1:string} [the label, '' or the error code: 'required' or 'too_long']
     */
    public static function label(mixed $v): array
    {
        $label = self::line($v, self::LABEL_MAX);
        return [$label, $label === '' ? 'required' : (mb_strlen($label, 'UTF-8') > self::LABEL_MAX ? 'too_long' : '')];
    }

    /** A real day, written YYYY-MM-DD, between 1990 and 2100. */
    private static function dateOk(string $date): bool
    {
        if (preg_match('~^([0-9]{4})-([0-9]{2})-([0-9]{2})$~D', $date, $m) !== 1) {
            return false;
        }
        $y = (int) $m[1];
        return $y >= 1990 && $y <= 2100 && checkdate((int) $m[2], (int) $m[3], $y);
    }
}
