<?php
// Uploaded product images and PDFs, news pictures and attachments. Files live
// in <site>/uploads/ (never in the build):
//   uploads/products/<id>/<16 hex>.<width>.webp (+ .og.jpg), uploads/docs/<16 hex>-<slug>.pdf
//   uploads/news/<post id>/<16 hex>.<width>.webp (+ .og.jpg), uploads/news/<post id>/<16 hex>-<slug>.<pdf|doc|docx>
// Client file names are never used as paths, and a document's type is judged from its bytes. Only files under
// /uploads/ are ever deleted: seed files under /files/ stay.
declare(strict_types=1);

final class Uploads
{
    public const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
    public const IMAGE_MAX_SIDE = 6000;
    public const PDF_MAX_BYTES = 25 * 1024 * 1024;
    public const ATTACHMENT_MAX_BYTES = 25 * 1024 * 1024;
    public const WIDTHS = [480, 960, 1600];
    private const PLATE = [0xee, 0xf2, 0xf7];
    private const OLE_MAGIC = "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1";
    private const ATTACHMENT_PATH = '~^/uploads/news/[0-9]+/[a-f0-9]{16}-[a-z0-9-]+\.(?:pdf|docx?)$~D';

    public static function root(): string
    {
        return Publisher::siteRoot() . '/uploads';
    }

    /** Create uploads/<rel>/ with an index.html stub in each new folder. */
    public static function dir(string $rel): string
    {
        $path = self::root();
        $parts = array_filter(explode('/', trim($rel, '/')), 'strlen');
        array_unshift($parts, '');
        foreach ($parts as $p) {
            if ($p !== '') {
                if (preg_match('/^[a-z0-9-]+$/', $p) !== 1) {
                    throw new RuntimeException('bad upload folder');
                }
                $path .= '/' . $p;
            }
            if (!is_dir($path) && !@mkdir($path, 0775, true) && !is_dir($path)) {
                throw new RuntimeException('cannot create ' . $path);
            }
            if (!is_file($path . '/index.html')) {
                @file_put_contents($path . '/index.html', '');
            }
        }
        return $path;
    }

    /** The folder of a news post's uploads, relative to uploads/. */
    private static function newsFolder(int $postId): string
    {
        if ($postId < 1) {
            throw new InvalidArgumentException('bad post id');
        }
        return 'news/' . $postId;
    }

    public static function gdStatus(): array
    {
        $gd = extension_loaded('gd');
        return ['gd' => $gd, 'webp' => $gd && function_exists('imagewebp'), 'jpeg' => $gd && function_exists('imagejpeg')];
    }

    /** Problems with an uploaded file entry from $_FILES, or ''. */
    public static function fileProblem($f, int $max): string
    {
        if (!is_array($f) || !isset($f['error'], $f['tmp_name'], $f['size']) || is_array($f['error'])) {
            return 'no_file';
        }
        if ((int) $f['error'] === UPLOAD_ERR_INI_SIZE || (int) $f['error'] === UPLOAD_ERR_FORM_SIZE) {
            return 'too_large';
        }
        if ((int) $f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file((string) $f['tmp_name'])) {
            return 'upload_failed';
        }
        if ((int) $f['size'] > $max || (int) filesize((string) $f['tmp_name']) > $max) {
            return 'too_large';
        }
        return '';
    }

    private static function mime(string $path): string
    {
        $fi = finfo_open(FILEINFO_MIME_TYPE);
        $m = $fi ? (string) finfo_file($fi, $path) : '';
        if ($fi) {
            finfo_close($fi);
        }
        return $m;
    }

    /**
     * A product image: uploads/products/<id>/<16 hex>.<width>.webp (+ .og.jpg, the image contained on the plate).
     * @return array{path_base:string, ext:string, widths:int[], width:int, height:int}
     */
    public static function storeImage(string $tmp, int $productId): array
    {
        return self::storeImageIn($tmp, 'products/' . $productId, false);
    }

