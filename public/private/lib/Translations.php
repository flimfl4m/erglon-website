<?php
// Translation rows for the admin: validation against the source shape, storage with the source
// field's fingerprint (so an edit of the original makes the translation "outdated"), origins (seed, manual,
// machine), "Still correct" re-confirmation, image alts and document titles. Products and categories are
// translated from English; a news post from its own original language into the six others.
declare(strict_types=1);

final class Translations
{
    /** Where each kind's translations are stored: the table and the column naming the item. */
    private const KINDS = [
        'product' => ['table' => 'product_translations', 'key' => 'product_id'],
        'category' => ['table' => 'category_translations', 'key' => 'category_id'],
        'news' => ['table' => 'news_translations', 'key' => 'post_id'],
    ];
    public const LIMITS = ['name' => 190, 'summary' => 260, 'description_md' => 24000, 'intro_md' => 8000, 'more_md' => 10000,
        'title' => 190, 'excerpt' => 300, 'description' => 300, 'cover_alt' => 300, 'body_md' => 80000];
    /** News fields shown on one line: each run of spaces, tabs and line ends becomes one space. */
    private const SINGLE_LINE = ['title', 'excerpt', 'description', 'cover_alt'];

    /** @return array{table:string,key:string} */
    private static function kind(string $kind): array
    {
        if (!isset(self::KINDS[$kind])) {
            throw new InvalidArgumentException('unknown translation kind');
        }
        return self::KINDS[$kind];
    }

    /** A language this item can be translated into: a site language other than its original. */
    public static function langOk(string $lang, string $source = ERG_DEFAULT_LANG): bool
    {
        return $lang !== $source && in_array($lang, ERG_LANGS, true);
    }

    /** The language an item is written in: a news post's own original language, else English. */
    public static function sourceLang(string $kind, array $row): string
    {
        self::kind($kind);
        return $kind === 'news' ? NewsAdmin::sourceLang($row) : ERG_DEFAULT_LANG;
    }

    /** The languages an item is translated into, in ERG_LANGS order. */
    public static function targets(string $kind, array $row): array
    {
        return array_values(array_diff(ERG_LANGS, [self::sourceLang($kind, $row)]));
    }

    private static function text($v, int $max): ?string
    {
        if (!is_string($v)) {
            return null;
        }
        $v = trim(str_replace(["\0", "\r\n", "\r"], ['', "\n", "\n"], $v));
        if (!mb_check_encoding($v, 'UTF-8')) {
            $v = mb_convert_encoding($v, 'UTF-8', 'UTF-8');
        }
        return mb_strlen($v) > $max ? null : $v;
    }

