<?php
/**
 * One place that sends SMS, whichever provider is configured.
 *
 * config.php:
 *   define('SMS_PROVIDER', 'termii');   // 'termii' or 'ebulksms' (default: ebulksms)
 *
 * If the chosen provider fails and the other one is also configured, it is
 * tried as a backup — for an SOS, a second provider is worth the cost.
 *
 * Returns ['ok' => bool, 'status' => ..., 'error' => ..., 'provider' => ..., 'raw' => ...].
 */

require_once __DIR__ . '/ebulksms.php';
require_once __DIR__ . '/termii.php';

function sms_provider_configured(string $provider): bool
{
    if ($provider === 'termii') {
        return defined('TERMII_API_KEY') && TERMII_API_KEY !== '' && TERMII_API_KEY !== 'CHANGE_ME'
            && defined('TERMII_SENDER_ID') && TERMII_SENDER_ID !== '';
    }
    return defined('EBULKSMS_APIKEY') && EBULKSMS_APIKEY !== '' && EBULKSMS_APIKEY !== 'CHANGE_ME';
}

function sms_send_via(string $provider, array $recipients, string $message): array
{
    $result = $provider === 'termii'
        ? termii_send($recipients, $message)
        : ebulksms_send($recipients, $message);
    $result['provider'] = $provider;
    return $result;
}

/** @param string[] $recipients Normalized numbers (see normalize_phone()). */
function sms_send(array $recipients, string $message): array
{
    $primary = defined('SMS_PROVIDER') && SMS_PROVIDER === 'termii' ? 'termii' : 'ebulksms';
    $backup = $primary === 'termii' ? 'ebulksms' : 'termii';

    $result = sms_send_via($primary, $recipients, $message);
    if (!$result['ok'] && sms_provider_configured($backup)) {
        $second = sms_send_via($backup, $recipients, $message);
        if ($second['ok']) {
            $second['primary_error'] = $result['error'] ?? $result['status'] ?? null;
            return $second;
        }
    }
    return $result;
}
