<?php
/**
 * Active-SOS check-ins.
 *
 * While an SOS is active the app POSTs here every couple of minutes, so the
 * sweep (api/armed/sweep.php) can tell the person's contacts if the phone goes
 * dark mid-emergency. Requires Authorization: Bearer <token>.
 *
 * Body:
 *   { action: 'start',   incidentId, contacts: [{ phone }], location? }
 *   { action: 'update',  incidentId, location?, locationServicesOn? }
 *   { action: 'resolve', incidentId }     // person confirmed they're safe
 *
 * location = { latitude, longitude } | null
 *
 * A duress-PIN "cancel" never calls resolve — the app keeps checking in, so
 * the session (and the went-dark protection) stays live.
 */

require_once __DIR__ . '/../../db.php';
require_once __DIR__ . '/../../helpers.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    json_response(['ok' => true]);
}

$pdo = resq_db();
$userId = require_auth($pdo);
$body = read_json_body();

$action = (string) ($body['action'] ?? '');
$incidentId = substr(trim((string) ($body['incidentId'] ?? '')), 0, 64);
if ($incidentId === '') {
    json_response(['ok' => false, 'error' => 'incidentId is required.'], 422);
}

$location = is_array($body['location'] ?? null) ? $body['location'] : null;
$lat = is_numeric($location['latitude'] ?? null) ? (float) $location['latitude'] : null;
$lng = is_numeric($location['longitude'] ?? null) ? (float) $location['longitude'] : null;
$hasLocation = $lat !== null && $lng !== null;

switch ($action) {
    case 'start':
        $phones = [];
        foreach ((is_array($body['contacts'] ?? null) ? $body['contacts'] : []) as $contact) {
            $normalized = normalize_phone((string) ($contact['phone'] ?? ''));
            if ($normalized) {
                $phones[] = $normalized;
            }
        }
        $phones = array_values(array_unique($phones));
        if (count($phones) === 0) {
            json_response(['ok' => false, 'error' => 'No valid recipient phone numbers.'], 422);
        }
        $pdo->prepare(
            'INSERT INTO active_sos
                (user_id, incident_id, recipients_json, started_at, last_seen_at,
                 last_latitude, last_longitude, last_location_at, dark_alerted_at)
             VALUES (?, ?, ?, NOW(), NOW(), ?, ?, ' . ($hasLocation ? 'NOW()' : 'NULL') . ', NULL)
             ON DUPLICATE KEY UPDATE
                incident_id = VALUES(incident_id),
                recipients_json = VALUES(recipients_json),
                started_at = NOW(),
                last_seen_at = NOW(),
                last_latitude = VALUES(last_latitude),
                last_longitude = VALUES(last_longitude),
                last_location_at = VALUES(last_location_at),
                location_services_on = NULL,
                dark_alerted_at = NULL'
        )->execute([$userId, $incidentId, json_encode($phones), $lat, $lng]);
        json_response(['ok' => true]);

    case 'update':
        $locationOn = array_key_exists('locationServicesOn', $body) && $body['locationServicesOn'] !== null
            ? (!empty($body['locationServicesOn']) ? 1 : 0)
            : null;
        // Keep the last GOOD location when this check-in has none — that's
        // exactly what the contacts need if the phone goes dark next.
        $stmt = $pdo->prepare(
            'UPDATE active_sos SET
                last_seen_at = NOW(),
                last_latitude = IF(?, ?, last_latitude),
                last_longitude = IF(?, ?, last_longitude),
                last_location_at = IF(?, NOW(), last_location_at),
                location_services_on = ?,
                dark_alerted_at = NULL
             WHERE user_id = ? AND incident_id = ?'
        );
        $stmt->execute([
            $hasLocation ? 1 : 0, $lat,
            $hasLocation ? 1 : 0, $lng,
            $hasLocation ? 1 : 0,
            $locationOn,
            $userId, $incidentId,
        ]);
        json_response(['ok' => true, 'active' => $stmt->rowCount() > 0]);

    case 'resolve':
        $pdo->prepare('DELETE FROM active_sos WHERE user_id = ? AND incident_id = ?')
            ->execute([$userId, $incidentId]);
        json_response(['ok' => true]);

    default:
        json_response(['ok' => false, 'error' => 'Unknown action.'], 422);
}
