<?php
// Rules for every public form. The client mirrors them (src/components/EnquiryForm.tsx).
declare(strict_types=1);

final class Forms
{
    public const KINDS = ['inquiry', 'support', 'contact', 'quote', 'docs', 'ceo'];
    public const TOPICS = ['engineering-support', 'evaluation-unit', 'product-info', 'datasheet', 'oem-integration', 'customization', 'software', 'other'];
    public const QUESTION_TYPES = ['engineering', 'automotive', 'odm-oem', 'technology', 'products', 'other'];
    public const INTERESTS = ['thermal-imaging', 'connected-devices', 'thermal-management', 'custom-engineering'];

    /** English labels for the mail (the inbox reads English). */
    public const FORM_LABELS = [
        'inquiry' => 'Inquiry',
        'support' => 'Engineering support request',
        'contact' => 'Contact message',
        'quote' => 'Quote request',
        'docs' => 'Documentation request',
        'ceo' => 'CEO card message',
    ];
    public const FIELD_LABELS = [
        'name' => 'Name',
        'email' => 'Email',
        'phone' => 'Phone',
        'company' => 'Company',
        'country' => 'Country',
        'topic' => 'Topic',
        'product' => 'Product',
        'document' => 'Document',
        'interests' => 'Interested in',
        'message' => 'Message',
    ];
    public const TOPIC_LABELS = [
        'engineering-support' => 'Engineering Support',
        'evaluation-unit' => 'Request an Evaluation Unit',
        'product-info' => 'Product Information',
        'datasheet' => 'Datasheet',
        'oem-integration' => 'OEM Integration',
        'customization' => 'Customization',
        'software' => 'Software Development',
        'other' => 'Other Inquiry',
        'engineering' => 'Engineering',
        'automotive' => 'Automotive',
        'odm-oem' => 'ODM and OEM products',
        'technology' => 'Technology advancement',
        'products' => 'Products',
    ];
    public const INTEREST_LABELS = [
        'thermal-imaging' => 'Thermal Imaging Solutions',
        'connected-devices' => 'Connected Device Engineering',
        'thermal-management' => 'Thermal Management Technology',
        'custom-engineering' => 'Custom Engineering Solutions',
    ];

    private static function len(string $s): int
    {
        return mb_strlen($s, 'UTF-8');
    }

    /** Fields that become mail header text or one-line cells: no line breaks or other control characters. */
    private const SINGLE_LINE = ['name', 'company', 'country'];

    private static function text(array $in, string $name, bool $required, int $max, int $min, array &$errors): string
    {
        $v = field($in, $name, $max + 1);
        if ($v === '') {
            if ($required) {
                $errors[$name] = 'required';
            }
            return '';
        }
        if (in_array($name, self::SINGLE_LINE, true) && preg_match('/[\x00-\x1F\x7F]/', $v) === 1) {
            $errors[$name] = 'invalid';
            return '';
        }
        if (self::len($v) > $max) {
            $errors[$name] = 'too_long';
        } elseif ($min > 0 && self::len($v) < $min) {
            $errors[$name] = 'too_short';
        }
        return $v;
    }

    private static function option(array $in, string $name, bool $required, array $allowed, array &$errors): string
    {
        $v = field($in, $name, 60);
        if ($v === '') {
            if ($required) {
                $errors[$name] = 'required';
            }
            return '';
        }
        if (!in_array($v, $allowed, true)) {
            $errors[$name] = 'invalid_option';
            return '';
        }
        return $v;
    }

