<?php
// Optional machine translation. DeepL's v2 API (checked against developers.deepl.com on
// 2026-12-02): POST /v2/translate with "Authorization: DeepL-Auth-Key <key>" and a JSON body, GET /v2/usage;
// api-free.deepl.com for keys ending in ":fx", else api.deepl.com. Markdown-lite's **bold** and links travel
// as XML tags (tag_handling=xml) and come back as Markdown; glossary terms are wrapped in an ignored <x> tag;
// values made only of numbers, units and terms are never sent. settings.translator = 'mock' returns
// "[fr] text" for tests (no DeepL key is needed to test).
// News posts are translated from their own original language, into English too: DeepL's EN-US,
// American English. A news body is read in the grammar of Markdown::news: fenced blocks are never
// sent, a picture line sends only its alt text, a link never sends its URL, and *em* travels as <i>. In news fields,
// URLs, e-mail addresses, amounts in leva, dates, grouped numbers, codes and glossary terms travel in the ignored <x>
// tag, so they come back exactly as written. Products and categories send what they always sent.
declare(strict_types=1);

final class TranslatorException extends RuntimeException
{
}

final class Translator
{
    /** DeepL's language codes. English is EN as a source and EN-US as a target: DeepL refuses a bare EN target. */
    private const SOURCE = ['en' => 'EN', 'fr' => 'FR', 'de' => 'DE', 'uk' => 'UK', 'it' => 'IT', 'es' => 'ES', 'bg' => 'BG'];
    private const TARGET = ['en' => 'EN-US', 'fr' => 'FR', 'de' => 'DE', 'uk' => 'UK', 'it' => 'IT', 'es' => 'ES', 'bg' => 'BG'];
    /** Product and category Markdown-lite: translated line by line, keeping "## " and "- ". */
    private const LITE_MD = ['description_md', 'intro_md', 'more_md'];
    /** A news body: translated line by line in the news Markdown grammar. */
    private const NEWS_MD = ['body_md'];
    /** News fields of one line of plain text. */
    private const NEWS_TEXT = ['title', 'excerpt', 'description', 'cover_alt'];
    /** One request holds at most this many texts and payload bytes. A longer text is never sent. */
    private const CHUNK_TEXTS = 40;
    private const CHUNK_BYTES = 60000;
    private const TEXT_MAX_BYTES = 100000;
    private const TERMS = [
        'ERGLON', 'Erglon', 'TruVision', 'ERG1045', 'ERG 1045', 'Pixel Lock', 'NPU Lock', 'LWIR', 'SWIR', 'NIR', 'CMOS', 'EO/IR', 'NETD',
        'FFC', 'ISP', 'NPU', 'DSP', 'SoC', 'SDK', 'OEM', 'ODM', 'UAV', 'C-UAS', 'SWaP', 'NDAA', 'NATO', 'USB', 'UART', 'I2C', 'SDIO',
        'LVDS', 'MIPI', 'eMMC', 'OLED', 'FLCOS', 'HDR', 'PiP', 'Artosyn',
    ];
    private const UNITS = '(?:µm|um|mK|mW|mA|mm|cm|km|ms|µs|us|ns|fps|FPS|Hz|kHz|MHz|GHz|kB|KB|MB|GB|Gb|TB|TOPS|TOPs|Mbps|Gbps|dB|nm|lx|cd|V|W|A|g|kg|m|s|h|K|°C|°F|°|%|x|×|mm²|in|″|\')';
    /** A Markdown link, [text](url): the pattern of Markdown.php. */
    private const LINK = '~\[([^\]\n]+)\]\(([^) \t\n\r\x0B\x0C]+)\)~';
    /** The news emphasis patterns of Markdown.php: no space just inside a marker. */
    private const STRONG = '~\*\*([^* \t\n](?:[^*\n]*?[^* \t\n])?)\*\*~';
    private const EM = '~\*([^* \t\n](?:[^*\n]*?[^* \t\n])?)\*~';