    /**
     * A news picture (cover or in the text): uploads/news/<post id>/<16 hex>.<width>.webp (+ .og.jpg, the picture
     * filling 1200 x 630). Same checks and error codes as storeImage.
     * @return array{path_base:string, ext:string, widths:int[], width:int, height:int}
     */
    public static function storeNewsImage(string $tmp, int $postId): array
    {
        return self::storeImageIn($tmp, self::newsFolder($postId), true);
    }

    /**
     * Re-encode an uploaded image (strips metadata) at every width up to its own, into uploads/<folder>/.
     * @return array{path_base:string, ext:string, widths:int[], width:int, height:int}
     * @throws DomainException gd_missing | invalid_image | image_dimensions
     */
    private static function storeImageIn(string $tmp, string $folder, bool $ogFill): array
    {
        $gd = self::gdStatus();
        if (!$gd['gd'] || (!$gd['webp'] && !$gd['jpeg'])) {
            throw new DomainException('gd_missing');
        }
        $mime = self::mime($tmp);
        $info = @getimagesize($tmp);
        $types = ['image/jpeg' => IMAGETYPE_JPEG, 'image/png' => IMAGETYPE_PNG, 'image/webp' => IMAGETYPE_WEBP];
        if (!isset($types[$mime]) || !is_array($info) || ($info[2] ?? null) !== $types[$mime]) {
            throw new DomainException('invalid_image');
        }
        [$w, $h] = [(int) $info[0], (int) $info[1]];
        if ($w < 16 || $h < 16 || $w > self::IMAGE_MAX_SIDE || $h > self::IMAGE_MAX_SIDE) {
            throw new DomainException('image_dimensions');
        }
        @ini_set('memory_limit', '512M');
        $src = match ($mime) {
            'image/jpeg' => @imagecreatefromjpeg($tmp),
            'image/png' => @imagecreatefrompng($tmp),
            'image/webp' => function_exists('imagecreatefromwebp') ? @imagecreatefromwebp($tmp) : false,
        };
        if (!$src instanceof GdImage) {
            throw new DomainException('invalid_image');
        }
        if ($mime === 'image/jpeg' && function_exists('exif_read_data')) {
            $o = (int) ((@exif_read_data($tmp)['Orientation'] ?? 1));
            $rot = [3 => 180, 6 => -90, 8 => 90][$o] ?? 0;
            if ($rot !== 0) {
                $r = imagerotate($src, $rot, 0);
                if ($r instanceof GdImage) {
                    imagedestroy($src);
                    $src = $r;
                    [$w, $h] = [imagesx($src), imagesy($src)];
                }
            }
        }
        imagealphablending($src, true);
        imagesavealpha($src, true);
        $dir = self::dir($folder);
        $name = random_hex(8);
        $ext = $gd['webp'] ? 'webp' : 'jpg';
        $widths = [];
        foreach (self::WIDTHS as $target) {
            $tw = min($target, $w);
            if (in_array($tw, $widths, true)) {
                continue;
            }
            $th = max(1, (int) round($h * $tw / $w));
            $dst = imagecreatetruecolor($tw, $th);
            if ($ext === 'jpg') {
                imagefill($dst, 0, 0, imagecolorallocate($dst, ...self::PLATE));
            } else {
                imagealphablending($dst, false);
                imagesavealpha($dst, true);
                imagefill($dst, 0, 0, imagecolorallocatealpha($dst, 0, 0, 0, 127));
                imagealphablending($dst, true);
            }
            imagecopyresampled($dst, $src, 0, 0, 0, 0, $tw, $th, $w, $h);
            $file = $dir . '/' . $name . '.' . $tw . '.' . $ext;
            $ok = $ext === 'webp' ? imagewebp($dst, $file, 82) : imagejpeg($dst, $file, 84);
            imagedestroy($dst);
            if (!$ok) {
                throw new RuntimeException('could not write ' . $file);
            }
            $widths[] = $tw;
        }
        // Link preview: 1200 x 630 JPEG on the plate's light ground. A product image is contained in it. A news
        // picture fills it: scaled to cover the frame, cropped to its middle. Transparent pixels show the plate.
        if ($gd['jpeg']) {
            $og = imagecreatetruecolor(1200, 630);
            imagefill($og, 0, 0, imagecolorallocate($og, ...self::PLATE));
            if ($ogFill) {
                $s = max(1200 / $w, 630 / $h);
                $sw = min($w, (int) round(1200 / $s));
                $sh = min($h, (int) round(630 / $s));
                imagecopyresampled($og, $src, 0, 0, (int) (($w - $sw) / 2), (int) (($h - $sh) / 2), 1200, 630, $sw, $sh);
            } else {
                $scale = min(1040 / $w, 560 / $h, 1.0);
                $ow = (int) round($w * $scale);
                $oh = (int) round($h * $scale);
                imagecopyresampled($og, $src, (int) ((1200 - $ow) / 2), (int) ((630 - $oh) / 2), 0, 0, $ow, $oh, $w, $h);
            }
            imagejpeg($og, $dir . '/' . $name . '.og.jpg', 82);
            imagedestroy($og);
        }
        imagedestroy($src);
        $largest = $widths[count($widths) - 1];
        return [
            'path_base' => '/uploads/' . $folder . '/' . $name,
            'ext' => $ext,
            'widths' => $widths,
            'width' => $largest,
            'height' => (int) round($h * $largest / $w),
        ];
    }

