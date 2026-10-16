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
 * We deliberately do NOT text the user's emergency contacts here. Per the
 * app's rule, contacts are only ever messaged when the SOS phrase actually
 * fires (api/relay.php). A silent phone is suspicious, not proof of an
 * emergency, so it warns the user, not their whole contact list.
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

// Minutes of silence from an armed phone before we treat it as "gone dark".
// Kept generous on purpose: MTN/Airtel dead zones and a phone in a bag drop
// the network for a few minutes all the time, and a false "we lost your
// phone" alert every time that happens would train the user to ignore it.
const RESQ_SILENCE_MINUTES = 12;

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

json_response(['ok' => true, 'checked' => count($rows), 'alerted' => $alerted, 'time' => date('c')]);
