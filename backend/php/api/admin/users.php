<?php
/**
 * GET ?q=&limit=&offset= -> the registered app users, with enough context to
 * decide whether to message or block one.
 */

require_once __DIR__ . '/../../db.php';
require_once __DIR__ . '/../../helpers.php';
require_once __DIR__ . '/../../admin_helpers.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    json_response(['ok' => true]);
}

$pdo = resq_db();
require_admin($pdo);

$q = trim((string) ($_GET['q'] ?? ''));
$limit = min(200, max(1, (int) ($_GET['limit'] ?? 100)));
$offset = max(0, (int) ($_GET['offset'] ?? 0));

$where = '';
$params = [];
if ($q !== '') {
    $where = 'WHERE u.phone LIKE ?';
    $params[] = '%' . $q . '%';
}

// LIMIT/OFFSET are cast to int above rather than bound, because MySQL in
// non-emulated prepared-statement mode binds them as strings and rejects it.
$sql =
    "SELECT u.id, u.phone, u.created_at, u.last_login_at, u.blocked_at,
            (SELECT COUNT(*) FROM sos_alerts a WHERE a.user_id = u.id) AS alert_count,
            (SELECT COUNT(*) FROM push_tokens p WHERE p.user_id = u.id) AS device_count
     FROM users u
     $where
     ORDER BY u.id DESC
     LIMIT $limit OFFSET $offset";

$stmt = $pdo->prepare($sql);
$stmt->execute($params);
$users = $stmt->fetchAll();

$countStmt = $pdo->prepare("SELECT COUNT(*) FROM users u $where");
$countStmt->execute($params);

json_response(['ok' => true, 'users' => $users, 'total' => (int) $countStmt->fetchColumn()]);
