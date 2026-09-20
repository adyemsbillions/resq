<?php
/**
 * POST { action: 'create'|'disable'|'enable'|'password', ... } -> manage the
 * staff accounts that can sign into this dashboard.
 *
 * Only an 'owner' can change staff. That's the role bootstrap.php gives the
 * first account, so there is always exactly one person who can't be locked
 * out by another staff member.
 */

require_once __DIR__ . '/../../db.php';
require_once __DIR__ . '/../../helpers.php';
require_once __DIR__ . '/../../admin_helpers.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    json_response(['ok' => true]);
}

$pdo = resq_db();
$admin = require_admin($pdo);
$body = read_json_body();

if (($admin['role'] ?? '') !== 'owner') {
    json_response(['ok' => false, 'error' => 'Only the owner account can manage staff.'], 403);
}

$action = (string) ($body['action'] ?? '');

if ($action === 'create') {
    $username = strtolower(trim((string) ($body['username'] ?? '')));
    $password = (string) ($body['password'] ?? '');
    $name = trim((string) ($body['name'] ?? '')) ?: null;

    if (!admin_valid_username($username)) {
        json_response(['ok' => false, 'error' => 'Username must be an email address, or 3-64 characters of letters, numbers, dot, dash or underscore.'], 422);
    }
    if (strlen($password) < 8) {
        json_response(['ok' => false, 'error' => 'Password must be at least 8 characters.'], 422);
    }

    $exists = $pdo->prepare('SELECT id FROM admin_users WHERE username = ? LIMIT 1');
    $exists->execute([$username]);
    if ($exists->fetch()) {
        json_response(['ok' => false, 'error' => 'That username is taken.'], 409);
    }

    $id = admin_create($pdo, $username, $password, $name, 'staff');
    json_response(['ok' => true, 'id' => $id]);
}

$targetId = (int) ($body['adminId'] ?? 0);
if ($targetId <= 0) {
    json_response(['ok' => false, 'error' => 'A staff account is required.'], 422);
}
if ($targetId === $admin['id'] && $action !== 'password') {
    json_response(['ok' => false, 'error' => 'You cannot disable your own account.'], 422);
}

switch ($action) {
    case 'disable':
        $pdo->prepare('UPDATE admin_users SET disabled_at = NOW() WHERE id = ?')->execute([$targetId]);
        $pdo->prepare('DELETE FROM admin_sessions WHERE admin_id = ?')->execute([$targetId]);
        break;

    case 'enable':
        $pdo->prepare('UPDATE admin_users SET disabled_at = NULL WHERE id = ?')->execute([$targetId]);
        break;

    case 'password':
        $password = (string) ($body['password'] ?? '');
        if (strlen($password) < 8) {
            json_response(['ok' => false, 'error' => 'Password must be at least 8 characters.'], 422);
        }
        $pdo->prepare('UPDATE admin_users SET password_hash = ? WHERE id = ?')
            ->execute([admin_hash_password($password), $targetId]);
        // Force a fresh sign-in everywhere with the new password.
        $pdo->prepare('DELETE FROM admin_sessions WHERE admin_id = ?')->execute([$targetId]);
        break;

    default:
        json_response(['ok' => false, 'error' => 'Unknown action.'], 422);
}

json_response(['ok' => true, 'action' => $action, 'adminId' => $targetId]);
