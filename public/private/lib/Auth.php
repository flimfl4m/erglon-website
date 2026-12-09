<?php
// Admin authentication: random session tokens stored as SHA-256, cookie on /api/admin/ only,
// 30-minute idle and 12-hour absolute limits, a CSRF token per session, throttled logins, a one-time setup
// token while no admin exists, and single-use password reset links.
declare(strict_types=1);

final class Auth
{
    public const COOKIE = 'erglon_admin';
    public const IDLE_MIN = 30;
    public const ABSOLUTE_H = 12;
    public const MIN_PASSWORD = 12;
    private const LOGIN_ACCOUNT = [[900, 5]];
    private const LOGIN_IP = [[900, 20]];

    private static ?array $current = null;
    private static bool $loaded = false;

    private static function https(): bool
    {
        return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
            || strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
    }

    private static function cookie(string $value, int $expires): void
    {
        setcookie(self::COOKIE, $value, [
            'expires' => $expires,
            'path' => '/api/admin/',
            'secure' => self::https(),
            'httponly' => true,
            'samesite' => 'Strict',
        ]);
    }

    /** The signed-in user (with session fields sid and csrf_token), or null. */
    public static function user(): ?array
    {
        if (self::$loaded) {
            return self::$current;
        }
        self::$loaded = true;
        $tok = is_string($_COOKIE[self::COOKIE] ?? null) ? $_COOKIE[self::COOKIE] : '';
        if (preg_match('/^[a-f0-9]{64}$/', $tok) !== 1) {
            return null;
        }
        $row = db_one(
            'SELECT s.id AS sid, s.csrf_token, s.last_seen_at,
                    (s.expires_at > NOW() AND s.last_seen_at > NOW() - INTERVAL ' . self::IDLE_MIN . ' MINUTE) AS live,
                    (s.last_seen_at < NOW() - INTERVAL 1 MINUTE) AS stale,
                    u.id, u.email, u.name, u.role, u.must_change_password, u.disabled_at
             FROM admin_sessions s JOIN admin_users u ON u.id = s.user_id WHERE s.token_hash = ?',
            [hash('sha256', $tok)]
        );
        if ($row === null || (int) $row['live'] !== 1 || $row['disabled_at'] !== null) {
            if ($row !== null) {
                db_exec('DELETE FROM admin_sessions WHERE id = ?', [(int) $row['sid']]);
            }
            self::cookie('', time() - 3600);
            return null;
        }
        if ((int) $row['stale'] === 1) {
            db_exec('UPDATE admin_sessions SET last_seen_at = NOW() WHERE id = ?', [(int) $row['sid']]);
        }
        $row['id'] = (int) $row['id'];
        $row['must_change_password'] = (int) $row['must_change_password'] === 1;
        self::$current = $row;
        return $row;
    }

    public static function publicUser(?array $u): ?array
    {
        return $u === null ? null : [
            'id' => (int) $u['id'],
            'name' => (string) $u['name'],
            'email' => (string) $u['email'],
            'role' => (string) $u['role'],
            'mustChangePassword' => (bool) $u['must_change_password'],
        ];
    }

