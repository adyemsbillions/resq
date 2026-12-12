<?php
/**
 * Termii SMS (https://developers.termii.com/messaging-api).
 *
 * Why Termii: its "dnd" channel is for transactional/critical messages and
 * reaches EVERY Nigerian number — including those on the NCC Do-Not-Disturb
 * list — at any hour (MTN blocks the promotional route 8 PM–8 AM). eBulkSMS
 * kept rejecting OTP/alert messages, which left users with no airtime with no
 * working fallback. The dnd channel must be enabled on the Termii account by
 * their support team, and the sender ID must be approved.
 *
 * Same return shape as ebulksms_send(): ['ok' => bool, 'status' => ..., 'error' => ..., 'raw' => ...].
 *
 * @param string[] $recipients Normalized numbers, e.g. "2348012345678" (see normalize_phone()).
 */
function termii_send(array $recipients, string $message): array
{
    $base = rtrim(defined('TERMII_BASE_URL') ? TERMII_BASE_URL : 'https://v3.api.termii.com', '/');
    $results = [];
    $allOk = true;
    $firstError = null;

    // Up to 100 numbers per request.
    foreach (array_chunk(array_values($recipients), 100) as $batch) {
        $payload = [
            'api_key' => TERMII_API_KEY,
            'to' => count($batch) === 1 ? $batch[0] : $batch,
            'from' => substr(TERMII_SENDER_ID, 0, 11),
            'sms' => $message,
            'type' => 'plain',
            'channel' => defined('TERMII_CHANNEL') ? TERMII_CHANNEL : 'dnd',
        ];

        $ch = curl_init($base . '/api/sms/send');
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => json_encode($payload),
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 20,
        ]);
        $body = curl_exec($ch);
        $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlError = curl_error($ch);
        curl_close($ch);

        if ($body === false) {
            $allOk = false;
            $firstError ??= $curlError !== '' ? $curlError : 'cURL request failed';
            continue;
        }

        $decoded = json_decode($body, true);
        $results[] = $decoded;
        $ok = $httpCode >= 200 && $httpCode < 300
            && is_array($decoded)
            && (($decoded['code'] ?? null) === 'ok' || stripos((string) ($decoded['message'] ?? ''), 'success') !== false);
        if (!$ok) {
            $allOk = false;
            $firstError ??= is_array($decoded) && isset($decoded['message'])
                ? 'Termii: ' . $decoded['message']
                : 'Termii responded HTTP ' . $httpCode;
        }
    }

    return [
        'ok' => $allOk,
        'status' => $allOk ? 'Successfully Sent' : $firstError,
        'error' => $allOk ? null : $firstError,
        'raw' => $results,
    ];
}
