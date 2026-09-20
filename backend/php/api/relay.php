<?php
/**
 * The one endpoint the mobile app's "Silent delivery webhook" setting points
 * to. Requires Authorization: Bearer <token> from a verified phone login —
 * this is a personal SMS relay running on your own eBulkSMS balance, so it
 * must not be left open to anyone who finds the URL.
 *
 * Body shape (matches src/services/alertService.ts / reportService.ts on the
 * mobile side exactly — no app-side payload changes needed):
 *   SOS / recording alert: { incidentId, message, location, contacts: [{name, phone, email}], sentAt }
 *   Police report:         { type: 'police-report', incident, note, sentAt }
 */

require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../helpers.php';
require_once __DIR__ . '/../ebulksms.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    json_response(['ok' => true]);
}

$pdo = resq_db();
$userId = require_auth($pdo);
$body = read_json_body();

$type = $body['type'] ?? 'sos-alert';

if ($type === 'police-report') {
    $incident = is_array($body['incident'] ?? null) ? $body['incident'] : [];
    $stmt = $pdo->prepare(
        'INSERT INTO police_reports (user_id, incident_id, note, payload_json, created_at) VALUES (?, ?, ?, ?, NOW())'
    );
    $stmt->execute([
        $userId,
        $incident['id'] ?? null,
        $body['note'] ?? null,
        json_encode($body),
    ]);
    json_response(['ok' => true]);
}

$message = trim((string) ($body['message'] ?? ''));
$contacts = is_array($body['contacts'] ?? null) ? $body['contacts'] : [];
$location = is_array($body['location'] ?? null) ? $body['location'] : null;

if ($message === '' || count($contacts) === 0) {
    json_response(['ok' => false, 'error' => 'message and contacts are required.'], 422);
}

$phones = [];
foreach ($contacts as $contact) {
    $normalized = normalize_phone((string) ($contact['phone'] ?? ''));
    if ($normalized) {
        $phones[] = $normalized;
    }
}
$phones = array_values(array_unique($phones));

if (count($phones) === 0) {
    json_response(['ok' => false, 'error' => 'No valid recipient phone numbers.'], 422);
}

$result = ebulksms_send($phones, $message);

$stmt = $pdo->prepare(
    'INSERT INTO sos_alerts (user_id, incident_id, message, latitude, longitude, recipients_json, result_json, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())'
);
$stmt->execute([
    $userId,
    $body['incidentId'] ?? null,
    $message,
    $location['latitude'] ?? null,
    $location['longitude'] ?? null,
    json_encode($phones),
    json_encode($result),
    $result['ok'] ? 'sent' : 'failed',
]);

$logStmt = $pdo->prepare(
    'INSERT INTO sms_log (phone, purpose, status, provider_response, created_at) VALUES (?, ?, ?, ?, NOW())'
);
foreach ($phones as $phone) {
    $logStmt->execute([$phone, 'alert', $result['ok'] ? 'sent' : 'failed', json_encode($result)]);
}

// On failure, pass the provider's own reason back so the app can show
// something actionable instead of a bare "could not send".
$error = null;
if (!$result['ok']) {
    $error = $result['error']
        ?? (isset($result['status']) ? 'SMS provider said: ' . $result['status'] : 'The SMS provider rejected the message.');
}

json_response(
    ['ok' => (bool) $result['ok'], 'sent_to' => count($phones), 'error' => $error],
    $result['ok'] ? 200 : 502,
);