    /** Start a session for this user (a new token every time) and return the CSRF token. */
    public static function login(array $user): string
    {
        $token = random_hex(32);
        $csrf = random_hex(32);
        db_exec(
            'INSERT INTO admin_sessions (user_id, token_hash, csrf_token, ip_hash, user_agent, created_at, last_seen_at, expires_at)
             VALUES (?, ?, ?, ?, ?, NOW(), NOW(), NOW() + INTERVAL ' . self::ABSOLUTE_H . ' HOUR)',
            [(int) $user['id'], hash('sha256', $token), $csrf, ip_hash(), mb_substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255)]
        );
        db_exec('UPDATE admin_users SET last_login_at = NOW() WHERE id = ?', [(int) $user['id']]);
        db_exec('DELETE FROM admin_sessions WHERE expires_at < NOW() OR last_seen_at < NOW() - INTERVAL 1 DAY');
        self::cookie($token, time() + self::ABSOLUTE_H * 3600);
        self::$loaded = false;
        return $csrf;
    }

    public static function logout(): void
    {
        $u = self::user();
        if ($u !== null) {
            db_exec('DELETE FROM admin_sessions WHERE id = ?', [(int) $u['sid']]);
        }
        self::cookie('', time() - 3600);
        self::$current = null;
    }

    public static function endAllSessions(int $userId): void
    {
        db_exec('DELETE FROM admin_sessions WHERE user_id = ?', [$userId]);
    }

    /** Email + password; null on any failure (one generic answer). Throttled per account and per IP. */
    public static function attempt(string $email, string $password): ?array
    {
        $email = mb_strtolower(trim($email));
        $acct = hash('sha256', $email);
        if (RateLimit::blocked('login-acct', $acct, self::LOGIN_ACCOUNT) || RateLimit::blocked('login-ip', ip_hash(), self::LOGIN_IP)) {
            Audit::log(null, 'login_throttled', 'user', null, ['email' => $email]);
            return null;
        }
        $u = $email === '' ? null : db_one('SELECT * FROM admin_users WHERE email = ?', [$email]);
        // Verify against something even for unknown users, so timing doesn't reveal which emails exist.
        $hash = $u['password_hash'] ?? '$2y$10$YS1LbONiPyznRuBjReHaieSc53D7vs2zyovEJWBgkJtkyGWrW/tS2';
        $ok = password_verify($password, (string) $hash) && $u !== null && $u['disabled_at'] === null;
        if (!$ok) {
            RateLimit::hit('login-acct', $acct, self::LOGIN_ACCOUNT);
            RateLimit::hit('login-ip', ip_hash(), self::LOGIN_IP);
            Audit::log($u ? (int) $u['id'] : null, 'login_failed', 'user', $u ? (int) $u['id'] : null, ['email' => $email]);
            return null;
        }
        if (password_needs_rehash((string) $u['password_hash'], PASSWORD_DEFAULT)) {
            db_exec('UPDATE admin_users SET password_hash = ? WHERE id = ?', [password_hash($password, PASSWORD_DEFAULT), (int) $u['id']]);
        }
        RateLimit::clear('login-acct', $acct, self::LOGIN_ACCOUNT);
        return $u;
    }

    /** '' when acceptable, else an error code. */
    public static function passwordProblem(string $password, string $email): string
    {
        if (mb_strlen($password) < self::MIN_PASSWORD) {
            return 'password_too_short';
        }
        if (mb_strlen($password) > 200) {
            return 'too_long';
        }
        if (mb_strtolower($password) === mb_strtolower(trim($email))) {
            return 'password_is_email';
        }
        return '';
    }

    // ---------- first admin ----------

    public static function setupRequired(): bool
    {
        return (int) db_val('SELECT COUNT(*) FROM admin_users') === 0;
    }

    private static function setupFile(): string
    {
        return state_dir() . '/setup-token.txt';
    }

    /** While no admin exists, make sure a setup token file exists (readable only through the host's file manager). */
    public static function ensureSetupToken(): void
    {
        $f = self::setupFile();
        if (!is_file($f)) {
            write_atomic($f, random_hex(32) . "\n");
            @chmod($f, 0600);
        }
        $deny = state_dir() . '/.htaccess';
        if (!is_file($deny)) {
            @file_put_contents($deny, "Require all denied\n");
        }
    }

    public static function setupTokenMatches(string $token): bool
    {
        $f = self::setupFile();
        if (!is_file($f) || preg_match('/^[a-f0-9]{64}$/', $token) !== 1) {
            return false;
        }
        return hash_equals(trim((string) file_get_contents($f)), $token);
    }

    public static function consumeSetupToken(): void
    {
        @unlink(self::setupFile());
    }

    // ---------- reset ----------

    public static function createReset(int $userId): string
    {
        $token = random_hex(32);
        db_exec('UPDATE password_resets SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL', [$userId]);
        db_exec(
            'INSERT INTO password_resets (user_id, token_hash, expires_at, created_at) VALUES (?, ?, NOW() + INTERVAL 30 MINUTE, NOW())',
            [$userId, hash('sha256', $token)]
        );
        return $token;
    }

    /** The user a valid, unused, unexpired reset token belongs to; the token is spent. */
    public static function spendReset(string $token): ?array
    {
        if (preg_match('/^[a-f0-9]{64}$/', $token) !== 1) {
            return null;
        }
        return db_tx(static function () use ($token): ?array {
            $r = db_one(
                'SELECT r.id AS rid, u.* FROM password_resets r JOIN admin_users u ON u.id = r.user_id
                 WHERE r.token_hash = ? AND r.used_at IS NULL AND r.expires_at > NOW() AND u.disabled_at IS NULL FOR UPDATE',
                [hash('sha256', $token)]
            );
            if ($r === null) {
                return null;
            }
            db_exec('UPDATE password_resets SET used_at = NOW() WHERE id = ?', [(int) $r['rid']]);
            return $r;
        });
    }
}
