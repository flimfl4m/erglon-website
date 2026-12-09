<?php
// The admin activity log: logins, failed logins, and every create, update, publish, trash, restore and delete.
declare(strict_types=1);

final class Audit
{
    public static function log(?int $userId, string $action, ?string $entity = null, ?int $entityId = null, array $detail = []): void
    {
        try {
            db_exec(
                'INSERT INTO audit_log (user_id, action, entity, entity_id, detail, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, NOW())',
                [$userId, mb_substr($action, 0, 40), $entity, $entityId, $detail ? json_store($detail) : null, ip_hash()]
            );
        } catch (Throwable $e) {
            erg_log('audit', $e);
        }
    }
}
