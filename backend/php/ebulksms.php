<?php
/**
 * Thin wrapper around eBulkSMS's JSON API (https://www.ebulksms.com), adapted
 * from their official PHP sample code. Kept deliberately dependency-free
 * (plain cURL) since shared cPanel hosting can't always install Composer
 * packages.
 *
 * Note from eBulkSMS's own docs: if this call ever fails with a connection
 * timeout (visible in the sms_log table), your host may be blocking outgoing
 * connections on port 8443 — ask them to open it to api.ebulksms.com.
 */

require_once __DIR__ . '/config.php';

/**
 * @param string[] $recipients Phone numbers already normalized (e.g. "2348012345678"),
 *                              with no leading "+" or "0" — see normalize_phone().
 */
function ebulksms_send(array $recipients, string $message): array
{
    $gsm = [];
    foreach ($recipients as $phone) {
        $gsm[] = [
            'msidn' => $phone,
            'msgid' => substr(uniqid('resq_', false), 0, 30),
        ];
    }

    $payload = [
        'SMS' => [
            'auth' => [
                'username' => EBULKSMS_USERNAME,
                'apikey' => EBULKSMS_APIKEY,
            ],
            'message' => [
                'sender' => substr(EBULKSMS_SENDER, 0, 11),
                // Allow a few concatenated SMS segments rather than the 160-char
                // single-segment limit eBulkSMS's own demo form uses — an SOS
                // message includes a Maps link that would otherwise get cut off.
                'messagetext' => substr($message, 0, 480),
                'flash' => '0',
            ],
            'recipients' => [
                'gsm' => $gsm,
            ],
            // Most Nigerian numbers are auto-registered on the NCC's DND
            // (Do Not Disturb) list. With this off, eBulkSMS silently drops
            // delivery to those numbers while still reporting the send as
            // "SUCCESS" — the request was accepted, it just never reached
            // the phone. OTPs and safety alerts are transactional, not
            // promotional, so bypassing DND here is both correct and
            // necessary for RESQ to actually work for most users.
            'dndsender' => 1,
        ],
    ];

    $ch = curl_init('https://api.ebulksms.com/sendsms.json');
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($payload),
        CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 20,
    ]);
    $body = curl_exec($ch);
    $curlError = curl_error($ch);
    curl_close($ch);

    if ($body === false) {
        return ['ok' => false, 'error' => $curlError !== '' ? $curlError : 'cURL request failed'];
    }

    $decoded = json_decode($body, true);
    $status = $decoded['response']['status'] ?? null;
    $ok = is_string($status) && stripos($status, 'SUCCESS') !== false;

    return ['ok' => $ok, 'status' => $status, 'raw' => $decoded];
}