    /**
     * Validate one submission. Product and document checks use the database.
     * @return array{0:array,1:array} [clean values, errors field => code]
     */
    public static function validate(string $form, array $in): array
    {
        $e = [];
        $c = ['form' => $form];
        $c['name'] = self::text($in, 'name', true, 100, 2, $e);
        $email = field($in, 'email', 200);
        if ($email === '') {
            $e['email'] = 'required';
        } elseif (preg_match('/[\r\n]/', (string) ($in['email'] ?? '')) === 1 || strlen($email) > 190
            || filter_var($email, FILTER_VALIDATE_EMAIL) === false || !Mailer::validAddress($email)) {
            $e['email'] = 'invalid_email';
        }
        $c['email'] = $email;
        $consent = $in['consent'] ?? '';
        if (!($consent === true || $consent === 1 || in_array((string) (is_scalar($consent) ? $consent : ''), ['1', 'on', 'true', 'yes'], true))) {
            $e['consent'] = 'consent';
        }

        $phone = static function () use ($in, &$e): string {
            $v = field($in, 'phone', 41);
            if ($v !== '' && preg_match('~^[+0-9 ()./-]{5,40}$~D', $v) !== 1) {
                $e['phone'] = 'invalid_phone';
            }
            return $v;
        };
        $product = static function (bool $required) use ($in, &$e): ?array {
            $slug = field($in, 'product', 101);
            if ($slug === '') {
                if ($required) {
                    $e['product'] = 'required';
                }
                return null;
            }
            $row = slug_ok($slug) ? Catalog::publishedRowBySlug($slug) : null;
            if ($row === null) {
                $e['product'] = 'not_found';
            }
            return $row;
        };

        switch ($form) {
            case 'inquiry':
                $c['company'] = self::text($in, 'company', true, 190, 0, $e);
                $c['topic'] = self::option($in, 'topic', true, self::TOPICS, $e);
                $c['message'] = self::text($in, 'message', true, 5000, 10, $e);
                break;
            case 'support':
                $c['phone'] = $phone();
                $c['topic'] = self::option($in, 'topic', false, self::TOPICS, $e);
                $c['message'] = self::text($in, 'message', false, 5000, 0, $e);
                break;
            case 'contact':
                $c['phone'] = $phone();
                $c['topic'] = self::option($in, 'topic', true, self::QUESTION_TYPES, $e);
                $c['message'] = self::text($in, 'message', true, 5000, 10, $e);
                break;
            case 'quote':
                $c['phone'] = $phone();
                $c['company'] = self::text($in, 'company', false, 190, 0, $e);
                $c['product_row'] = $product(true);
                $c['message'] = self::text($in, 'message', true, 5000, 10, $e);
                break;
            case 'docs':
                $c['company'] = self::text($in, 'company', true, 190, 0, $e);
                $c['country'] = self::text($in, 'country', true, 100, 0, $e);
                $c['product_row'] = $product(true);
                $doc = field($in, 'document', 12);
                if ($doc === '') {
                    $e['document'] = 'required';
                } elseif (preg_match('/^[0-9]{1,10}$/', $doc) !== 1) {
                    $e['document'] = 'not_found';
                } elseif ($c['product_row'] !== null) {
                    $d = db_one('SELECT * FROM product_documents WHERE id = ? AND product_id = ?', [(int) $doc, (int) $c['product_row']['id']]);
                    if ($d === null) {
                        $e['document'] = 'not_found';
                    } else {
                        $c['document_row'] = $d;
                    }
                }
                break;
            case 'ceo':
                $c['company'] = self::text($in, 'company', false, 190, 0, $e);
                $c['phone'] = $phone();
                $raw = $in['interests'] ?? [];
                $raw = is_array($raw) ? $raw : ($raw === '' ? [] : [$raw]);
                $picked = [];
                foreach ($raw as $v) {
                    if (!is_string($v) || !in_array($v, self::INTERESTS, true)) {
                        $e['interests'] = 'invalid_option';
                        continue;
                    }
                    $picked[$v] = true;
                }
                $c['interests'] = array_keys($picked);
                $c['message'] = self::text($in, 'message', false, 5000, 0, $e);
                break;
        }
        return [$c, $e];
    }

    /** The mail to the company inbox, in English. */
    public static function mail(array $c, int $id, string $lang, string $page): array
    {
        $form = $c['form'];
        $product = $c['product_row'] ?? null;
        $about = $product ? (string) $product['name'] : (isset($c['topic']) && $c['topic'] !== '' ? (self::TOPIC_LABELS[$c['topic']] ?? $c['topic']) : '');
        $subject = '[Erglon] ' . self::FORM_LABELS[$form] . ($about !== '' ? ': ' . $about : '') . ' — ' . $c['name'];
        $lines = [self::FORM_LABELS[$form] . ' from the website', ''];
        $add = static function (string $label, string $value) use (&$lines): void {
            if ($value !== '') {
                $lines[] = $label . ': ' . $value;
            }
        };
        $add(self::FIELD_LABELS['name'], $c['name']);
        $add(self::FIELD_LABELS['email'], $c['email']);
        $add(self::FIELD_LABELS['phone'], $c['phone'] ?? '');
        $add(self::FIELD_LABELS['company'], $c['company'] ?? '');
        $add(self::FIELD_LABELS['country'], $c['country'] ?? '');
        if (!empty($c['topic'])) {
            $add(self::FIELD_LABELS['topic'], self::TOPIC_LABELS[$c['topic']] ?? $c['topic']);
        }
        if ($product) {
            $add(self::FIELD_LABELS['product'], $product['name'] . ' (' . site_url() . '/product/' . $product['slug'] . '/)');
        }
        if (!empty($c['document_row'])) {
            $add(self::FIELD_LABELS['document'], (string) $c['document_row']['title']);
        }
        if (!empty($c['interests'])) {
            $add(self::FIELD_LABELS['interests'], implode(', ', array_map(static fn ($i) => self::INTEREST_LABELS[$i] ?? $i, $c['interests'])));
        }
        if (($c['message'] ?? '') !== '') {
            $lines[] = '';
            $lines[] = self::FIELD_LABELS['message'] . ':';
            $lines[] = $c['message'];
        }
        $when = new DateTimeImmutable('now', new DateTimeZone('Europe/Sofia'));
        $lines[] = '';
        $lines[] = '—';
        $lines[] = 'Page: ' . ($page !== '' ? site_url() . $page : '(not given)');
        $lines[] = 'Language: ' . $lang;
        $lines[] = 'Received: ' . $when->format('Y-m-d H:i') . ' (Europe/Sofia)';
        $lines[] = 'Enquiry #' . $id . ' is also in the website inbox: ' . app_origin() . '/admin/#/enquiries/' . $id;
        return [$subject, implode("\n", $lines)];
    }
}
