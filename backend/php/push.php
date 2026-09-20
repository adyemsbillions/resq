<?php
/**
 * Sends push notifications through Expo's push service.
 *
 * The app registers its Expo push token (api/push/register.php) after the
 * phone number is verified, so tokens here always belong to a real signed-in
 * user. Expo accepts at most 100 messages per request, hence the chunking.
 *
 * As with ebulksms.php: if this ever fails with a connection timeout, the
 * host is blocking outgoing HTTPS to exp.host.
 */

require_once __DIR__ . '/config.php';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_PUSH_CHUNK = 100;

/**
 * @param string[] $tokens Expo push tokens, e.g. "ExponentPushToken[xxxxxxxx]".
 * @return array{ok: bool, sent: int, failed: int, responses: array, error?: string}
 */
function expo_push_send(array $tokens, string $title, string $body, array $data = []): array
{
    $tokens = array_values(array_unique(array_filter($tokens)));
    if (count($tokens) === 0) {
        return ['ok' => false, 'sent' => 0, 'failed' => 0, 'responses' => [], 'error' => 'No devices are registered for push yet.'];
    }

    $sent = 0;
    $failed = 0;
    $responses = [];

    foreach (array_chunk($tokens, EXPO_PUSH_CHUNK) as $chunk) {
        $messages = [];
        foreach ($chunk as $token) {
            $messages[] = [
                'to' => $token,
                'title' => $title,
                'body' => $body,
                'sound' => 'default',
                'priority' => 'high',
                'channelId' => 'resq-listening-channel',
                'data' => $data,
            ];
        }

        $ch = curl_init(EXPO_PUSH_URL);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => json_encode($messages),
            CURLOPT_HTTPHEADER => [
                'Content-Type: application/json',
                'Accept: application/json',
                'Accept-Encoding: gzip, deflate',
            ],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 25,
        ]);
        $raw = curl_exec($ch);
        $curlError = curl_error($ch);
        curl_close($ch);

        if ($raw === false) {
            $failed += count($chunk);
            $responses[] = ['error' => $curlError !== '' ? $curlError : 'cURL request failed'];
            continue;
        }

        $decoded = json_decode($raw, true);
        $tickets = $decoded['data'] ?? null;

        if (!is_array($tickets)) {
            $failed += count($chunk);
            $responses[] = $decoded ?? ['raw' => $raw];
            continue;
        }

        foreach ($tickets as $ticket) {
            if (($ticket['status'] ?? '') === 'ok') {
                $sent += 1;
            } else {
                $failed += 1;
            }
        }
        $responses[] = $tickets;
    }

    $result = ['ok' => $sent > 0, 'sent' => $sent, 'failed' => $failed, 'responses' => $responses];

    // "0 sent, 1 failed" with no reason is useless to whoever is looking at
    // the dashboard. Dig the first actual reason out of Expo's response (or
    // out of the cURL failure) and hand it back.
    if ($sent === 0) {
        $result['error'] = expo_first_error($responses) ?? 'Expo rejected every message.';
    }

    return $result;
}

/** Pulls the first human-readable failure reason out of Expo's ticket data. */
function expo_first_error(array $responses): ?string
{
    foreach ($responses as $group) {
        if (!is_array($group)) {
            continue;
        }
        // A transport-level failure is stored as ['error' => '...'].
        if (isset($group['error']) && is_string($group['error'])) {
            return 'Could not reach the push service: ' . $group['error'];
        }
        foreach ($group as $ticket) {
            if (is_array($ticket) && ($ticket['status'] ?? '') === 'error') {
                $detail = $ticket['details']['error'] ?? null;
                $message = $ticket['message'] ?? 'Push rejected';
                return $detail ? "$message ($detail)" : $message;
            }
        }
    }
    return null;
}

/**
 * Expo reports dead tokens as DeviceNotRegistered. Pruning them keeps the
 * failed count meaningful instead of growing forever with uninstalled apps.
 */
function expo_prune_dead_tokens(PDO $pdo, array $responses, array $tokens): int
{
    $flat = [];
    foreach ($responses as $group) {
        if (is_array($group)) {
            foreach ($group as $ticket) {
                if (is_array($ticket)) $flat[] = $ticket;
            }
        }
    }

    $removed = 0;
    foreach ($flat as $index => $ticket) {
        $error = $ticket['details']['error'] ?? null;
        if ($error === 'DeviceNotRegistered' && isset($tokens[$index])) {
            $pdo->prepare('DELETE FROM push_tokens WHERE token = ?')->execute([$tokens[$index]]);
            $removed += 1;
        }
    }
    return $removed;
}