    /** @return array{file_path:string, file_bytes:int} */
    public static function storePdf(string $tmp, string $title): array
    {
        if (self::mime($tmp) !== 'application/pdf') {
            throw new DomainException('invalid_pdf');
        }
        $fh = fopen($tmp, 'rb');
        $head = $fh ? (string) fread($fh, 5) : '';
        if ($fh) {
            fclose($fh);
        }
        if ($head !== '%PDF-') {
            throw new DomainException('invalid_pdf');
        }
        $dir = self::dir('docs');
        $slug = substr(ProductInput::slugify($title), 0, 60) ?: 'document';
        $name = random_hex(8) . '-' . $slug . '.pdf';
        if (!move_uploaded_file($tmp, $dir . '/' . $name)) {
            throw new RuntimeException('could not store the PDF');
        }
        @chmod($dir . '/' . $name, 0644);
        return ['file_path' => '/uploads/docs/' . $name, 'file_bytes' => (int) filesize($dir . '/' . $name)];
    }

    /**
     * A news attachment, stored byte for byte as uploads/news/<post id>/<16 hex>-<slug>.<pdf|doc|docx>. The type
     * comes from the bytes (attachmentType); the slug is made from the label, else it is 'document'.
     * @return array{file_path:string, ext:string, file_bytes:int}
     * @throws DomainException invalid_attachment
     */
    public static function storeAttachment(string $tmp, string $label, int $postId): array
    {
        $ext = self::attachmentType($tmp);
        $folder = self::newsFolder($postId);
        $dir = self::dir($folder);
        $slug = Slug::make($label, 60);
        $name = random_hex(8) . '-' . ($slug !== '' ? $slug : 'document') . '.' . $ext;
        if (!move_uploaded_file($tmp, $dir . '/' . $name)) {
            throw new RuntimeException('could not store the attachment');
        }
        @chmod($dir . '/' . $name, 0644);
        return ['file_path' => '/uploads/' . $folder . '/' . $name, 'ext' => $ext, 'file_bytes' => (int) filesize($dir . '/' . $name)];
    }

