<?php
// Uploads.php for the news. attachmentType: a news attachment's type comes from its bytes, never from
// its name. PDF: the %PDF- head and libmagic's application/pdf. DOC: an OLE file holding the stream name WordDocument
// and no VBA project (macros). DOCX: a ZIP whose central directory, read without ext-zip, lists [Content_Types].xml
// and word/document.xml and no vbaProject.bin (that is a DOCM). Anything else, and an empty or too large file, gets
// the one code invalid_attachment. Every seed attachment is recognised. Then, on a site root of its own: news pictures
// and their link preview, refusals before anything is stored, which files a delete may touch, and the post's folder
// pruned once empty. Writes only in sys_get_temp_dir(); run it in the harness, which has fileinfo and GD.
declare(strict_types=1);

$root = dirname(__DIR__, 2);
// attachmentType needs no other class: Uploads.php alone, and no autoloader until part 3.
require $root . '/public/private/lib/Uploads.php';
// As bootstrap.php has it: a warning is an exception, so an unguarded warning in Uploads.php fails here.
set_error_handler(static function (int $no, string $message, string $file, int $line): bool {
    if ((error_reporting() & $no) === 0) {
        return false;
    }
    throw new ErrorException($message, 0, $no, $file, $line);
});
$tmp = sys_get_temp_dir() . '/uploads-test-' . getmypid();
$rmTree = static function (string $dir) use (&$rmTree): void {
    foreach (is_dir($dir) ? (array) scandir($dir) : [] as $name) {
        if ($name !== '.' && $name !== '..') {
            is_dir("$dir/$name") && !is_link("$dir/$name") ? $rmTree("$dir/$name") : unlink("$dir/$name");
        }
    }
    if (is_dir($dir)) {
        rmdir($dir);
    }
};
register_shutdown_function(static fn () => $rmTree($tmp));
mkdir("$tmp/in", 0775, true);

$fail = 0;
$count = 0;
$check = static function (bool $ok, string $what) use (&$fail, &$count): bool {
    $count++;
    if (!$ok) {
        $fail++;
        fwrite(STDERR, "FAIL $what\n");
    }
    return $ok;
};
$same = static function (string $what, mixed $expected, mixed $got) use (&$fail, &$count): bool {
    $count++;
    if ($got === $expected) {
        return true;
    }
    $fail++;
    fwrite(STDERR, "FAIL $what\n  expected: " . json_encode($expected, JSON_UNESCAPED_SLASHES) . "\n  got:      " . json_encode($got, JSON_UNESCAPED_SLASHES) . "\n");
    return false;
};
/** What attachmentType says of a file: its type, or the exception it throws. */
$type = static function (string $path): string {
    try {
        return Uploads::attachmentType($path);
    } catch (Throwable $e) {
        return get_class($e) . ': ' . $e->getMessage();
    }
};
$refused = 'DomainException: invalid_attachment';

// ---------- 1. attachmentType on files made here ----------

