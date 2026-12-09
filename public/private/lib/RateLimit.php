<?php
// Fixed-window counters in `rate_limits`. Buckets are hashes of (scope, key, window), so nothing readable
// is stored. Windows: [[seconds, max], ...]; every window counts the hit.
declare(strict_types=1);

final class RateLimit
{
    private static function bucket(string $scope, string $key, int $secs, int $now): array
    {
        $win = intdiv($now, $secs);
        return [hash('sha256', $scope . '|' . $key . '|' . $secs . '|' . $win), ($win + 1) * $secs];
    }

    /** Count a hit; false when any window is over its limit (the hit still counts). */
    public static function hit(string $scope, string $key, array $windows): bool
    {
        $now = time();
        $ok = true;
        foreach ($windows as [$secs, $max]) {
            [$bucket, $expires] = self::bucket($scope, $key, (int) $secs, $now);
            db_exec(
                'INSERT INTO rate_limits (bucket, hits, expires_at) VALUES (?, 1, ?) ON DUPLICATE KEY UPDATE hits = hits + 1',
                [$bucket, $expires]
            );
            if ((int) db_val('SELECT hits FROM rate_limits WHERE bucket = ?', [$bucket]) > (int) $max) {
                $ok = false;
            }
        }
        if (random_int(1, 40) === 1) {
            db_exec('DELETE FROM rate_limits WHERE expires_at < ?', [$now]);
        }
        return $ok;
    }

    /** Whether any window is already at its limit, without counting. */
    public static function blocked(string $scope, string $key, array $windows): bool
    {
        $now = time();
        foreach ($windows as [$secs, $max]) {
            [$bucket] = self::bucket($scope, $key, (int) $secs, $now);
            if ((int) db_val('SELECT hits FROM rate_limits WHERE bucket = ?', [$bucket]) >= (int) $max) {
                return true;
            }
        }
        return false;
    }

    public static function clear(string $scope, string $key, array $windows): void
    {
        $now = time();
        foreach ($windows as [$secs]) {
            [$bucket] = self::bucket($scope, $key, (int) $secs, $now);
            db_exec('DELETE FROM rate_limits WHERE bucket = ?', [$bucket]);
        }
    }
}
