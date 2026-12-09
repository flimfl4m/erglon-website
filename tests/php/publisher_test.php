<?php
// The publisher's token replacement (Publisher::productPage) against the built templates, in every language, with a
// hostile product: every token and slot is filled; nothing the product says becomes markup; text that looks like a
// token or a slot stays text (strtr never rescans what it inserted). Products are as they were before the news pages:
// the head lists every language (Render::head's canonical and alternates now serve posts too), and the inline guard
// keeps the hash the page's CSP allows. Needs `npm run build` (dist/private/).
declare(strict_types=1);

$root = dirname(__DIR__, 2);
define('ERG_SITE_ROOT', $root . '/dist');
define('ERG_PRIVATE', ERG_SITE_ROOT . '/private');
if (!is_file(ERG_PRIVATE . '/templates/product.en.html')) {
    fwrite(STDERR, "publisher: dist/private/templates is missing: run npm run build first\n");
    exit(1);
}
require $root . '/public/private/lib/core.php';
spl_autoload_register(static function (string $class) use ($root): void {
    $file = $root . '/public/private/lib/' . $class . '.php';
    if (preg_match('/^[A-Z][A-Za-z0-9]+$/', $class) === 1 && is_file($file)) {
        require $file;
    }
});

$hostile = '<img src=x onerror=alert(1)>"\'</script><script>alert(2)</script>';
$product = static function (string $name, string $extra) {
    return [
        'id' => 1,
        'slug' => 'test-product',
        'name' => $name,
        'summary' => 'Summary ' . $extra . ' %%SKU%% <!--slot:head-->',
        'sku' => 'SKU-1 ' . $extra,
        'category' => ['id' => 1, 'slug' => 'thermal-cores', 'name' => 'Cores ' . $extra],
        'image' => null,
        'images' => [],
        'specs' => [['label' => 'Label ' . $extra, 'value' => 'Value ' . $extra]],
        'tables' => [],
        'description_md' => "Text " . $extra . "\n\n%%NAME%% <!--slot:details-->",
        'highlights' => ['One ' . $extra, '%%HL2%%', '<!--slot:data-->'],
        'fov' => null,
        'video_url' => null,
        'updated_at' => '2026-12-01 10:00:00',
        'revision' => 3,
    ];
};

$fail = 0;
$check = static function (bool $ok, string $what) use (&$fail): void {
    if (!$ok) {
        $fail++;
        fwrite(STDERR, "FAIL $what\n");
    }
};
$tags = static function (string $html): array {
    preg_match_all('#<(/?)(script|img|iframe|object|embed|svg|style)\b#i', $html, $m, PREG_SET_ORDER);
    $count = [];
    foreach ($m as $x) {
        $k = $x[1] . strtolower($x[2]);
        $count[$k] = ($count[$k] ?? 0) + 1;
    }
    ksort($count);
    return $count;
};
// Every inline script (the guard) is one the page's Content-Security-Policy allows by its hash, as prerender.mjs wrote
// it: no token or address the publisher replaces may occur in the guard.
$cspAllows = static function (string $html): bool {
    if (preg_match('#<meta http-equiv="Content-Security-Policy" content="([^"]*)">#', $html, $csp) !== 1 || preg_match_all('#<script>(.*?)</script>#s', $html, $inline) < 1) {
        return false;
    }
    foreach ($inline[1] as $js) {
        if (!str_contains($csp[1], "'sha256-" . base64_encode(hash('sha256', $js, true)) . "'")) {
            return false;
        }
    }
    return true;
};

