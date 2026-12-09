<?php
// Plain-text UTF-8 mail through PHP's mail(). Recipient for enquiries comes only from config()['mail']['to'].
// Headers are built from validated addresses only; the body is quoted-printable (long lines, any script).
declare(strict_types=1);

final class Mailer
{
    private const ADDR = '/^[A-Za-z0-9._%+\-]+@[A-Za-z0-9](?:[A-Za-z0-9\-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9\-]*[A-Za-z0-9])?)+$/D';

    public static function validAddress(string $a): bool
    {
        return strlen($a) <= 190 && preg_match(self::ADDR, $a) === 1;
    }

    private static function encodeName(string $name): string
    {
        $name = trim(str_replace(["\r", "\n", '"', '\\'], '', $name));
        if ($name === '') {
            return '';
        }
        return preg_match('/^[\x20-\x7E]*$/', $name) === 1 ? '"' . $name . '"' : mb_encode_mimeheader($name, 'UTF-8', 'B', "\r\n");
    }

    public static function send(string $to, string $subject, string $body, ?string $replyTo = null, ?string $replyName = null): bool
    {
        $cfg = config()['mail'] ?? [];
        $from = (string) ($cfg['from'] ?? '');
        $fromName = (string) ($cfg['from_name'] ?? 'Erglon Group LTD');
        if (!self::validAddress($to) || !self::validAddress($from)) {
            erg_log('mail', 'invalid to/from address in config');
            return false;
        }
        $headers = [
            'From' => trim(self::encodeName($fromName) . ' <' . $from . '>'),
            'MIME-Version' => '1.0',
            'Content-Type' => 'text/plain; charset=UTF-8',
            'Content-Transfer-Encoding' => 'quoted-printable',
            'X-Mailer' => 'ErglonWebsite',
        ];
        if ($replyTo !== null && self::validAddress($replyTo)) {
            $headers['Reply-To'] = trim(self::encodeName((string) $replyName) . ' <' . $replyTo . '>');
        }
        $subject = mb_encode_mimeheader(str_replace(["\r", "\n"], ' ', $subject), 'UTF-8', 'B', "\r\n");
        // quoted_printable_encode() keeps only CRLF as a line break (a bare LF would become =0A).
        $body = quoted_printable_encode(str_replace("\n", "\r\n", str_replace(["\r\n", "\r"], "\n", $body)));
        try {
            return mail($to, $subject, $body, $headers, '-f' . $from);
        } catch (Throwable $e) {
            erg_log('mail', $e);
            return false;
        }
    }
}
