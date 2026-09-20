<?php
/**
 * POST { token, platform } with the app's bearer token -> stores this phone's
 * Expo push token so an admin can notify it later.
 *
 * Tokens are unique across the table and re-registering just refreshes the
 * owner: if someone signs out and a different number signs in on the same
 * handset, the device should follow the person now using it.
 */

require_once __DIR__ . '/../../db.php';
require_once __DIR__ . '/../../helpers.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    json_response(['ok' => true]);
}

$pdo = resq_db();
$userId = require_auth($pdo);
$body = read_json_body();

$token = trim((string) ($body['token'] ?? ''));
$platform = substr(trim((string) ($body['platform'] ?? '')), 0, 20) ?: null;

if ($token === '' || !preg_match('/^(ExponentPushToken\[.+\]|ExpoPushToken\[.+\])$/', $token)) {
    json_response(['ok' => false, 'error' => 'A valid Expo push token is required.'], 422);
}

$pdo->prepare(
    'INSERT INTO push_tokens (user_id, token, platform, created_at, updated_at)
     VALUES (?, ?, ?, NOW(), NOW())
     ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), platform = VALUES(platform), updated_at = NOW()'
)->execute([$userId, $token, $platform]);

json_response(['ok' => true]);