    /**
     * 'pdf', 'doc' or 'docx', judged from the bytes (never from the name or the browser's type):
     * - PDF: it starts with %PDF- and its file type is application/pdf;
     * - DOC: an OLE file with a WordDocument stream and no VBA project (macros);
     * - DOCX: a ZIP whose central directory lists [Content_Types].xml and word/document.xml and no vbaProject.bin
     *   (that would be a DOCM, with macros). It is read without ext-zip, which the host may lack.
     * @throws DomainException invalid_attachment for anything else, and for files under 8 bytes or over the limit
     */
    public static function attachmentType(string $path): string
    {
        $size = is_file($path) ? (int) filesize($path) : 0;
        $fh = $size >= 8 && $size <= self::ATTACHMENT_MAX_BYTES ? @fopen($path, 'rb') : false;
        if ($fh === false) {
            throw new DomainException('invalid_attachment');
        }
        try {
            $head = (string) fread($fh, 8);
            $type = match (true) {
                str_starts_with($head, '%PDF-') => self::mime($path) === 'application/pdf' ? 'pdf' : '',
                $head === self::OLE_MAGIC => self::isWordDoc($fh) ? 'doc' : '',
                str_starts_with($head, "PK\x03\x04") => self::isWordDocx($fh, $size) ? 'docx' : '',
                default => '',
            };
        } finally {
            fclose($fh);
        }
        if ($type === '') {
            throw new DomainException('invalid_attachment');
        }
        return $type;
    }

    /**
     * An OLE file holding the stream name WordDocument and not _VBA_PROJECT. Stream names are UTF-16LE. Word finds
     * a stream whatever the case of its name, so _VBA_PROJECT is looked for in any case. Read in 1 MB pieces that
     * overlap by a name's length less one byte, so a name cut by a piece's end is found in the next.
     */
    private static function isWordDoc($fh): bool
    {
        $word = chunk_split('WordDocument', 1, "\0");
        $vba = chunk_split('_vba_project', 1, "\0");
        $keep = max(strlen($word), strlen($vba)) - 1;
        $found = false;
        $carry = '';
        rewind($fh);
        while (!feof($fh)) {
            $piece = fread($fh, 1 << 20);
            if ($piece === false || $piece === '') {
                break;
            }
            $buf = $carry . $piece;
            if (str_contains(self::lower($buf), $vba)) {
                return false;
            }
            $found = $found || str_contains($buf, $word);
            $carry = substr($buf, -$keep);
        }
        return $found;
    }

    /**
     * A ZIP whose central directory lists [Content_Types].xml and word/document.xml and no name ending in
     * vbaProject.bin. Zip64, a directory over 4 MB or 10000 entries and any record out of bounds are refused.
     */
    private static function isWordDocx($fh, int $size): bool
    {
        // The end of central directory record (22 bytes) is followed by a comment of at most 65535 bytes.
        $tail = (string) stream_get_contents($fh, min($size, 65557), max(0, $size - 65557));
        $at = strrpos($tail, "PK\x05\x06");
        if ($at === false || strlen($tail) - $at < 22) {
            return false;
        }
        $end = $size - strlen($tail) + $at;
        $e = unpack('vdisk/vcdDisk/vonDisk/vtotal/VcdSize/VcdOffset/vcommentLen', $tail, $at + 4);
        if ($e['total'] === 0xFFFF || $e['cdOffset'] === 0xFFFFFFFF || $e['total'] > 10000 || $e['cdSize'] > 4 << 20
            || $e['cdOffset'] + $e['cdSize'] > $end) {
            return false;
        }
        $cd = (string) stream_get_contents($fh, $e['cdSize'], $e['cdOffset']);
        if (strlen($cd) !== $e['cdSize']) {
            return false;
        }
        $names = [];
        $p = 0;
        for ($i = 0; $i < $e['total']; $i++) {
            // A central directory record: 46 bytes, then the name, the extra field and the comment.
            if ($p + 46 > $e['cdSize'] || substr($cd, $p, 4) !== "PK\x01\x02") {
                return false;
            }
            $r = unpack('vname/vextra/vcomment', $cd, $p + 28);
            $next = $p + 46 + $r['name'] + $r['extra'] + $r['comment'];
            if ($next > $e['cdSize']) {
                return false;
            }
            $name = self::lower(substr($cd, $p + 46, $r['name']));
            if (str_ends_with($name, 'vbaproject.bin')) {
                return false;
            }
            $names[$name] = true;
            $p = $next;
        }
        return isset($names['[content_types].xml'], $names['word/document.xml']);
    }

