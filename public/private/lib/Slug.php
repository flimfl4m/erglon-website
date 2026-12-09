<?php
// Slugs made from titles, the PHP half of src/lib/slug.ts, which lists the steps. Both must give
// the same slug for every case of tests/fixtures/slug.json. No mbstring, no intl and no strtolower, whose results
// depend on the host: strtr maps whole UTF-8 sequences (UTF-8 is prefix-free, so byte-level strtr is exact) and
// patterns work on bytes (no /u, so invalid UTF-8 can never make preg_* fail).
declare(strict_types=1);

final class Slug
{
    /** The longest post slug. */
    public const MAX = 120;

    /** The post slug rule. POST_SLUG_RE in src/lib/slug.ts is the same pattern. */
    public const POST_RE = '~^[a-z0-9][a-z0-9-]{0,119}$~D';

    // TRANSLIT in src/lib/slug.ts holds the same 220 entries in the same order.
    private const TABLE = [
        // Cyrillic: BG_LATIN of scripts/import-news.mjs, then ѝ.
        'а' => 'a', 'А' => 'a', 'б' => 'b', 'Б' => 'b', 'в' => 'v', 'В' => 'v', 'г' => 'g', 'Г' => 'g',
        'д' => 'd', 'Д' => 'd', 'е' => 'e', 'Е' => 'e', 'ж' => 'zh', 'Ж' => 'zh', 'з' => 'z', 'З' => 'z',
        'и' => 'i', 'И' => 'i', 'й' => 'y', 'Й' => 'y', 'к' => 'k', 'К' => 'k', 'л' => 'l', 'Л' => 'l',
        'м' => 'm', 'М' => 'm', 'н' => 'n', 'Н' => 'n', 'о' => 'o', 'О' => 'o', 'п' => 'p', 'П' => 'p',
        'р' => 'r', 'Р' => 'r', 'с' => 's', 'С' => 's', 'т' => 't', 'Т' => 't', 'у' => 'u', 'У' => 'u',
        'ф' => 'f', 'Ф' => 'f', 'х' => 'h', 'Х' => 'h', 'ц' => 'ts', 'Ц' => 'ts', 'ч' => 'ch', 'Ч' => 'ch',
        'ш' => 'sh', 'Ш' => 'sh', 'щ' => 'sht', 'Щ' => 'sht', 'ъ' => 'a', 'Ъ' => 'a', 'ь' => 'y', 'Ь' => 'y',
        'ю' => 'yu', 'Ю' => 'yu', 'я' => 'ya', 'Я' => 'ya', 'ё' => 'yo', 'Ё' => 'yo', 'ы' => 'y', 'Ы' => 'y',
        'э' => 'e', 'Э' => 'e', 'є' => 'ye', 'Є' => 'ye', 'і' => 'i', 'І' => 'i', 'ї' => 'yi', 'Ї' => 'yi',
        'ґ' => 'g', 'Ґ' => 'g', 'ѝ' => 'i', 'Ѝ' => 'i',
        // Latin letters with diacritics.
        'à' => 'a', 'À' => 'a', 'á' => 'a', 'Á' => 'a', 'â' => 'a', 'Â' => 'a', 'ã' => 'a', 'Ã' => 'a',
        'å' => 'a', 'Å' => 'a', 'ā' => 'a', 'Ā' => 'a', 'ă' => 'a', 'Ă' => 'a', 'ą' => 'a', 'Ą' => 'a',
        'ä' => 'ae', 'Ä' => 'ae', 'æ' => 'ae', 'Æ' => 'ae', 'ç' => 'c', 'Ç' => 'c', 'ć' => 'c', 'Ć' => 'c',
        'č' => 'c', 'Č' => 'c', 'ď' => 'd', 'Ď' => 'd', 'đ' => 'd', 'Đ' => 'd', 'ð' => 'd', 'Ð' => 'd',
        'è' => 'e', 'È' => 'e', 'é' => 'e', 'É' => 'e', 'ê' => 'e', 'Ê' => 'e', 'ë' => 'e', 'Ë' => 'e',
        'ē' => 'e', 'Ē' => 'e', 'ė' => 'e', 'Ė' => 'e', 'ę' => 'e', 'Ę' => 'e', 'ě' => 'e', 'Ě' => 'e',
        'ğ' => 'g', 'Ğ' => 'g', 'ì' => 'i', 'Ì' => 'i', 'í' => 'i', 'Í' => 'i', 'î' => 'i', 'Î' => 'i',
        'ï' => 'i', 'Ï' => 'i', 'ī' => 'i', 'Ī' => 'i', 'į' => 'i', 'Į' => 'i', 'ı' => 'i', 'İ' => 'i',
        'ł' => 'l', 'Ł' => 'l', 'ľ' => 'l', 'Ľ' => 'l', 'ĺ' => 'l', 'Ĺ' => 'l', 'ñ' => 'n', 'Ñ' => 'n',
        'ń' => 'n', 'Ń' => 'n', 'ň' => 'n', 'Ň' => 'n', 'ò' => 'o', 'Ò' => 'o', 'ó' => 'o', 'Ó' => 'o',
        'ô' => 'o', 'Ô' => 'o', 'õ' => 'o', 'Õ' => 'o', 'ō' => 'o', 'Ō' => 'o', 'ő' => 'o', 'Ő' => 'o',
        'ø' => 'o', 'Ø' => 'o', 'ö' => 'oe', 'Ö' => 'oe', 'œ' => 'oe', 'Œ' => 'oe', 'ŕ' => 'r', 'Ŕ' => 'r',
        'ř' => 'r', 'Ř' => 'r', 'ś' => 's', 'Ś' => 's', 'š' => 's', 'Š' => 's', 'ş' => 's', 'Ş' => 's',
        'ș' => 's', 'Ș' => 's', 'ß' => 'ss', 'ẞ' => 'ss', 'ť' => 't', 'Ť' => 't', 'ţ' => 't', 'Ţ' => 't',
        'ț' => 't', 'Ț' => 't', 'ù' => 'u', 'Ù' => 'u', 'ú' => 'u', 'Ú' => 'u', 'û' => 'u', 'Û' => 'u',
        'ū' => 'u', 'Ū' => 'u', 'ů' => 'u', 'Ů' => 'u', 'ű' => 'u', 'Ű' => 'u', 'ų' => 'u', 'Ų' => 'u',
        'ü' => 'ue', 'Ü' => 'ue', 'ý' => 'y', 'Ý' => 'y', 'ÿ' => 'y', 'Ÿ' => 'y', 'ź' => 'z', 'Ź' => 'z',
        'ż' => 'z', 'Ż' => 'z', 'ž' => 'z', 'Ž' => 'z', 'þ' => 'th', 'Þ' => 'th',
        // Signs.
        'µ' => 'u', '×' => 'x',
    ];

    /** A slug of at most $max characters made from $text, or '' when nothing in it can be written in ASCII. */
    public static function make(string $text, int $max = self::MAX): string
    {
        $s = str_replace(["'", "\u{2018}", "\u{2019}", "\u{02BC}"], '', $text);
        $s = (string) preg_replace('~\xCC[\x80-\xBF]|\xCD[\x80-\xAF]~', '', $s); // combining marks U+0300-U+036F
        $s = strtr($s, self::TABLE);
        $s = strtr($s, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz');
        $s = trim((string) preg_replace('~[^a-z0-9]+~', '-', $s), '-');
        if (strlen($s) > $max) {
            $cut = substr($s, 0, $max);
            if ($s[$max] !== '-') {
                $i = strrpos($cut, '-');
                if ($i !== false && $i > 0) {
                    $cut = substr($cut, 0, $i);
                }
            }
            $s = rtrim($cut, '-');
        }
        return $s;
    }
}
