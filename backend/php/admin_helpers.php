<?php
/**
 * Staff-account authentication for the admin dashboard.
 *
 * Deliberately separate from the mobile app's phone+OTP auth in helpers.php:
 * an admin session can read every user's alerts and push notifications to
 * their phones, so it must never be obtainable by simply verifying a phone
 * number the way an ordinary app login is.
 */

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/helpers.php';

/** How long a staff session stays valid without signing in again. */
const ADMIN_SESSION_TTL_HOURS = 12;

function admin_hash_password(string $password): string
{
    return password_hash($password, PASSWORD_DEFAULT);
}

function admin_create(PDO $pdo, string $username, string $password, ?string $name, string $role = 'staff'): int
{
    $stmt = $pdo->prepare(
        'INSERT INTO admin_users (username, password_hash, name, role, created_at)
         VALUES (?, ?, ?, ?, NOW())'
    );
    $stmt->execute([$username, admin_hash_password($password), $name, $role]);
    return (int) $pdo->lastInsertId();
}

/**
 * Reads Authorization: Bearer <token>, validates it against admin_sessions,
 * and returns the staff row. Sends 401 and stops the request otherwise.
 *
 * Expiry is compared by MySQL (expires_at < NOW()) rather than in PHP for the
 * same reason as the app's require_auth: this host runs PHP and MySQL on
 * clocks that disagree by about an hour, so any comparison that mixes the two
 * is wrong in one direction or the other.
 */
function require_admin(PDO $pdo): array
{
    // See resq_bearer_token() in helpers.php — cPanel's CGI/FastCGI setup
    // drops the Authorization header, which made every signed-in request 401.
    $bearer = resq_bearer_token();

    if ($bearer === null) {
        json_response(['ok' => false, 'error' => 'Admin sign-in required.'], 401);
    }

    $tokenHash = hash_secret($bearer);
    $stmt = $pdo->prepare(
        'SELECT a.id, a.username, a.name, a.role, a.disabled_at,
                (s.expires_at IS NOT NULL AND s.expires_at < NOW()) AS is_expired
         FROM admin_sessions s
         JOIN admin_users a ON a.id = s.admin_id
         WHERE s.token_hash = ? LIMIT 1'
    );
    $stmt->execute([$tokenHash]);
    $row = $stmt->fetch();

    if (!$row || (int) $row['is_expired'] === 1) {
        json_response(['ok' => false, 'error' => 'Your admin session expired. Sign in again.'], 401);
    }
    if ($row['disabled_at'] !== null) {
        json_response(['ok' => false, 'error' => 'This admin account has been disabled.'], 403);
    }

    $pdo->prepare('UPDATE admin_sessions SET last_used_at = NOW() WHERE token_hash = ?')->execute([$tokenHash]);

    return [
        'id' => (int) $row['id'],
        'username' => $row['username'],
        'name' => $row['name'],
        'role' => $row['role'],
    ];
}

/** True when no staff account exists yet, which is what bootstrap.php allows. */
function admin_count(PDO $pdo): int
{
    return (int) $pdo->query('SELECT COUNT(*) FROM admin_users')->fetchColumn();
}

/**
 * Usernames may be a plain handle or an email address.
 */
function admin_valid_username(string $username): bool
{
    if (preg_match('/^[a-z0-9._-]{3,64}$/', $username)) {
        return true;
    }
    return (bool) filter_var($username, FILTER_VALIDATE_EMAIL) && strlen($username) <= 190;
}

/**
 * Creates the owner account automatically from the ADMIN_SEED_* constants in
 * config.php, so there's no setup step — sign in and it's there.
 *
 * Runs on every login attempt but does nothing once any admin exists, so it
 * can't resurrect an account you deliberately disabled or overwrite a password
 * you changed later from inside the dashboard. The password is hashed on the
 * way in exactly like any other account; the plaintext only ever lives in
 * config.php, which is git-ignored.
 */
function admin_ensure_seed(PDO $pdo): void
{
    if (!defined('ADMIN_SEED_USERNAME') || !defined('ADMIN_SEED_PASSWORD')) {
        return;
    }

    $username = strtolower(trim((string) ADMIN_SEED_USERNAME));
    $password = (string) ADMIN_SEED_PASSWORD;

    if ($username === '' || $password === '' || !admin_valid_username($username)) {
        return;
    }
    if (admin_count($pdo) > 0) {
        return;
    }

    $name = defined('ADMIN_SEED_NAME') ? (string) ADMIN_SEED_NAME : null;

    try {
        admin_create($pdo, $username, $password, $name ?: null, 'owner');
    } catch (Throwable $e) {
        // A race between two simultaneous first requests is the only realistic
        // cause here, and the other one winning is a perfectly fine outcome.
        error_log('[resq-admin] seed account not created: ' . $e->getMessage());
    }
}
