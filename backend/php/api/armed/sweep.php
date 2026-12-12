<?php
/**
 * Silent-phone sweep (the "dead-man" check).
 *
 * Finds phones that are ARMED but have stopped sending heartbeats — which
 * means the app was killed, the phone lost signal or went into airplane mode,
 * the battery died, or the phone was switched off. For each one, we push a
 * notification to the USER'S OWN phone ("RESQ lost contact with your device")
 * and record a tamper event.
 *
 * For an armed phone we deliberately do NOT text the user's emergency
 * contacts: a silent phone is suspicious, not proof of an emergency, so it
 * warns the user, not their whole contact list.
 *
 * The exception is a phone that goes dark DURING an active SOS (active_sos,
 * see api/sos/session.php): the person already asked for help, so the
 * contacts are texted with the last known location (second half of this file).
 *
 * How to run it: this has no session token — it is meant to be hit by a
 * scheduled job, so it is guarded by a secret instead. In cPanel > Cron Jobs,
 * add (every 5 minutes):
 *
 *   curl -s "https://sos.truszedproperties.com/api/armed/sweep.php?key=YOUR_APP_SECRET"
 *
 * Use the APP_SECRET value from config.php as the key.
 */

require_once __DIR__ . '/../../db.php';
require_once __DIR__ . '/../../helpers.php';
require_once __DIR__ . '/../../push.php';
require_once __DIR__ . '/../../sms.php';

// Minutes of silence from an armed phone before we treat it as "gone dark".
// Kept generous on purpose: MTN/Airtel dead zones and a phone in a bag drop
// the network for a few minutes all the time, and a false "we lost your
// phone" alert every time that happens would train the user to ignore it.
const RESQ_SILENCE_MINUTES = 12;

// During an ACTIVE SOS the phone checks in every ~2 minutes, and the stakes
// are different: someone already asked for help. Three missed check-ins is
// enough to tell their contacts.
const RESQ_SOS_SILENCE_MINUTES = 7;

$key = $_GET['key'] ?? '';
if (!hash_equals(APP_SECRET, (string) $key)) {
    json_response(['ok' => false, 'error' => 'Forbidden.'], 403);
}

$pdo = resq_db();

// Armed, last heartbeat older than the threshold, and we haven't already
// warned the user about this stretch of silence.
$stmt = $pdo->prepare(
    'SELECT user_id, last_latitude, last_longitude, last_heartbeat_at
     FROM device_state
     WHERE armed = 1
       AND last_heartbeat_at IS NOT NULL
       AND last_heartbeat_at < (NOW() - INTERVAL ? MINUTE)
       AND stale_alerted_at IS NULL'
);
$stmt->execute([RESQ_SILENCE_MINUTES]);
$rows = $stmt->fetchAll();

$alerted = 0;
foreach ($rows as $row) {
    $userId = (int) $row['user_id'];

    // Push to the user's own registered devices only.
    $tokens = $pdo->prepare('SELECT token FROM push_tokens WHERE user_id = ?');
    $tokens->execute([$userId]);
    $tokenList = $tokens->fetchAll(PDO::FETCH_COLUMN);

    if ($tokenList) {
        expo_push_send(
            $tokenList,
            'RESQ lost contact with your phone',
            'Your phone stopped checking in while armed. If this wasn\'t you, open RESQ to check on it.',
            ['type' => 'tamper', 'kind' => 'went_silent']
        );
    }

    $pdo->prepare(
        'INSERT INTO tamper_events (user_id, kind, detail, latitude, longitude, created_at)
         VALUES (?, ?, ?, ?, ?, NOW())'
    )->execute([
        $userId,
        'went_silent',
        'Armed phone stopped checking in for ' . RESQ_SILENCE_MINUTES . '+ minutes',
        $row['last_latitude'],
        $row['last_longitude'],
    ]);

    $pdo->prepare('UPDATE device_state SET stale_alerted_at = NOW() WHERE user_id = ?')->execute([$userId]);
    $alerted += 1;
}

// ── Phones that went dark DURING an active SOS ──────────────────────────────
// Unlike the armed check above, this one texts the emergency contacts: the
// person already triggered an SOS, so a phone that then goes silent is the
// worst case, not a false alarm. Once per dark stretch.
$stmt = $pdo->prepare(
    'SELECT s.user_id, s.incident_id, s.recipients_json, s.last_seen_at,
            s.last_latitude, s.last_longitude, s.last_location_at, u.phone
     FROM active_sos s
     JOIN users u ON u.id = s.user_id
     WHERE s.last_seen_at < (NOW() - INTERVAL ? MINUTE)
       AND s.dark_alerted_at IS NULL'
);
$stmt->execute([RESQ_SOS_SILENCE_MINUTES]);
$darkRows = $stmt->fetchAll();

$darkAlerted = 0;
foreach ($darkRows as $row) {
    $phones = json_decode((string) $row['recipients_json'], true) ?: [];
    if (!$phones) {
        continue;
    }

    $lines = [
        'RESQ ALERT: the phone of ' . $row['phone'] . ' stopped responding during an active SOS.',
        'Last contact: ' . $row['last_seen_at'] . '.',
    ];
    if ($row['last_latitude'] !== null && $row['last_longitude'] !== null) {
        $lines[] = 'Last known location (' . $row['last_location_at'] . '): https://maps.google.com/?q='
            . $row['last_latitude'] . ',' . $row['last_longitude'];
    } else {
        $lines[] = 'No location was available.';
    }
    $lines[] = 'It may have been switched off. Try to reach them and contact the police.';
    $message = implode("\n", $lines);

    $result = sms_send($phones, $message);

    $pdo->prepare(
        'INSERT INTO sos_alerts (user_id, incident_id, message, latitude, longitude, recipients_json, result_json, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())'
    )->execute([
        (int) $row['user_id'],
        $row['incident_id'],
        $message,
        $row['last_latitude'],
        $row['last_longitude'],
        json_encode($phones),
        json_encode($result),
        $result['ok'] ? 'sent' : 'failed',
    ]);
    $pdo->prepare(
        'INSERT INTO tamper_events (user_id, kind, detail, latitude, longitude, created_at)
         VALUES (?, ?, ?, ?, ?, NOW())'
    )->execute([
        (int) $row['user_id'],
        'sos_went_dark',
        'Phone stopped checking in during an active SOS; contacts texted',
        $row['last_latitude'],
        $row['last_longitude'],
    ]);
    // Mark it even if the SMS failed — retrying every 5 minutes would burn
    // credit on a provider that's rejecting us; the failure is in sos_alerts.
    $pdo->prepare('UPDATE active_sos SET dark_alerted_at = NOW() WHERE user_id = ?')
        ->execute([(int) $row['user_id']]);
    $darkAlerted += 1;
}

json_response([
    'ok' => true,
    'checked' => count($rows),
    'alerted' => $alerted,
    'sos_dark_checked' => count($darkRows),
    'sos_dark_alerted' => $darkAlerted,
    'time' => date('c'),
]);