    public static function mode(): string
    {
        if ((setting('translator', '') ?? '') === 'mock') {
            return 'mock';
        }
        return (setting('deepl_key', '') ?? '') !== '' && function_exists('curl_init') ? 'deepl' : '';
    }

    public static function available(): bool
    {
        return self::mode() !== '';
    }

    /** DeepL's code for a language translated from. */
    public static function deeplSource(string $lang): string
    {
        if (!isset(self::SOURCE[$lang])) {
            throw new TranslatorException('unsupported language');
        }
        return self::SOURCE[$lang];
    }

    /** DeepL's code for a language translated into. */
    public static function deeplTarget(string $lang): string
    {
        if (!isset(self::TARGET[$lang])) {
            throw new TranslatorException('unsupported language');
        }
        return self::TARGET[$lang];
    }

    private static function host(string $key): string
    {
        return str_ends_with($key, ':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com';
    }

    /** True when a value has nothing to translate (numbers, units, codes and glossary terms only). */
    public static function untranslatable(string $s): bool
    {
        $v = str_replace(self::TERMS, ' ', $s);
        // Codes with both a capital and a digit (CSI-2, H.265, AR9341) first, then numbers with their units.
        $v = (string) preg_replace('~\b(?=[A-Z0-9./+_-]*[A-Z])(?=[A-Z0-9./+_-]*[0-9])[A-Z0-9][A-Z0-9./+_-]*\b~u', ' ', $v);
        $v = (string) preg_replace('~[0-9]+(?:[.,][0-9]+)?\s*' . self::UNITS . '?(?![A-Za-z])~u', ' ', $v);
        return preg_match('~\p{L}~u', $v) !== 1;
    }

    // ---------- Markdown-lite <-> XML ----------

    private static function x(string $s): string
    {
        return htmlspecialchars($s, ENT_XML1 | ENT_QUOTES, 'UTF-8');
    }

    private static function wrapTerms(string $escaped): string
    {
        static $re = null;
        if ($re === null) {
            $terms = self::TERMS;
            usort($terms, static fn ($a, $b) => strlen($b) - strlen($a));
            $re = '~(?<![\p{L}\p{N}])(' . implode('|', array_map(static fn ($t) => preg_quote(self::x($t), '~'), $terms)) . ')(?![\p{L}\p{N}])~u';
        }
        return (string) preg_replace($re, '<x>$1</x>', $escaped);
    }

    /** One line of Markdown-lite text -> XML, links kept aside. */
    private static function toXml(string $line, array &$links): string
    {
        $out = '';
        $pos = 0;
        $re = '~\*\*([^*\n]+)\*\*|\[([^\]\n]+)\]\(([^) \t\n\r\x0B\x0C]+)\)~';
        if (preg_match_all($re, $line, $m, PREG_OFFSET_CAPTURE | PREG_SET_ORDER)) {
            foreach ($m as $hit) {
                $out .= self::wrapTerms(self::x(substr($line, $pos, $hit[0][1] - $pos)));
                if (($hit[1][1] ?? -1) >= 0 && $hit[1][0] !== '') {
                    $out .= '<b>' . self::wrapTerms(self::x($hit[1][0])) . '</b>';
                } else {
                    $links[] = $hit[3][0];
                    $out .= '<a i="' . (count($links) - 1) . '">' . self::wrapTerms(self::x($hit[2][0])) . '</a>';
                }
                $pos = $hit[0][1] + strlen($hit[0][0]);
            }
        }
        return $out . self::wrapTerms(self::x(substr($line, $pos)));
    }

    /**
     * DeepL's XML -> text, or null when a tag is left over (a damaged result). For news fields ($news) <i> is *em*,
     * and a link's URL goes back after the entities are decoded, so it comes back exactly as it was written.
     */
    private static function fromXml(string $xml, array $links, bool $news = false): ?string
    {
        if ($news) {
            $xml = str_replace(["\u{E000}", "\u{E001}"], '', $xml);
        }
        $s = (string) preg_replace('~</?x>~', '', $xml);
        $s = (string) preg_replace_callback('~<b>(.*?)</b>~s', static fn ($m) => '**' . trim($m[1]) . '**', $s);
        if ($news) {
            $s = (string) preg_replace_callback('~<i>(.*?)</i>~s', static fn ($m) => '*' . trim($m[1]) . '*', $s);
        }
        $bad = false;
        $urls = [];
        $s = (string) preg_replace_callback('~<a i="([0-9]+)">(.*?)</a>~s', static function ($m) use ($links, &$bad, $news, &$urls) {
            if (!isset($links[(int) $m[1]])) {
                $bad = true;
                return $m[2];
            }
            if ($news) {
                $urls[] = $links[(int) $m[1]];
                return '[' . trim($m[2]) . "](\u{E000}" . (count($urls) - 1) . "\u{E001})";
            }
            return '[' . trim($m[2]) . '](' . $links[(int) $m[1]] . ')';
        }, $s);
        if ($bad || preg_match('~<[a-z/]~i', $s) === 1) {
            return null;
        }
        $s = html_entity_decode($s, ENT_XML1 | ENT_QUOTES, 'UTF-8');
        if (!$urls) {
            return $s;
        }
        return (string) preg_replace_callback('~\xEE\x80\x80([0-9]+)\xEE\x80\x81~', static fn ($m) => $urls[(int) $m[1]] ?? '', $s);
    }

    // ---------- news text <-> XML ----------

    /**
     * Text that must come back exactly as written, as one pattern: URLs, e-mail addresses, amounts in leva, dates,
     * grouped numbers, codes with a capital and a digit (as in untranslatable()) and the glossary terms. A link
     * placeholder (newsXml) is matched first, so no other alternative starts inside one; it is left as it is.
     */
    private static function protectRe(): string
    {
        static $re = null;
        if ($re === null) {
            $terms = self::TERMS;
            usort($terms, static fn ($a, $b) => strlen($b) - strlen($a));
            $re = '~' . implode('|', [
                '\x{E000}L[0-9]+\x{E001}',
                '(?:https?://|www\.)[^\s<>"\'\x{E000}\x{E001}]*[^\s<>"\'.,;:!?)*\x{E000}\x{E001}]',
                '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}',
                '[0-9](?:[0-9 \x{00A0}.,]*[0-9])?\s?лв\.?',
                '\b[0-9]{1,2}[./][0-9]{1,2}[./][0-9]{2,4}\b',
                '\b[0-9]{1,3}(?:[ \x{00A0}.,][0-9]{3})+(?:[.,][0-9]+)?\b',
                '\b(?=[A-Z0-9./+_-]*[A-Z])(?=[A-Z0-9./+_-]*[0-9])[A-Z0-9][A-Z0-9./+_-]*\b',
                '(?<![\p{L}\p{N}])(?:' . implode('|', array_map(static fn ($t) => preg_quote($t, '~'), $terms)) . ')(?![\p{L}\p{N}])',
            ]) . '~u';
        }
        return $re;
    }

    /**
     * One news text -> XML, in the order Markdown::news reads it. With $markdown (a body line): each link becomes a
     * placeholder, its URL set aside in $links; then (newsSpan) the protected text is set aside, the rest escaped,
     * **strong** and *em* become <b> and <i>, and the protected text comes back inside <x>; last, each link comes back
     * as <a i="n"> around its own text, read the same way. Null when the text can't be read.
     */
    private static function newsXml(string $raw, array &$links, bool $markdown): ?string
    {
        if (!mb_check_encoding($raw, 'UTF-8')) {
            $raw = (string) mb_convert_encoding($raw, 'UTF-8', 'UTF-8');
        }
        $raw = str_replace(["\u{E000}", "\u{E001}"], '', $raw);
        $labels = [];
        if ($markdown) {
            $raw = preg_replace_callback(self::LINK, static function (array $m) use (&$links, &$labels): string {
                $n = count($links);
                $links[$n] = $m[2];
                $labels[$n] = $m[1];
                return "\u{E000}L" . $n . "\u{E001}";
            }, $raw);
            if ($raw === null) {
                return null;
            }
        }
        $xml = self::newsSpan($raw, $markdown);
        if ($xml === null || !$labels) {
            return $xml;
        }
        $bad = false;
        $xml = (string) preg_replace_callback('~\xEE\x80\x80L([0-9]+)\xEE\x80\x81~', static function (array $m) use ($labels, &$bad): string {
            $label = self::newsSpan($labels[(int) $m[1]], true);
            $bad = $bad || $label === null;
            return '<a i="' . $m[1] . '">' . $label . '</a>';
        }, $xml);
        return $bad ? null : $xml;
    }

    /** newsXml's middle steps for one run of text; link placeholders pass through. Null when a pattern fails. */
    private static function newsSpan(string $s, bool $markdown): ?string
    {
        $kept = [];
        $s = preg_replace_callback(self::protectRe(), static function (array $m) use (&$kept): string {
            if (str_starts_with($m[0], "\u{E000}")) {
                return $m[0];
            }
            $kept[] = $m[0];
            return "\u{E000}P" . (count($kept) - 1) . "\u{E001}";
        }, $s);
        if ($s === null) {
            return null;
        }
        $s = self::x($s);
        if ($markdown) {
            $s = (string) preg_replace(self::STRONG, '<b>$1</b>', $s);
            $s = (string) preg_replace(self::EM, '<i>$1</i>', $s);
        }
        if (!$kept) {
            return $s;
        }
        return (string) preg_replace_callback('~\xEE\x80\x80P([0-9]+)\xEE\x80\x81~', static fn (array $m): string => '<x>' . self::x($kept[(int) $m[1]]) . '</x>', $s);
    }

    // ---------- fields ----------

    /**
     * Translate fields from $source into $target. Returns field => value in the stored shape (strings, arrays);
     * a field whose translation came back damaged is left out. $send stands in for DeepL (tests): it gets the
     * payload texts, $target and $source, and returns the translated texts in the same order.
     */
    public static function translateFields(array $fields, string $target, string $source = 'en', ?callable $send = null): array
    {
        self::deeplSource($source);
        self::deeplTarget($target);
        if ($target === $source) {
            throw new TranslatorException('unsupported language');
        }
        // Every string worth sending, with where its result goes: [field, path, text, kind, prefix, suffix].
        // kind: plain (product and category text), lite (a Markdown-lite line), newsplain (a news field of one
        // line), news (a news body line) or alt (the alt text of a picture line).
        $jobs = [];
        $out = [];
        $worth = static fn (string $t): bool => trim($t) !== '' && !self::untranslatable($t);
        foreach ($fields as $f => $v) {
            if (is_array($v)) {
                $out[$f] = $v;
                foreach (self::leaves($v) as [$path, $text]) {
                    if ($worth($text)) {
                        $jobs[] = [$f, $path, $text, 'plain', '', ''];
                    }
                }
            } elseif (is_string($v) && in_array($f, self::LITE_MD, true)) {
                $lines = explode("\n", str_replace(["\r\n", "\r"], "\n", $v));
                $out[$f] = $lines;
                foreach ($lines as $i => $line) {
                    preg_match('~^(## +|- +)?(.*)$~s', $line, $m);
                    if ($worth($m[2] ?? '')) {
                        $jobs[] = [$f, [$i], $m[2], 'lite', $m[1] ?? '', ''];
                    }
                }
            } elseif (is_string($v) && in_array($f, self::NEWS_MD, true)) {
                $lines = explode("\n", str_replace(["\r\n", "\r"], "\n", $v));
                $out[$f] = $lines;
                $fence = false;
                foreach ($lines as $i => $line) {
                    $t = trim($line, " \t");
                    if ($fence) {
                        // A fenced block stays as it is, up to the ``` that closes it (or the end of the text).
                        $fence = $t !== '```';
                        continue;
                    }
                    if (preg_match('~^```[^`]*$~D', $t) === 1) {
                        $fence = true;
                        continue;
                    }
                    if (preg_match('~^!\[([^\]\n]*)\]\((image:[1-9][0-9]{0,9})\)$~D', $t, $m) === 1) {
                        // A picture line sends only its alt text; which picture it shows never changes.
                        if ($worth($m[1])) {
                            $jobs[] = [$f, [$i], $m[1], 'alt', substr($line, 0, strspn($line, " \t")) . '![', '](' . $m[2] . ')'];
                        }
                        continue;
                    }
                    preg_match('~^([ \t]*(?:#{2,3} +|- +|[0-9]{1,9}\. +)?)(.*)$~s', $line, $m);
                    if ($worth($m[2] ?? '')) {
                        $jobs[] = [$f, [$i], $m[2], 'news', $m[1] ?? '', ''];
                    }
                }
            } elseif (is_string($v)) {
                $out[$f] = $v;
                if ($worth($v)) {
                    $jobs[] = [$f, [], $v, in_array($f, self::NEWS_TEXT, true) ? 'newsplain' : 'plain', '', ''];
                }
            }
        }

        $damaged = [];
        $payloads = [];
        $linkSets = [];
        foreach ($jobs as $j => [$f, , $text, $kind]) {
            $links = [];
            if ($kind === 'lite') {
                $payload = self::toXml($text, $links);
            } elseif ($kind === 'plain') {
                $payload = self::wrapTerms(self::x($text));
            } else {
                $payload = self::newsXml($text, $links, $kind === 'news');
            }
            if ($payload === null || strlen($payload) > self::TEXT_MAX_BYTES) {
                // Too long for a request, or unreadable: the field is left out instead.
                $damaged[$f] = true;
                continue;
            }
            $payloads[$j] = $payload;
            $linkSets[$j] = $links;
        }

        // Requests of at most CHUNK_TEXTS texts and CHUNK_BYTES bytes (a longer text goes alone), in order.
        $chunks = [];
        $chunk = [];
        $bytes = 0;
        foreach ($payloads as $j => $payload) {
            if (isset($damaged[$jobs[$j][0]])) {
                continue;
            }
            if ($chunk && (count($chunk) >= self::CHUNK_TEXTS || $bytes + strlen($payload) > self::CHUNK_BYTES)) {
                $chunks[] = $chunk;
                $chunk = [];
                $bytes = 0;
            }
            $chunk[] = $j;
            $bytes += strlen($payload);
        }
        if ($chunk) {
            $chunks[] = $chunk;
        }

        foreach ($chunks as $chunk) {
            $texts = array_map(static fn (int $j): string => $payloads[$j], $chunk);
            $results = $send !== null ? $send($texts, $target, $source) : self::send($texts, $target, $source);
            if (!is_array($results) || count($results) !== count($texts)) {
                throw new TranslatorException('The translator returned ' . (is_array($results) ? count($results) : 0) . ' translations for ' . count($texts) . ' texts');
            }
            $results = array_values($results);
            foreach ($chunk as $k => $j) {
                [$f, $path, , $kind, $prefix, $suffix] = $jobs[$j];
                $back = is_string($results[$k]) ? self::fromXml($results[$k], $linkSets[$j], $kind !== 'plain' && $kind !== 'lite') : null;
                if ($back === null || trim($back) === '') {
                    $damaged[$f] = true;
                    continue;
                }
                $back = trim(str_replace(["\r\n", "\r", "\n"], ' ', $back));
                if ($kind === 'alt') {
                    // An alt text can't hold "]", which would end the picture line.
                    $back = strtr($back, ['[' => '(', ']' => ')']);
                }
                if ($path === []) {
                    $out[$f] = $back;
                } else {
                    self::setPath($out[$f], $path, $prefix . $back . $suffix);
                }
            }
        }
        foreach (array_merge(self::LITE_MD, self::NEWS_MD) as $f) {
            if (isset($out[$f]) && is_array($out[$f])) {
                $out[$f] = implode("\n", $out[$f]);
            }
        }
        if ($damaged) {
            // A field with a damaged piece would mix languages: leave it out (it stays "missing" or "outdated").
            erg_log('translator', 'damaged result for ' . $target . ': ' . implode(', ', array_keys($damaged)));
            $out = array_diff_key($out, $damaged);
        }
        return $out;
    }

    /** @return iterable<array{0:array,1:string}> every string leaf of a nested array, with its key path */
    private static function leaves(array $node, array $path = []): iterable
    {
        foreach ($node as $k => $child) {
            if (is_array($child)) {
                yield from self::leaves($child, array_merge($path, [$k]));
            } elseif (is_string($child)) {
                yield [array_merge($path, [$k]), $child];
            }
        }
    }

    private static function setPath(array &$arr, array $path, string $value): void
    {
        $ref = &$arr;
        foreach ($path as $k) {
            $ref = &$ref[$k];
        }
        $ref = $value;
    }

    /** @return string[] translated XML, in order */
    private static function send(array $texts, string $target, string $source): array
    {
        if (self::mode() === 'mock') {
            return array_map(static fn ($t) => '[' . $target . '] ' . $t, $texts);
        }
        $key = (string) setting('deepl_key', '');
        $res = self::request('POST', self::host($key) . '/v2/translate', $key, [
            'text' => array_values($texts),
            'source_lang' => self::deeplSource($source),
            'target_lang' => self::deeplTarget($target),
            'tag_handling' => 'xml',
            'ignore_tags' => ['x'],
            'preserve_formatting' => true,
        ]);
        $list = is_array($res['translations'] ?? null) ? $res['translations'] : [];
        if (count($list) !== count($texts)) {
            throw new TranslatorException('DeepL returned ' . count($list) . ' translations for ' . count($texts) . ' texts');
        }
        return array_map(static fn ($t) => is_array($t) && is_string($t['text'] ?? null) ? $t['text'] : '', $list);
    }

    /** The Settings page's "Test key": DeepL's usage counters, or an error message. */
    public static function usage(string $key): array
    {
        $r = self::request('GET', self::host($key) . '/v2/usage', $key, null);
        return ['character_count' => (int) ($r['character_count'] ?? 0), 'character_limit' => (int) ($r['character_limit'] ?? 0)];
    }

    private static function request(string $method, string $url, string $key, ?array $body): array
    {
        if (!function_exists('curl_init')) {
            throw new TranslatorException('PHP has no cURL on this server');
        }
        $ch = curl_init($url);
        $headers = ['Authorization: DeepL-Auth-Key ' . $key, 'Accept: application/json'];
        $opts = [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 8,
            CURLOPT_TIMEOUT => 20,
            CURLOPT_USERAGENT => 'php-deepl-client/1.0',
            CURLOPT_FOLLOWLOCATION => false,
        ];
        if ($method === 'POST') {
            $headers[] = 'Content-Type: application/json';
            $opts[CURLOPT_POST] = true;
            $opts[CURLOPT_POSTFIELDS] = json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        }
        $opts[CURLOPT_HTTPHEADER] = $headers;
        curl_setopt_array($ch, $opts);
        $raw = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        if ($raw === false) {
            throw new TranslatorException('Could not reach DeepL: ' . $err);
        }
        $data = json_decode((string) $raw, true);
        if ($status !== 200) {
            $why = [
                400 => 'DeepL rejected the request.',
                403 => 'DeepL refused the key (wrong key, or a Free key used on the Pro address).',
                413 => 'The text is too long for one DeepL request.',
                429 => 'Too many requests to DeepL: try again in a minute.',
                456 => 'The DeepL character quota for this period is used up.',
            ][$status] ?? 'DeepL answered with an error (' . $status . '). Try again later.';
            $msg = is_array($data) ? (string) ($data['message'] ?? ($data['error']['message'] ?? '')) : '';
            throw new TranslatorException($why . ($msg !== '' ? ' (' . mb_substr($msg, 0, 200) . ')' : ''));
        }
        if (!is_array($data)) {
            throw new TranslatorException('DeepL sent an answer that is not JSON');
        }
        return $data;
    }
}
