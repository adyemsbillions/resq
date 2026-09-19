<?php
/**
 * Health check — and, more importantly, a way to force the schema to
 * update without touching the app: resq_db() runs any pending migrations
 * the moment it connects, so just opening this URL in a browser after
 * uploading a new zip brings the database up to date.
 */

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../helpers.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    json_response(['ok' => true]);
}

try {
    $pdo = resq_db();
    $count = (int) $pdo->query('SELECT COUNT(*) FROM schema_migrations')->fetchColumn();
    json_response(['ok' => true, 'migrations_applied' => $count, 'time' => date('c')]);
} catch (Throwable $e) {
    json_response(['ok' => false, 'error' => $e->getMessage()], 500);
}
