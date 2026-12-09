<?php
// The strings PHP needs (publisher, mailer), written by the build to private/i18n/<lang>.json from the `php`
// namespace plus a few `seo`/`nav` keys and the `format` block (how dates and sizes are written in the language).
// English fills any gap; a missing key shows the key, never an error.
declare(strict_types=1);

final class I18n
{
    /** @var array<string,array> */
    private static array $cache = [];

    public static function strings(string $lang): array
    {
        if (!isset(self::$cache[$lang])) {
            $file = ERG_PRIVATE . '/i18n/' . (valid_lang($lang) ?: ERG_DEFAULT_LANG) . '.json';
            $data = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;
            self::$cache[$lang] = is_array($data) ? $data : [];
        }
        return self::$cache[$lang];
    }

    public static function available(): bool
    {
        return is_file(ERG_PRIVATE . '/i18n/' . ERG_DEFAULT_LANG . '.json');
    }

    private static function lookup(array $strings, string $key)
    {
        $v = $strings;
        foreach (explode('.', $key) as $part) {
            if (!is_array($v) || !array_key_exists($part, $v)) {
                return null;
            }
            $v = $v[$part];
        }
        return $v;
    }

    /** The raw value of a dot key (a string, or a block such as 'format'), from the language, else English; null when neither has it. */
    public static function value(string $lang, string $key): mixed
    {
        return self::lookup(self::strings($lang), $key) ?? self::lookup(self::strings(ERG_DEFAULT_LANG), $key);
    }

    /** t('fr', 'kind.datasheet'), t('de', 'count', ['count' => 3]) */
    /**
     * "{count} products" with the right noun form: `<key>One` when the language's singular rule matches, else
     * `<key>`. French treats 0 and 1 as singular; Ukrainian and Bulgarian use a label form ("Продукти: 5") that
     * needs no agreement, so one rule per language is enough here.
     */
    public static function plural(string $lang, string $key, int $n): string
    {
        $one = $lang === 'fr' ? ($n === 0 || $n === 1) : $n === 1;
        return self::t($lang, $one ? $key . 'One' : $key, ['count' => $n]);
    }

    public static function t(string $lang, string $key, array $vars = []): string
    {
        $v = self::lookup(self::strings($lang), $key);
        if (!is_string($v) || $v === '') {
            $v = self::lookup(self::strings(ERG_DEFAULT_LANG), $key);
        }
        if (!is_string($v)) {
            return $key;
        }
        if ($vars) {
            $pairs = [];
            foreach ($vars as $k => $val) {
                $pairs['{' . $k . '}'] = (string) $val;
            }
            $v = strtr($v, $pairs);
        }
        return $v;
    }
}