foreach (ERG_LANGS as $lang) {
    $tpl = (string) file_get_contents(ERG_PRIVATE . "/templates/product.$lang.html");
    $plain = Publisher::productPage($tpl, $product('Plain Name', 'plain'), [], [], $lang);
    $evil = Publisher::productPage($tpl, $product($hostile, $hostile), [], [], $lang);

    // Every token and slot of the template is filled; the only ones left are the product's own text, as text.
    preg_match_all('/%%[A-Z0-9_]+%%/', $plain, $left);
    $check(array_diff(array_unique($left[0]), ['%%SKU%%', '%%NAME%%', '%%HL2%%']) === [], "$lang: a template token was left unfilled: " . implode(' ', array_unique($left[0])));
    $check(strpos($plain, '<!--slot:') === false, "$lang: a slot was left in the page (or product text became one)");
    $check(strpos($plain, '/product/x-template/') === false, "$lang: the template's own address was left in the page");
    $check(strpos($plain, '/product/test-product/') !== false, "$lang: the product's address is missing");
    $check(substr_count($plain, '<!doctype html>') + substr_count($plain, '<!DOCTYPE html>') === 1, "$lang: not one document");

    // The page is its own canonical, with an alternate for every language and x-default for the English page.
    $url = static fn (string $l): string => site_url() . Render::productPath($l, 'test-product');
    preg_match_all('#<link rel="canonical" href="([^"]*)">#', $plain, $canon);
    preg_match_all('#<link rel="alternate" hreflang="([^"]*)" href="([^"]*)">#', $plain, $alt, PREG_SET_ORDER);
    $want = array_map(static fn (string $l): string => "$l {$url($l)}", ERG_LANGS);
    $want[] = "x-default {$url('en')}";
    $got = array_map(static fn (array $a): string => "$a[1] $a[2]", $alt);
    $check($canon[1] === [$url($lang)] && $got === $want, "$lang: the canonical or the alternates changed: " . implode(' | ', array_merge($canon[1], $got)));

    // The hostile product adds no element of its own: the same tags as the plain one, and its text only escaped.
    $check($tags($evil) === $tags($plain), "$lang: hostile text changed the markup: " . json_encode($tags($evil)) . ' vs ' . json_encode($tags($plain)));
    // (Inside the JSON it reads "\u003Cimg src=x onerror=…", which is inert.)
    $check(stripos($evil, '<img src=x') === false, "$lang: the hostile image tag is in the page unescaped");
    $check(strpos($evil, '<script>alert(2)') === false, "$lang: the hostile script is in the page");

    // The embedded data parses and carries the name exactly.
    $check(preg_match('#<script type="application/json" id="page-data">(.*?)</script>#s', $evil, $m) === 1, "$lang: no page data");
    $data = json_decode($m[1] ?? 'null', true);
    $check(is_array($data) && $data['name'] === $hostile && $data['lang'] === $lang, "$lang: the page data does not round-trip");

    // The head: the title and every JSON-LD block parse, and carry the name exactly.
    $check(preg_match('#<title>(.*?)</title>#s', $evil, $t) === 1 && str_contains(html_entity_decode($t[1], ENT_QUOTES | ENT_HTML5), $hostile), "$lang: the title lacks the name");
    preg_match_all('#<script type="application/ld\+json">(.*?)</script>#s', $evil, $ld);
    $names = [];
    foreach ($ld[1] as $block) {
        $o = json_decode($block, true);
        $check(is_array($o), "$lang: a JSON-LD block does not parse");
        if (is_array($o) && ($o['@type'] ?? '') === 'Product') {
            $names[] = $o['name'];
        }
    }
    $check($names === [$hostile], "$lang: the Product JSON-LD lacks the name");

    // The page hydrates, so the hero is what Product.tsx renders from the page data: one chip per highlight, no
    // list without highlights, and without a picture the plain mark with nothing preloaded.
    $chips = static fn (string $html): int => substr_count($html, '<li class="chip">');
    $check($chips($plain) === 3 && strpos($plain, '<li class="chip"></li>') === false, "$lang: not one chip per highlight");
    $check(str_contains($plain, Publisher::NO_IMAGE) && !str_contains($plain, 'as="image"') && !str_contains($plain, 'product-placeholder'), "$lang: a product without a picture should show the plain mark and preload nothing");
    $bare = $product('Bare', 'bare');
    $bare['highlights'] = [];
    $check(!str_contains(Publisher::productPage($tpl, $bare, [], [], $lang), 'product-hero__chips'), "$lang: a product without highlights still has a list");
    $pictured = $product('Pictured', 'pictured');
    $pictured['image'] = ['src' => '/assets/catalog/x/a.800.webp', 'srcset' => '/assets/catalog/x/a.480.webp 480w, /assets/catalog/x/a.800.webp 800w', 'alt' => '', 'w' => 800, 'h' => 600, 'og' => '/og/x.jpg', 'large' => '/assets/catalog/x/a.1600.webp'];
    $page = Publisher::productPage($tpl, $pictured, [], [], $lang);
    $check(str_contains($page, '<img src="/assets/catalog/x/a.800.webp"') && str_contains($page, 'imageSrcSet="/assets/catalog/x/a.480.webp 480w') && str_contains($page, 'alt="Pictured"') && !str_contains($page, Publisher::NO_IMAGE), "$lang: the picture, its preload or its alt text is wrong");

    $check($cspAllows($plain) && $cspAllows($evil) && $cspAllows($page), "$lang: the page's CSP no longer allows its inline guard (filling the page changed it)");
}

$n = count(ERG_LANGS);
echo $fail ? "publisher: $fail failure(s)\n" : "publisher: product pages in $n languages fill every token, keep their head and their CSP, and hostile text stays text\n";
exit($fail ? 1 : 0);
