<?php
/**
 * POST { title, body, target: 'all'|'user', userId? } -> pushes a notification
 * to the app on people's phones via Expo.
 */

require_once __DIR__ . '/../../db.php';
require_once __DIR__ . '/../../helpers.php';
require_once __DIR__ . '/../../admin_helpers.php';
require_once __DIR__ . '/../../push.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    json_response(['ok' => true]);
}

$pdo = resq_db();
$admin = require_admin($pdo);
$body = read_json_body();

$title = trim((string) ($body['title'] ?? ''));
$message = trim((string) ($body['body'] ?? ''));
$target = (string) ($body['target'] ?? 'all');
$targetUserId = isset($body['userId']) ? (int) $body['userId'] : null;

if ($title === '' || $message === '') {
    json_response(['ok' => false, 'error' => 'Both a title and a message are required.'], 422);
}
if (mb_strlen($title) > 160) {
    json_response(['ok' => false, 'error' => 'Title is too long (160 characters max).'], 422);
}

if ($target === 'user') {
    if (!$targetUserId) {
        json_response(['ok' => false, 'error' => 'Pick a user to send to.'], 422);
    }
    $stmt = $pdo->prepare('SELECT token FROM push_tokens WHERE user_id = ?');
    $stmt->execute([$targetUserId]);
} else {
    $target = 'all';
    // Blocked users don't get broadcasts.
    $stmt = $pdo->query(
        'SELECT p.token FROM push_tokens p
         JOIN users u ON u.id = p.user_id
         WHERE u.blocked_at IS NULL'
    );
}

$tokens = array_values(array_filter(array_map(
    static fn($row) => (string) ($row['token'] ?? ''),
    $stmt->fetchAll(),
)));

$result = expo_push_send($tokens, $title, $message, ['source' => 'admin']);

if (!empty($result['responses'])) {
    expo_prune_dead_tokens($pdo, $result['responses'], $tokens);
}

$pdo->prepare(
    'INSERT INTO admin_notifications (admin_id, title, body, target, target_user_id, sent_count, failed_count, response_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())'
)->execute([
    $admin['id'],
    $title,
    $message,
    $target,
    $target === 'user' ? $targetUserId : null,
    $result['sent'],
    $result['failed'],
    json_encode($result['responses']),
]);

json_response([
    'ok' => $result['ok'],
    'sent' => $result['sent'],
    'failed' => $result['failed'],
    'error' => $result['error'] ?? null,
], $result['ok'] ? 200 : 502);
