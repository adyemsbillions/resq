<?php
/**
 * POST { username, password } -> a staff session token for the dashboard.
 */

require_once __DIR__ . '/../../db.php';
require_once __DIR__ . '/../../helpers.php';
require_once __DIR__ . '/../../admin_helpers.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    json_response(['ok' => true]);
}

$pdo = resq_db();

// Creates the owner account from config.php's ADMIN_SEED_* values the first
// time anyone signs in. No-ops once any admin exists.
admin_ensure_seed($pdo);

$body = read_json_body();

$username = strtolower(trim((string) ($body['username'] ?? '')));
$password = (string) ($body['password'] ?? '');

if ($username === '' || $password === '') {
    json_response(['ok' => false, 'error' => 'Username and password are required.'], 422);
}

$stmt = $pdo->prepare('SELECT id, username, name, role, password_hash, disabled_at FROM admin_users WHERE username = ? LIMIT 1');
$stmt->execute([$username]);
$admin = $stmt->fetch();

// Same message whether the username or the password was wrong, so this can't
// be used to find out which staff usernames exist.
if (!$admin || !password_verify($password, $admin['password_hash'])) {
    json_response(['ok' => false, 'error' => 'Incorrect username or password.'], 401);
}
if ($admin['disabled_at'] !== null) {
    json_response(['ok' => false, 'error' => 'This admin account has been disabled.'], 403);
}

$token = generate_token();
$pdo->prepare(
    'INSERT INTO admin_sessions (admin_id, token_hash, created_at, expires_at)
     VALUES (?, ?, NOW(), NOW() + INTERVAL ? HOUR)'
)->execute([$admin['id'], hash_secret($token), ADMIN_SESSION_TTL_HOURS]);

$pdo->prepare('UPDATE admin_users SET last_login_at = NOW() WHERE id = ?')->execute([$admin['id']]);

json_response([
    'ok' => true,
    'token' => $token,
    'admin' => [
        'id' => (int) $admin['id'],
        'username' => $admin['username'],
        'name' => $admin['name'],
        'role' => $admin['role'],
    ],
]);