$u16 = static fn (string $s): string => chunk_split($s, 1, "\0");
$ole = "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1";
// Filler that holds no stream name.
$pad = static fn (int $n): string => str_repeat("\x00\x01", intdiv($n, 2)) . str_repeat("\x00", $n % 2);
/** A ZIP of stored entries, built by hand; $eocd may change the fields of its end of central directory record. */
$zip = static function (array $entries, string $comment = '', ?callable $eocd = null): string {
    $out = '';
    $cd = '';
    foreach ($entries as $name => $data) {
        $name = (string) $name;
        $crc = crc32($data);
        $offset = strlen($out);
        $out .= "PK\x03\x04" . pack('vvvvvVVVvv', 20, 0, 0, 0, 0x21, $crc, strlen($data), strlen($data), strlen($name), 0) . $name . $data;
        $cd .= "PK\x01\x02" . pack('vvvvvvVVVvvvvvVV', 20, 20, 0, 0, 0, 0x21, $crc, strlen($data), strlen($data), strlen($name), 0, 0, 0, 0, 0, $offset) . $name;
    }
    $e = ['disk' => 0, 'cdDisk' => 0, 'onDisk' => count($entries), 'total' => count($entries), 'cdSize' => strlen($cd), 'cdOffset' => strlen($out)];
    if ($eocd) {
        $e = $eocd($e);
    }
    return $out . $cd . "PK\x05\x06" . pack('vvvvVVv', $e['disk'], $e['cdDisk'], $e['onDisk'], $e['total'], $e['cdSize'], $e['cdOffset'], strlen($comment)) . $comment;
};
$docx = ['[Content_Types].xml' => '<Types/>', 'word/document.xml' => '<w:document/>'];
$pdf = "%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n";
// attachmentType reads a DOC in 1 MB pieces: names cut by a piece's end, and names far into the file.
$piece = 1 << 20;
$cases = [
    'a minimal PDF' => [$pdf, 'pdf'],
    'HTML named .pdf' => ["<html><body>not a pdf</body></html>\n", null],
    'text named .pdf' => ["just some text, long enough\n", null],
    '%PDF- then junk: libmagic calls it a PDF' => ['%PDF-' . str_repeat("\xFF\xFE", 40), 'pdf'],
    'an empty file' => ['', null],
    'seven bytes' => ['%PDF-1.', null],
    'a program (MZ) named .docx' => ["MZ\x90\x00\x03\x00\x00\x00" . str_repeat("\x00", 200), null],
    'OLE with the UTF-16 stream name WordDocument' => [$ole . $pad(500) . $u16('WordDocument') . $pad(500), 'doc'],
    'OLE without it (an XLS, say)' => [$ole . $pad(2000), null],
    'OLE with WordDocument in 8-bit text only' => [$ole . $pad(100) . 'WordDocument' . $pad(100), null],
    'OLE with WORDDOCUMENT (stream names are matched as Word writes them)' => [$ole . $pad(100) . $u16('WORDDOCUMENT') . $pad(100), null],
    'OLE with WordDocument and _VBA_PROJECT (macros)' => [$ole . $pad(100) . $u16('WordDocument') . $pad(100) . $u16('_VBA_PROJECT') . $pad(100), null],
    'OLE with _vba_project in lower case, before WordDocument' => [$ole . $pad(100) . $u16('_vba_project') . $pad(100) . $u16('WordDocument'), null],
    'OLE with _VBA_PROJECT in 8-bit text only' => [$ole . $pad(100) . $u16('WordDocument') . $pad(100) . '_VBA_PROJECT' . $pad(100), 'doc'],
    'WordDocument cut by the end of the first 1 MB piece' => [$ole . $pad($piece - 8 - 11) . $u16('WordDocument') . $pad(5000), 'doc'],
    '_VBA_PROJECT cut by the end of the first 1 MB piece' => [$ole . $u16('WordDocument') . $pad($piece - 8 - 24 - 13) . $u16('_VBA_PROJECT') . $pad(5000), null],
    'WordDocument after 3 MB' => [$ole . $pad(3 * $piece + 77) . $u16('WordDocument'), 'doc'],
    '_VBA_Project after 2 MB' => [$ole . $u16('WordDocument') . $pad(2 * $piece + 1) . $u16('_VBA_Project'), null],
    'a DOCX' => [$zip($docx), 'docx'],
    'a DOCX with folder entries and more parts' => [$zip(['_rels/' => '', '_rels/.rels' => '<x/>'] + $docx + ['word/styles.xml' => '<s/>']), 'docx'],
    'a DOCX with a ZIP comment' => [$zip($docx, 'made by a tool'), 'docx'],
    'a DOCX whose names are in another case' => [$zip(['[CONTENT_TYPES].XML' => '<Types/>', 'Word/Document.xml' => '<w/>']), 'docx'],
    'a DOCM (word/vbaProject.bin)' => [$zip($docx + ['word/vbaProject.bin' => 'vba']), null],
    'a DOCM with the name in upper case' => [$zip($docx + ['WORD/VBAPROJECT.BIN' => 'vba']), null],
    'a vbaProject.bin in another folder' => [$zip($docx + ['x/y/vbaproject.bin' => 'vba']), null],
    'an XLSX' => [$zip(['[Content_Types].xml' => '<Types/>', 'xl/workbook.xml' => '<w/>']), null],
    'a ZIP of a text file named .docx' => [$zip(['readme.txt' => 'x']), null],
    'a ZIP of [Content_Types].xml alone' => [$zip(['[Content_Types].xml' => '<Types/>']), null],
    'an empty ZIP' => [$zip([]), null],
    'ZIP64: 0xFFFF entries' => [$zip($docx, '', static fn (array $e): array => ['total' => 0xFFFF] + $e), null],
    'ZIP64: the directory at 0xFFFFFFFF' => [$zip($docx, '', static fn (array $e): array => ['cdOffset' => 0xFFFFFFFF] + $e), null],
    'a directory longer than said' => [$zip($docx, '', static fn (array $e): array => ['cdSize' => $e['cdSize'] + 10] + $e), null],
    'a directory past the end record' => [$zip($docx, '', static fn (array $e): array => ['cdOffset' => $e['cdOffset'] + 4000] + $e), null],
    'more entries than the directory holds' => [$zip($docx, '', static fn (array $e): array => ['total' => 3] + $e), null],
    'a directory one byte off' => [$zip($docx, '', static fn (array $e): array => ['cdOffset' => $e['cdOffset'] - 1] + $e), null],
    'no end record' => [substr($zip($docx), 0, -22), null],
    'a cut end record' => [substr($zip($docx), 0, -5), null],
    'a false end record in the comment' => [$zip($docx, "PK\x05\x06" . str_repeat("\xFF", 18)), null],
    'a local header and nothing else' => ["PK\x03\x04" . str_repeat("\x00", 100), null],
];
$i = 0;
foreach ($cases as $what => [$bytes, $expect]) {
    $path = "$tmp/in/case-" . ++$i;
    file_put_contents($path, $bytes);
    $same($what, $expect ?? $refused, $type($path));
    unlink($path);
}

