<?php
/**
 * Armed-state heartbeat.
 *
 * The mobile app POSTs here on a timer while RESQ is armed (and once when it
 * arms and once when it disarms). We record that the phone is alive, where it
 * is, and whether the user has since turned location services off. That last
 * signal is a "tamper" hint — an attacker's first move is often to kill GPS —
 * so we log it and let the app notify the user.
 *
 * Requires Authorization: Bearer <token> (same as the SOS relay). This is
 * per-user state, so it must be tied to a signed-in account.
 *
 * Body:
 *   {
 *     armed: boolean,               // false when disarming
 *     location: { latitude, longitude, accuracy } | null,
 *     batteryLevel: number | null,  // 0-100
 *     locationServicesOn: boolean | null
 *   }
 *
 * NOTE: this endpoint NEVER messages the user's emergency contacts. Contacts
 * are only ever texted by api/relay.php, when the SOS phrase fires.
 */

require_once __DIR__ . '/../../db.php';
require_once __DIR__ . '/../../helpers.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    json_response(['ok' => true]);
}

$pdo = resq_db();
$userId = require_auth($pdo);
$body = read_json_body();

$armed = !empty($body['armed']);
$location = is_array($body['location'] ?? null) ? $body['location'] : null;
$lat = $location['latitude'] ?? null;
$lng = $location['longitude'] ?? null;
$accuracy = $location['accuracy'] ?? null;

$battery = $body['batteryLevel'] ?? null;
$battery = is_numeric($battery) ? max(0, min(100, (int) $battery)) : null;

$locationOn = array_key_exists('locationServicesOn', $body) && $body['locationServicesOn'] !== null
    ? (!empty($body['locationServicesOn']) ? 1 : 0)
    : null;

// What did we know about this device a moment ago? Used to detect transitions
// (location was on, now off) so we only log a tamper event on the change, not
// on every heartbeat.
$prev = null;
$stmt = $pdo->prepare('SELECT armed, location_services_on FROM device_state WHERE user_id = ? LIMIT 1');
$stmt->execute([$userId]);
$prev = $stmt->fetch() ?: null;

// Upsert the single per-user state row.
$stmt = $pdo->prepare(
    'INSERT INTO device_state
        (user_id, armed, armed_at, last_heartbeat_at, last_latitude, last_longitude, last_accuracy,
         battery_level, location_services_on, stale_alerted_at, updated_at)
     VALUES
        (?, ?, ' . ($armed ? 'NOW()' : 'NULL') . ', NOW(), ?, ?, ?, ?, ?, NULL, NOW())
     ON DUPLICATE KEY UPDATE
        armed = VALUES(armed),
        armed_at = IF(VALUES(armed) = 1 AND armed = 0, NOW(), armed_at),
        last_heartbeat_at = NOW(),
        last_latitude = VALUES(last_latitude),
        last_longitude = VALUES(last_longitude),
        last_accuracy = VALUES(last_accuracy),
        battery_level = VALUES(battery_level),
        location_services_on = VALUES(location_services_on),
        -- A fresh heartbeat clears the "we already warned about silence" flag,
        -- so the next real silence can alert again.
        stale_alerted_at = NULL,
        updated_at = NOW()'
);
$stmt->execute([$userId, $armed ? 1 : 0, $lat, $lng, $accuracy, $battery, $locationOn]);

// Log a tamper event when location services flip from on to off while armed.
if ($armed && $locationOn === 0 && $prev && (int) ($prev['location_services_on'] ?? 1) === 1) {
    log_tamper_event($pdo, $userId, 'location_off', 'Location services turned off while armed', $lat, $lng);
}

json_response(['ok' => true, 'armed' => $armed]);

function log_tamper_event(PDO $pdo, int $userId, string $kind, ?string $detail, $lat, $lng): void
{
    $pdo->prepare(
        'INSERT INTO tamper_events (user_id, kind, detail, latitude, longitude, created_at)
         VALUES (?, ?, ?, ?, ?, NOW())'
    )->execute([$userId, $kind, $detail, $lat, $lng]);
}
