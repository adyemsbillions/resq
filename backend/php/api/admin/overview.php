<?php
/**
 * GET -> everything the dashboard's first screen needs in one round trip:
 * headline counts, the eBulkSMS balance, and the most recent activity.
 */

require_once __DIR__ . '/../../db.php';
require_once __DIR__ . '/../../helpers.php';
require_once __DIR__ . '/../../admin_helpers.php';
require_once __DIR__ . '/../../config.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    json_response(['ok' => true]);
}

$pdo = resq_db();
$admin = require_admin($pdo);

$one = static function (PDO $pdo, string $sql): int {
    return (int) $pdo->query($sql)->fetchColumn();
};

$stats = [
    'users' => $one($pdo, 'SELECT COUNT(*) FROM users'),
    'blocked_users' => $one($pdo, 'SELECT COUNT(*) FROM users WHERE blocked_at IS NOT NULL'),
    'push_devices' => $one($pdo, 'SELECT COUNT(*) FROM push_tokens'),
    'alerts_total' => $one($pdo, 'SELECT COUNT(*) FROM sos_alerts'),
    'alerts_today' => $one($pdo, 'SELECT COUNT(*) FROM sos_alerts WHERE created_at >= CURDATE()'),
    'alerts_failed' => $one($pdo, "SELECT COUNT(*) FROM sos_alerts WHERE status <> 'sent'"),
    'sms_total' => $one($pdo, 'SELECT COUNT(*) FROM sms_log'),
    'sms_failed' => $one($pdo, "SELECT COUNT(*) FROM sms_log WHERE status <> 'sent'"),
    'reports' => $one($pdo, 'SELECT COUNT(*) FROM police_reports'),
];

// eBulkSMS exposes a plain-text balance endpoint. Failing to reach it must
// not take the whole dashboard down, so it degrades to null.
$balance = null;
try {
    $url = 'https://api.ebulksms.com/balance/' . rawurlencode(EBULKSMS_USERNAME) . '/' . rawurlencode(EBULKSMS_APIKEY);
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 8]);
    $raw = curl_exec($ch);
    curl_close($ch);
    if (is_string($raw) && $raw !== '' && stripos($raw, 'FAILURE') === false && stripos($raw, 'MISSING') === false) {
        $balance = trim($raw);
    }
} catch (Throwable $e) {
    $balance = null;
}

$recentAlerts = $pdo->query(
    'SELECT a.id, a.incident_id, a.status, a.latitude, a.longitude, a.created_at, u.phone
     FROM sos_alerts a LEFT JOIN users u ON u.id = a.user_id
     ORDER BY a.id DESC LIMIT 15'
)->fetchAll();

$recentNotifications = $pdo->query(
    'SELECT n.id, n.title, n.body, n.target, n.sent_count, n.failed_count, n.created_at, a.username
     FROM admin_notifications n LEFT JOIN admin_users a ON a.id = n.admin_id
     ORDER BY n.id DESC LIMIT 10'
)->fetchAll();

json_response([
    'ok' => true,
    'admin' => $admin,
    'stats' => $stats,
    'sms_balance' => $balance,
    'recent_alerts' => $recentAlerts,
    'recent_notifications' => $recentNotifications,
]);