// The size limit: 25 MiB passes, one byte more does not. A sparse file, read to its end.
$big = "$tmp/in/big";
$fh = fopen($big, 'wb');
fwrite($fh, $ole);
ftruncate($fh, Uploads::ATTACHMENT_MAX_BYTES - strlen($u16('WordDocument')));
fseek($fh, 0, SEEK_END);
fwrite($fh, $u16('WordDocument'));
fclose($fh);
clearstatcache();
$same('the test DOC is 25 MiB', Uploads::ATTACHMENT_MAX_BYTES, filesize($big));
$same('a 25 MiB DOC with its stream name at the very end', 'doc', $type($big));
file_put_contents($big, 'x', FILE_APPEND);
clearstatcache();
$same('one byte over 25 MiB', $refused, $type($big));
unlink($big);
$same('a folder', $refused, $type("$tmp/in"));
$same('a path where nothing is', $refused, $type("$tmp/in/nothing-here.pdf"));

// ---------- 2. attachmentType on the seed attachments ----------

$seed = [];
foreach (['pdf', 'doc', 'docx'] as $ext) {
    $files = (array) glob("$root/public/files/news/*/*.$ext");
    $seed[$ext] = count($files);
    $check($files !== [], "there are seed .$ext attachments");
    foreach ($files as $f) {
        $same('seed ' . substr((string) $f, strlen("$root/public/")), $ext, $type((string) $f));
    }
}
$firstDoc = (string) ((array) glob("$root/public/files/news/*/*.doc"))[0];
$firstDocx = (string) ((array) glob("$root/public/files/news/*/*.docx"))[0];
$firstPdf = (string) ((array) glob("$root/public/files/news/*/*.pdf"))[0];
file_put_contents("$tmp/in/macros.doc", (string) file_get_contents($firstDoc) . $u16('_VBA_PROJECT'));
$same('a seed DOC with a VBA project added', $refused, $type("$tmp/in/macros.doc"));
// The bytes decide, never the name.
copy($firstDocx, "$tmp/in/named.pdf");
copy($firstPdf, "$tmp/in/named.docx");
copy($firstDoc, "$tmp/in/named");
$same('a DOCX named .pdf, a PDF named .docx and a DOC without a name', ['docx', 'pdf', 'doc'],
    [$type("$tmp/in/named.pdf"), $type("$tmp/in/named.docx"), $type("$tmp/in/named")]);

