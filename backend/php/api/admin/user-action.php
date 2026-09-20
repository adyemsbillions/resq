<?php
/**
 * POST { userId, action } where action is one of:
 *   block        - stop this number signing in or sending alerts
 *   unblock      - undo that
 *   signout      - revoke the user's app sessions (they verify by SMS again)
 *   delete       - remove the account and everything attached to it
 *
 * Blocking revokes live sessions too: leaving a blocked user with a working
 * bearer token would let them keep spending your SMS balance until it expired.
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

$userId = (int) ($body['userId'] ?? 0);
$action = (string) ($body['action'] ?? '');

if ($userId <= 0) {
    json_response(['ok' => false, 'error' => 'A user is required.'], 422);
}

$stmt = $pdo->prepare('SELECT id, phone FROM users WHERE id = ? LIMIT 1');
$stmt->execute([$userId]);
$user = $stmt->fetch();
if (!$user) {
    json_response(['ok' => false, 'error' => 'That user no longer exists.'], 404);
}

switch ($action) {
    case 'block':
        $pdo->prepare('UPDATE users SET blocked_at = NOW() WHERE id = ?')->execute([$userId]);
        $pdo->prepare('DELETE FROM auth_tokens WHERE user_id = ?')->execute([$userId]);
        break;

    case 'unblock':
        $pdo->prepare('UPDATE users SET blocked_at = NULL WHERE id = ?')->execute([$userId]);
        break;

    case 'signout':
        $pdo->prepare('DELETE FROM auth_tokens WHERE user_id = ?')->execute([$userId]);
        break;

    case 'delete':
        // auth_tokens, sos_alerts, police_reports and push_tokens all cascade
        // from users via their foreign keys, so this one delete is enough.
        $pdo->prepare('DELETE FROM users WHERE id = ?')->execute([$userId]);
        break;

    default:
        json_response(['ok' => false, 'error' => 'Unknown action.'], 422);
}

json_response(['ok' => true, 'action' => $action, 'userId' => $userId, 'by' => $admin['username']]);
