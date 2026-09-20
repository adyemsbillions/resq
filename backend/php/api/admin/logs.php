<?php
/**
 * GET ?type=alerts|sms|reports|staff&limit=&offset= -> the monitoring tables.
 * One endpoint rather than four near-identical files.
 */

require_once __DIR__ . '/../../db.php';
require_once __DIR__ . '/../../helpers.php';
require_once __DIR__ . '/../../admin_helpers.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    json_response(['ok' => true]);
}

$pdo = resq_db();
require_admin($pdo);

$type = (string) ($_GET['type'] ?? 'alerts');
$limit = min(200, max(1, (int) ($_GET['limit'] ?? 50)));
$offset = max(0, (int) ($_GET['offset'] ?? 0));

switch ($type) {
    case 'sms':
        $sql = "SELECT id, phone, purpose, status, provider_response, created_at
                FROM sms_log ORDER BY id DESC LIMIT $limit OFFSET $offset";
        break;

    case 'reports':
        $sql = "SELECT r.id, r.incident_id, r.note, r.created_at, u.phone
                FROM police_reports r LEFT JOIN users u ON u.id = r.user_id
                ORDER BY r.id DESC LIMIT $limit OFFSET $offset";
        break;

    case 'staff':
        $sql = "SELECT id, username, name, role, created_at, last_login_at, disabled_at
                FROM admin_users ORDER BY id ASC LIMIT $limit OFFSET $offset";
        break;

    case 'alerts':
    default:
        $type = 'alerts';
        $sql = "SELECT a.id, a.incident_id, a.message, a.status, a.latitude, a.longitude,
                       a.recipients_json, a.result_json, a.created_at, u.phone
                FROM sos_alerts a LEFT JOIN users u ON u.id = a.user_id
                ORDER BY a.id DESC LIMIT $limit OFFSET $offset";
        break;
}

json_response(['ok' => true, 'type' => $type, 'rows' => $pdo->query($sql)->fetchAll()]);