// ---------- 3. The file helpers, on a site root of their own ----------

define('ERG_SITE_ROOT', "$tmp/site");
define('ERG_PRIVATE', ERG_SITE_ROOT . '/private');
mkdir(ERG_PRIVATE, 0775, true);
require $root . '/public/private/lib/core.php';
spl_autoload_register(static function (string $class) use ($root): void {
    $file = $root . '/public/private/lib/' . $class . '.php';
    if (preg_match('/^[A-Z][A-Za-z0-9]+$/', $class) === 1 && is_file($file)) {
        require $file;
    }
});
$uploads = ERG_SITE_ROOT . '/uploads';
$same('uploads live in the site root\'s uploads/', $uploads, Uploads::root());
$threw = static function (callable $fn): string {
    try {
        $fn();
        return 'nothing thrown';
    } catch (Throwable $e) {
        return get_class($e) . ': ' . $e->getMessage();
    }
};

// storeAttachment judges the bytes and the post first: a refused file leaves no folder behind.
file_put_contents("$tmp/in/text.pdf", "just some text, long enough\n");
file_put_contents("$tmp/in/min.pdf", $pdf);
$same('storeAttachment: a refused file', $refused, $threw(static fn () => Uploads::storeAttachment("$tmp/in/text.pdf", 'Text', 7)));
$same('storeAttachment: not a post id', 'InvalidArgumentException: bad post id', $threw(static fn () => Uploads::storeAttachment("$tmp/in/min.pdf", 'PDF', 0)));
$check(!is_dir($uploads), 'storeAttachment: nothing created for a refused upload');

