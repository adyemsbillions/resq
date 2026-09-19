<?php
/**
 * Database connection + auto-migration runner.
 *
 * Every request that calls resq_db() gets a connected PDO instance, and the
 * FIRST thing that happens on that connection is: check schema_migrations
 * for any migrations/*.sql file that hasn't been applied yet, and apply it.
 *
 * This is the "auto update schema on load" mechanism: whenever a new build
 * of this backend adds a migration file, you don't need phpMyAdmin at all —
 * just upload the new/changed files over the old ones, and the next request
 * (even just opening api/ping.php in a browser) brings the schema up to date.
 */

require_once __DIR__ . '/config.php';

function resq_db(): PDO
{
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }

    $dsn = 'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4';
    $pdo = new PDO($dsn, DB_USER, DB_PASS, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);

    resq_run_migrations($pdo);

    return $pdo;
}

function resq_run_migrations(PDO $pdo): void
{
    $pdo->exec(
        'CREATE TABLE IF NOT EXISTS schema_migrations (
            version VARCHAR(64) PRIMARY KEY,
            applied_at DATETIME NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
    );

    $applied = $pdo->query('SELECT version FROM schema_migrations')->fetchAll(PDO::FETCH_COLUMN);
    $appliedSet = array_flip($applied);

    $files = glob(__DIR__ . '/migrations/*.sql') ?: [];
    sort($files, SORT_STRING);

    foreach ($files as $file) {
        $version = basename($file);
        if (isset($appliedSet[$version])) {
            continue;
        }

        $sql = file_get_contents($file);
        if ($sql === false) {
            continue;
        }

        $statements = array_filter(array_map('trim', explode(';', $sql)));

        $pdo->beginTransaction();
        try {
            foreach ($statements as $statement) {
                $pdo->exec($statement);
            }
            $stmt = $pdo->prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, NOW())');
            $stmt->execute([$version]);
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            error_log('[resq-backend] migration ' . $version . ' failed: ' . $e->getMessage());
            throw $e;
        }
    }
}