    /**
     * One field's translated value checked against the source one.
     * @return array{0:mixed,1:string} [value to store (string, JSON array) or null to remove, error code or '']
     */
    public static function clean(string $field, $value, $english): array
    {
        if ($value === null || $value === '' || $value === []) {
            return [null, ''];
        }
        switch ($field) {
            case 'highlights':
                if (!is_array($value) || count($value) !== count((array) $english)) {
                    return [null, 'shape'];
                }
                $out = [];
                foreach (array_values($value) as $h) {
                    $t = self::text($h, 100);
                    if ($t === null || $t === '') {
                        return [null, $t === null ? 'too_long' : 'empty_cell'];
                    }
                    $out[] = $t;
                }
                return [$out, ''];
            case 'specs':
                if (!is_array($value) || count($value) !== count((array) $english)) {
                    return [null, 'shape'];
                }
                $out = [];
                foreach (array_values($value) as $gi => $g) {
                    $eg = $english[$gi];
                    $rows = is_array($g['rows'] ?? null) ? array_values($g['rows']) : [];
                    if (count($rows) !== count((array) $eg['rows'])) {
                        return [null, 'shape'];
                    }
                    $title = self::text($g['title'] ?? null, 120);
                    if ($title === null || $title === '') {
                        return [null, 'empty_cell'];
                    }
                    $cleanRows = [];
                    foreach ($rows as $r) {
                        $l = self::text($r['label'] ?? null, 160);
                        $v = self::text($r['value'] ?? null, 600);
                        if ($l === null || $v === null || $l === '' || $v === '') {
                            return [null, 'empty_cell'];
                        }
                        $cleanRows[] = ['label' => $l, 'value' => $v];
                    }
                    $out[] = ['title' => $title, 'rows' => $cleanRows];
                }
                return [$out, ''];
            case 'spec_tables':
                if (!is_array($value) || count($value) !== count((array) $english)) {
                    return [null, 'shape'];
                }
                $out = [];
                foreach (array_values($value) as $ti => $t) {
                    $et = $english[$ti];
                    $cols = is_array($t['columns'] ?? null) ? array_values($t['columns']) : [];
                    $rows = is_array($t['rows'] ?? null) ? array_values($t['rows']) : [];
                    if (count($cols) !== count((array) $et['columns']) || count($rows) !== count((array) $et['rows'])) {
                        return [null, 'shape'];
                    }
                    $title = self::text($t['title'] ?? null, 160);
                    if ($title === null || $title === '') {
                        return [null, 'empty_cell'];
                    }
                    $c = [];
                    foreach ($cols as $x) {
                        $v = self::text($x, 160);
                        if ($v === null) {
                            return [null, 'too_long'];
                        }
                        $c[] = $v;
                    }
                    $rr = [];
                    foreach ($rows as $ri => $r) {
                        if (!is_array($r) || count($r) !== count($cols)) {
                            return [null, 'shape'];
                        }
                        $cells = [];
                        foreach (array_values($r) as $x) {
                            $v = self::text($x, 300);
                            if ($v === null) {
                                return [null, 'too_long'];
                            }
                            $cells[] = $v;
                        }
                        $rr[] = $cells;
                    }
                    $out[] = ['title' => $title, 'columns' => $c, 'rows' => $rr];
                }
                return [$out, ''];
            default:
                if (is_string($value) && in_array($field, News::FIELDS, true)) {
                    // News text is stored as the website reads it (News::text), like the original (NewsInput).
                    $value = News::text($value);
                    if (in_array($field, self::SINGLE_LINE, true)) {
                        $value = (string) preg_replace('~[ \t\r\n]+~', ' ', $value);
                    }
                }
                $t = self::text($value, self::LIMITS[$field] ?? 1000);
                if ($t === null) {
                    return [null, 'too_long'];
                }
                return [$t === '' ? null : $t, ''];
        }
    }

    /** The stored row for one item and language (or null). */
    public static function row(string $kind, int $id, string $lang): ?array
    {
        ['table' => $table, 'key' => $key] = self::kind($kind);
        return db_one("SELECT * FROM $table WHERE $key = ? AND locale = ?", [$id, $lang]);
    }

    /**
     * The values translations are made from and checked against: a product's English fields (JSON fields decoded),
     * a category's, or a news post's fields in its original language ('' for an empty one, NewsAdmin::source).
     */
    public static function source(string $kind, array $row): array
    {
        self::kind($kind);
        if ($kind === 'product') {
            return Catalog::english($row);
        }
        if ($kind === 'news') {
            return NewsAdmin::source($row);
        }
        return ['name' => $row['name'], 'intro_md' => $row['intro_md'], 'more_md' => $row['more_md']];
    }

    /** source() under its old name, for products and categories, whose source is English. */
    public static function english(string $kind, array $row): array
    {
        return self::source($kind, $row);
    }

    public static function fields(string $kind): array
    {
        self::kind($kind);
        if ($kind === 'news') {
            return NewsAdmin::FIELDS;
        }
        return $kind === 'product' ? Catalog::PRODUCT_FIELDS : Catalog::CATEGORY_FIELDS;
    }