// News pictures: uploads/news/<post id>/, every width up to the picture's own, and a link preview that fills
// 1200 x 630, cropped to the middle. Three bands along the long side; only the middle one reaches the preview.
$gd = Uploads::gdStatus();
if ($check($gd === ['gd' => true, 'webp' => true, 'jpeg' => true], 'GD with WebP and JPEG (run this test in the harness: node scripts/check-php.mjs)')) {
    $bands = static function (string $path, int $w, int $h, int $edge): void {
        $im = imagecreatetruecolor($w, $h);
        $colours = [imagecolorallocate($im, 255, 0, 0), imagecolorallocate($im, 0, 200, 0), imagecolorallocate($im, 0, 0, 255)];
        $wide = $w >= $h;
        $long = $wide ? $w : $h;
        foreach ([[0, $edge - 1], [$edge, $long - $edge - 1], [$long - $edge, $long - 1]] as $k => [$a, $b]) {
            $wide ? imagefilledrectangle($im, $a, 0, $b, $h - 1, $colours[$k]) : imagefilledrectangle($im, 0, $a, $w - 1, $b, $colours[$k]);
        }
        imagepng($im, $path);
        imagedestroy($im);
    };
    $near = static function (GdImage $im, int $x, int $y, array $rgb, int $tol): bool {
        $c = imagecolorat($im, $x, $y);
        return abs((($c >> 16) & 255) - $rgb[0]) <= $tol && abs((($c >> 8) & 255) - $rgb[1]) <= $tol && abs(($c & 255) - $rgb[2]) <= $tol;
    };
    // Wide 2000 x 500: the preview takes 952 x 500 from x = 524. Tall 500 x 2000: 500 x 263 from y = 868. The middle
    // band starts 10 px before that, so resampling at the crop's edges never reaches red or blue.
    $stored = [];
    foreach ([['wide', 2000, 500, 514, [480, 960, 1600]], ['tall', 500, 2000, 858, [480, 500]], ['small', 600, 400, 0, [480, 600]]] as [$name, $w, $h, $edge, $widths]) {
        $file = "$tmp/in/$name.png";
        if ($edge > 0) {
            $bands($file, $w, $h, $edge);
        } else {
            $im = imagecreatetruecolor($w, $h);
            imagefill($im, 0, 0, imagecolorallocate($im, 0, 200, 0));
            imagepng($im, $file);
            imagedestroy($im);
        }
        $img = $stored[$name] = Uploads::storeNewsImage($file, 42);
        $check(preg_match('~^/uploads/news/42/[a-f0-9]{16}$~D', $img['path_base']) === 1, "$name picture: stored under uploads/news/42/ with a generated name: {$img['path_base']}");
        $largest = $widths[count($widths) - 1];
        $same("$name picture: WebP at every width up to its own", ['ext' => 'webp', 'widths' => $widths, 'width' => $largest, 'height' => (int) round($h * $largest / $w)],
            array_intersect_key($img, ['ext' => 1, 'widths' => 1, 'width' => 1, 'height' => 1]));
        foreach ($widths as $x) {
            $info = @getimagesize(ERG_SITE_ROOT . $img['path_base'] . ".$x.webp");
            $same("$name picture: the $x px file", [$x, IMAGETYPE_WEBP], is_array($info) ? [$info[0], $info[2]] : null);
        }
        $og = ERG_SITE_ROOT . $img['path_base'] . '.og.jpg';
        $info = @getimagesize($og);
        $same("$name picture: the link preview is a 1200 x 630 JPEG", [1200, 630, IMAGETYPE_JPEG], is_array($info) ? [$info[0], $info[1], $info[2]] : null);
        $im = imagecreatefromjpeg($og);
        $off = [];
        foreach ([[0, 0], [1199, 0], [0, 629], [1199, 629], [600, 315], [3, 315], [1196, 315], [600, 2], [600, 627]] as [$x, $y]) {
            if (!$near($im, $x, $y, [0, 200, 0], 40)) {
                $off[] = "$x,$y";
            }
        }
        $same("$name picture: the preview is filled from the middle (no plate, no outer band)", [], $off);
        imagedestroy($im);
    }
    $same('a news picture: not a post id', 'InvalidArgumentException: bad post id', $threw(static fn () => Uploads::storeNewsImage("$tmp/in/small.png", 0)));
    $same('a news picture: not a picture', 'DomainException: invalid_image', $threw(static fn () => Uploads::storeNewsImage("$tmp/in/text.pdf", 42)));
    $check(!is_dir("$uploads/news/0"), 'a news picture: no folder for a bad post id');
    $names = [];
    foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($uploads, FilesystemIterator::SKIP_DOTS)) as $f) {
        $names[] = substr((string) $f, strlen($uploads) + 1);
    }
    $check($names !== [] && !preg_grep('~^(index\.html|news/index\.html|news/42/(index\.html|[a-f0-9]{16}\.(\d+\.webp|og\.jpg)))$~D', $names, PREG_GREP_INVERT),
        'news pictures: only generated names, and an empty index.html in each new folder: ' . implode(', ', $names));
    // deleteImageFiles reaches news uploads, never seed pictures.
    $base = $stored['wide']['path_base'];
    Uploads::deleteImageFiles(['origin' => 'seed', 'path_base' => $base]);
    $same('deleteImageFiles: a seed row deletes nothing', 4, count((array) glob(ERG_SITE_ROOT . $base . '.*')));
    Uploads::deleteImageFiles(['origin' => 'upload', 'path_base' => $base]);
    $same('deleteImageFiles: an uploaded picture\'s three widths and preview go', [], glob(ERG_SITE_ROOT . $base . '.*'));
    $check(count((array) glob("$uploads/news/42/*.og.jpg")) === 2, 'deleteImageFiles: the other pictures stay');
    foreach (['tall', 'small'] as $name) {
        Uploads::deleteImageFiles(['origin' => 'upload', 'path_base' => $stored[$name]['path_base']]);
    }
    $same('deleteImageFiles: every picture gone, the stub left', ['index.html'], array_values(array_diff((array) scandir("$uploads/news/42"), ['.', '..'])));
}