    /** ASCII letters in lower case, other bytes kept (strtolower may follow the locale in PHP 8.1). */
    private static function lower(string $s): string
    {
        return strtr($s, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz');
    }

    private static function safeUploadPath(string $webPath): ?string
    {
        if (preg_match('~^/uploads/(products/[0-9]+/[a-f0-9]{16}|news/[0-9]+/[a-f0-9]{16}|docs/[a-f0-9]{16}-[a-z0-9-]+)~', $webPath) !== 1
            || str_contains($webPath, '..')) {
            return null;
        }
        return Publisher::siteRoot() . $webPath;
    }

    public static function deleteImageFiles(array $img): void
    {
        if (($img['origin'] ?? '') !== 'upload') {
            return;
        }
        $base = self::safeUploadPath((string) $img['path_base']);
        if ($base === null) {
            return;
        }
        foreach ((array) glob($base . '.*') as $f) {
            if (is_string($f) && preg_match('~\.(?:[0-9]+\.(?:webp|jpg)|og\.jpg)$~', $f) === 1) {
                @unlink($f);
            }
        }
    }

    public static function deleteDocFile(array $doc): void
    {
        if (($doc['origin'] ?? '') !== 'upload' || !is_string($doc['file_path'] ?? null)) {
            return;
        }
        $p = self::safeUploadPath($doc['file_path']);
        if ($p !== null && is_file($p) && str_ends_with($p, '.pdf')) {
            @unlink($p);
        }
    }

    /** Delete an uploaded news attachment's file. Seed attachments (under /files/news/) are never deleted. */
    public static function deleteAttachmentFile(array $att): void
    {
        $path = $att['file_path'] ?? null;
        if (($att['origin'] ?? '') !== 'upload' || !is_string($path) || preg_match(self::ATTACHMENT_PATH, $path) !== 1) {
            return;
        }
        $p = self::safeUploadPath($path);
        if ($p !== null && is_file($p)) {
            @unlink($p);
        }
    }

    /** Remove uploads/news/<post id>/ once nothing but its index.html stub is left (after a permanent delete). */
    public static function pruneNewsFolder(int $postId): void
    {
        $dir = self::root() . '/news/' . $postId;
        if ($postId < 1 || !is_dir($dir)) {
            return;
        }
        $names = @scandir($dir);
        if (!is_array($names) || array_diff($names, ['.', '..', 'index.html']) !== []) {
            return;
        }
        @unlink($dir . '/index.html');
        @rmdir($dir);
    }

    /** Copy an uploaded image's files for another product; seed images are shared as they are. */
    public static function copyImage(array $img, int $toProduct): array
    {
        if (($img['origin'] ?? '') !== 'upload') {
            return $img;
        }
        $base = self::safeUploadPath((string) $img['path_base']);
        if ($base === null) {
            return $img;
        }
        $dir = self::dir('products/' . $toProduct);
        $name = random_hex(8);
        foreach ((array) glob($base . '.*') as $f) {
            if (is_string($f) && preg_match('~\.((?:[0-9]+\.(?:webp|jpg))|og\.jpg)$~', $f, $m) === 1) {
                @copy($f, $dir . '/' . $name . '.' . $m[1]);
            }
        }
        $img['path_base'] = '/uploads/products/' . $toProduct . '/' . $name;
        return $img;
    }

    public static function copyDoc(array $doc): array
    {
        if (($doc['origin'] ?? '') !== 'upload' || !is_string($doc['file_path'] ?? null)) {
            return $doc;
        }
        $p = self::safeUploadPath($doc['file_path']);
        if ($p === null || !is_file($p)) {
            return $doc;
        }
        $suffix = (string) preg_replace('~^.*/[a-f0-9]{16}-~', '', $doc['file_path']);
        $name = random_hex(8) . '-' . $suffix;
        @copy($p, self::dir('docs') . '/' . $name);
        $doc['file_path'] = '/uploads/docs/' . $name;
        return $doc;
    }
}