    /** Values, states and origins of one language, for the Translations tab. */
    public static function view(string $kind, array $english, ?array $tr, array $applicable): array
    {
        $states = Catalog::fieldStates($english, $tr, $applicable);
        $origins = $tr ? json_decode_array($tr['origins'] ?? null) : [];
        $values = [];
        foreach ($applicable as $f) {
            $raw = $tr[$f] ?? null;
            $values[$f] = in_array($f, Catalog::JSON_FIELDS, true) ? ($raw === null ? null : json_decode_array($raw)) : $raw;
        }
        return [
            'values' => (object) $values,
            'states' => (object) $states,
            'origins' => (object) array_intersect_key($origins, array_flip($applicable)),
            'updated_at' => $tr['updated_at'] ?? null,
        ];
    }

    /**
     * Apply changes to one language: $values (field => value or null to remove), $confirm (fields whose
     * current text is still correct for the current source), $origin for the new values.
     * @return array errors keyed by field (nothing is saved when there are any)
     */
    public static function apply(string $kind, int $id, string $lang, array $english, array $values, array $confirm, string $origin, int $userId): array
    {
        $fields = self::fields($kind);
        $tr = self::row($kind, $id, $lang);
        $cols = [];
        foreach ($fields as $f) {
            $cols[$f] = $tr[$f] ?? null;
        }
        $hashes = $tr ? json_decode_array($tr['source_hashes'] ?? null) : [];
        $origins = $tr ? json_decode_array($tr['origins'] ?? null) : [];
        $errors = [];
        foreach ($values as $f => $v) {
            if (!in_array($f, $fields, true)) {
                continue;
            }
            [$clean, $err] = self::clean($f, $v, $english[$f] ?? null);
            if ($err !== '') {
                $errors[$f] = $err;
                continue;
            }
            if ($clean === null) {
                $cols[$f] = null;
                unset($hashes[$f], $origins[$f]);
                continue;
            }
            $stored = is_array($clean) ? json_store($clean) : $clean;
            $same = $stored === (string) ($cols[$f] ?? '') && ($hashes[$f] ?? '') === Catalog::fingerprint($f, $english[$f] ?? null);
            $cols[$f] = $stored;
            $hashes[$f] = Catalog::fingerprint($f, $english[$f] ?? null);
            if (!$same) {
                $origins[$f] = $origin;
            }
        }
        foreach ($confirm as $f) {
            if (is_string($f) && in_array($f, $fields, true) && ($cols[$f] ?? null) !== null && !array_key_exists($f, $values)) {
                // A translation of a spec or table must still fit the English shape to be confirmed.
                if (in_array($f, Catalog::JSON_FIELDS, true)) {
                    [, $err] = self::clean($f, json_decode_array($cols[$f]), $english[$f] ?? null);
                    if ($err !== '') {
                        $errors[$f] = $err;
                        continue;
                    }
                }
                $hashes[$f] = Catalog::fingerprint($f, $english[$f] ?? null);
                $origins[$f] = 'manual';
            }
        }
        if ($errors) {
            return $errors;
        }
        ['table' => $table, 'key' => $key] = self::kind($kind);
        $names = array_keys($cols);
        $sql = "INSERT INTO $table ($key, locale, " . implode(', ', $names) . ', source_hashes, origins, updated_by) VALUES (?, ?, '
            . implode(', ', array_fill(0, count($names), '?')) . ', ?, ?, ?) ON DUPLICATE KEY UPDATE '
            . implode(', ', array_map(static fn ($n) => "$n = VALUES($n)", array_merge($names, ['source_hashes', 'origins', 'updated_by'])));
        db_exec($sql, array_merge([$id, $lang], array_values($cols), [json_store((object) $hashes), json_store((object) $origins), $userId]));
        return [];
    }

    /** Set or clear one language in a JSON {lang: text} column (image alts, document titles). */
    public static function setI18nColumn(string $table, string $column, int $rowId, string $lang, string $text): void
    {
        $cur = json_decode_array((string) db_val("SELECT $column FROM $table WHERE id = ?", [$rowId]));
        if ($text === '') {
            unset($cur[$lang]);
        } else {
            $cur[$lang] = $text;
        }
        db_exec("UPDATE $table SET $column = ? WHERE id = ?", [$cur ? json_store($cur) : null, $rowId]);
    }
}
