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

/**
 * MySQL error codes that mean "this change is already in place".
 *
 * These matter because MySQL cannot roll back DDL — a CREATE TABLE or ALTER
 * TABLE commits itself the moment it runs, transaction or not. So if a
 * migration dies halfway, the statements before it are permanently applied
 * while the migration is never recorded as done. On the next request it runs
 * again from the top, hits "column already exists", and throws. Treating
 * these as success is what makes a re-run safe instead of fatal.
 *
 *   1050 table already exists
 *   1060 duplicate column name
 *   1061 duplicate key name
 *   1091 can't DROP; check that it exists
 *   1826 duplicate foreign key constraint name
 */
const RESQ_ALREADY_APPLIED_CODES = [1050, 1060, 1061, 1091, 1826];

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

    // A failing migration must not take down endpoints that would otherwise
    // work. It's recorded and surfaced by api/ping.php and api/diag.php
    // instead of turning every single request into a blank 500.
    try {
        resq_run_migrations($pdo);
        $GLOBALS['resq_migration_error'] = null;
    } catch (Throwable $e) {
        $GLOBALS['resq_migration_error'] = $e->getMessage();
        error_log('[resq-backend] migrations failed: ' . $e->getMessage());
    }

    return $pdo;
}

function resq_migration_error(): ?string
{
    return $GLOBALS['resq_migration_error'] ?? null;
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

        // Note: no beginTransaction() here, deliberately. Wrapping DDL in a
        // transaction gives false comfort — MySQL commits it regardless — and
        // the rollBack() in the failure path then throws "no active
        // transaction", masking the real error behind a useless one.
        foreach (array_filter(array_map('trim', explode(';', $sql))) as $statement) {
            try {
                $pdo->exec($statement);
            } catch (PDOException $e) {
                $code = (int) ($e->errorInfo[1] ?? 0);
                if (in_array($code, RESQ_ALREADY_APPLIED_CODES, true)) {
                    continue;
                }
                throw new RuntimeException(
                    "migration {$version} failed on: " . substr($statement, 0, 120) . ' — ' . $e->getMessage(),
                    0,
                    $e,
                );
            }
        }

        $stmt = $pdo->prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, NOW())');
        $stmt->execute([$version]);
    }
}