// deleteAttachmentFile deletes an upload's own file and nothing else: never a seed file under /files/, a picture, or
// a product's PDF.
$dir = Uploads::dir('news/7');
$name = 'abcdef0123456789-obrazets.pdf';
$others = [ERG_SITE_ROOT . '/files/news/seed-post/obrazets.pdf', "$dir/abcdef0123456789.960.webp", Uploads::dir('docs') . '/abcdef0123456789-manual.pdf'];
foreach (["$dir/$name", ...$others] as $f) {
    if (!is_dir(dirname($f))) {
        mkdir(dirname($f), 0775, true);
    }
    file_put_contents($f, $pdf);
}
$upload = "/uploads/news/7/$name";
$allThere = static fn (): bool => count(array_filter(["$dir/$name", ...$others], 'is_file')) === 4;
foreach ([
    'a seed row' => ['origin' => 'seed', 'file_path' => $upload],
    'no path' => ['origin' => 'upload'],
    'a null path' => ['origin' => 'upload', 'file_path' => null],
    'a path through ..' => ['origin' => 'upload', 'file_path' => "/uploads/news/7/../7/$name"],
    'an upload row naming a seed file' => ['origin' => 'upload', 'file_path' => '/files/news/seed-post/obrazets.pdf'],
    'an upload row naming a picture' => ['origin' => 'upload', 'file_path' => '/uploads/news/7/abcdef0123456789.960.webp'],
    'an upload row naming a product PDF' => ['origin' => 'upload', 'file_path' => '/uploads/docs/abcdef0123456789-manual.pdf'],
] as $what => $row) {
    Uploads::deleteAttachmentFile($row);
    $check($allThere(), "deleteAttachmentFile: $what deletes nothing");
}
Uploads::deleteAttachmentFile(['origin' => 'upload', 'file_path' => $upload]);
$check(!is_file("$dir/$name") && count(array_filter($others, 'is_file')) === 3, 'deleteAttachmentFile: the upload\'s own file goes, nothing else');
Uploads::deleteAttachmentFile(['origin' => 'upload', 'file_path' => $upload]);
$check(count(array_filter($others, 'is_file')) === 3, 'deleteAttachmentFile: a file already gone is no error');
Uploads::pruneNewsFolder(7);
$check(is_dir($dir), 'pruneNewsFolder: a folder with a picture left in it stays');
unlink("$dir/abcdef0123456789.960.webp");
Uploads::pruneNewsFolder(7);
Uploads::pruneNewsFolder(42);
$check(!is_dir($dir) && !is_dir("$uploads/news/42") && is_file("$uploads/news/index.html"), 'pruneNewsFolder: a post\'s folder with only its stub goes; uploads/news/ stays');
Uploads::pruneNewsFolder(7);
Uploads::pruneNewsFolder(0);
Uploads::pruneNewsFolder(-1);
$check(is_dir("$uploads/news") && is_dir(ERG_SITE_ROOT . '/files/news/seed-post'), 'pruneNewsFolder: a missing folder or a bad id changes nothing');

$total = array_sum($seed);
echo $fail ? "uploads: $fail of $count checks failed\n"
    : "uploads: $count checks pass (attachmentType: " . count($cases) . " made files, 25 MiB limit, $total seed attachments: {$seed['pdf']} PDF, {$seed['doc']} DOC, {$seed['docx']} DOCX; news pictures; deletes and pruning)\n";
exit($fail ? 1 : 0);
