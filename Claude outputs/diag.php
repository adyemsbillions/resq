<?php
/**
 * TEMPORARY diagnostic. Deliberately has NO require statements of its own, so
 * it still runs when one of the shared files is broken and every other
 * endpoint is returning a blank 500.
 *
 * It always answers 200 with JSON, because a 500 body is exactly what we
 * can't read from outside.
 *
 * DELETE THIS FILE once the backend is healthy again.
 */

header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');

// We want to SEE failures here, not hide them.
@ini_set('display_errors', '1');
@error_reporting(E_ALL);

$root = dirname(__DIR__);          // .../backend/php
$report = [
    'ok' => true,
    'php_version' => PHP_VERSION,
    'time' => date('c'),
    'root' => $root,
];

/* ---------- which files are actually on the server, and how big ---------- */
$expected = [
    'config.php', 'db.php', 'helpers.php', 'admin_helpers.php', 'push.php', 'ebulksms.php',
    'migrations/001_init.sql', 'migrations/002_admin_and_push.sql', 'migrations/003_admin_email_usernames.sql',
    'api/ping.php', 'api/relay.php', 'api/auth/request-otp.php', 'api/auth/verify-otp.php',
    'api/admin/login.php', 'api/admin/overview.php', 'api/push/register.php',
];
$files = [];
foreach ($expected as $rel) {
    $path = $root . '/' . $rel;
    $files[$rel] = is_file($path)
        ? ['bytes' => filesize($path), 'modified' => date('c', (int) filemtime($path))]
        : 'MISSING';
}
$report['files'] = $files;

/* ---------- syntax-check each shared file in isolation ---------- */
// A parse error inside an include throws ParseError (a Throwable) in PHP 7+,
// so each file can be tested without taking this script down with it.
$report['includes'] = [];
foreach (['config.php', 'db.php', 'helpers.php', 'admin_helpers.php', 'push.php', 'ebulksms.php'] as $rel) {
    $path = $root . '/' . $rel;
    if (!is_file($path)) {
        $report['includes'][$rel] = 'MISSING';
        continue;
    }
    try {
        include_once $path;
        $report['includes'][$rel] = 'ok';
    } catch (Throwable $e) {
        $report['ok'] = false;
        $report['includes'][$rel] = [
            'error' => get_class($e) . ': ' . $e->getMessage(),
            'file' => $e->getFile(),
            'line' => $e->getLine(),
        ];
        // Stop at the first break: later files depend on this one.
        break;
    }
}

/* ---------- did the constants we expect actually get defined? ---------- */
$report['constants'] = [];
foreach ([
    'DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASS',
    'EBULKSMS_USERNAME', 'EBULKSMS_APIKEY', 'EBULKSMS_SENDER',
    'OTP_TTL_MINUTES', 'OTP_RESEND_COOLDOWN_SECONDS', 'APP_SECRET',
    'ADMIN_SEED_USERNAME', 'ADMIN_SEED_PASSWORD', 'ADMIN_SEED_NAME',
] as $name) {
    if (!defined($name)) {
        $report['constants'][$name] = 'not defined';
        continue;
    }
    $value = constant($name);
    // Never echo secrets back: length and shape is all we need.
    $secret = in_array($name, ['DB_PASS', 'EBULKSMS_APIKEY', 'APP_SECRET', 'ADMIN_SEED_PASSWORD'], true);
    $report['constants'][$name] = $secret
        ? 'set (' . strlen((string) $value) . ' chars)'
        : $value;
}

/* ---------- database + migration state ---------- */
if (function_exists('resq_db') && defined('DB_HOST')) {
    try {
        $dsn = 'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4';
        $pdo = new PDO($dsn, DB_USER, DB_PASS, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
        $report['database'] = 'connected';

        $tables = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
        $report['tables'] = $tables;

        if (in_array('schema_migrations', $tables, true)) {
            $report['migrations_applied'] = $pdo
                ->query('SELECT version, applied_at FROM schema_migrations ORDER BY version')
                ->fetchAll();
        }
        if (in_array('users', $tables, true)) {
            $report['users_columns'] = $pdo->query('SHOW COLUMNS FROM users')->fetchAll(PDO::FETCH_COLUMN);
        }
        if (in_array('admin_users', $tables, true)) {
            $report['admin_accounts'] = (int) $pdo->query('SELECT COUNT(*) FROM admin_users')->fetchColumn();
        }
    } catch (Throwable $e) {
        $report['ok'] = false;
        $report['database'] = get_class($e) . ': ' . $e->getMessage();
    }
} else {
    $report['database'] = 'skipped (db.php did not load)';
}

/* ---------- the tail of PHP's own error log ---------- */
$report['error_log'] = 'not found';
foreach ([
    $root . '/error_log',
    $root . '/api/error_log',
    dirname($root) . '/error_log',
    $root . '/../error_log',
    (string) @ini_get('error_log'),
] as $candidate) {
    if ($candidate === '' || !@is_file($candidate) || !@is_readable($candidate)) {
        continue;
    }
    $raw = @file_get_contents($candidate);
    if ($raw === false) {
        continue;
    }
    $lines = preg_split('/\r?\n/', trim($raw));
    $report['error_log'] = [
        'path' => $candidate,
        'last_lines' => array_slice($lines, -25),
    ];
    break;
}

echo json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
