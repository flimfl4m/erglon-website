<?php
// GET /api/sync.php: bootstrap has just run Publisher::syncIfNeeded(); report where publishing stands.
// The page's self-heal calls this when a hashed asset 404s right after an upload, then reloads once.
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

allow_methods('GET');
$s = Publisher::status();
json_out(['ok' => true, 'build' => $s['build'], 'published' => $s['published_build'] !== null && $s['published_build'] === $s['build']]);
