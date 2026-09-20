<?php
/**
 * POST { phone } -> sends a one-time code by SMS to that number.
 * Phone-only login, step 1 of 2.
 */

require_once __DIR__ . '/../../db.php';
require_once __DIR__ . '/../../helpers.php';
require_once __DIR__ . '/../../ebulksms.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    json_response(['ok' => true]);
}

$pdo = resq_db();
$body = read_json_body();
$phone = normalize_phone((string) ($body['phone'] ?? ''));

if (!$phone) {
    json_response(['ok' => false, 'error' => 'Enter a valid phone number.'], 422);
}

// Refuse before spending an SMS on a number an admin has blocked.
$blocked = $pdo->prepare('SELECT blocked_at FROM users WHERE phone = ? LIMIT 1');
$blocked->execute([$phone]);
$existing = $blocked->fetch();
if ($existing && $existing['blocked_at'] !== null) {
    json_response(['ok' => false, 'error' => 'This number has been suspended. Contact support.'], 403);
}

// Throttle resends per phone number so one number can't be used to spam
// itself (or someone else's phone) with OTP messages. Computed entirely by
// MySQL's own clock (TIMESTAMPDIFF against NOW()) rather than mixing in
// PHP's time() — some cPanel hosts run PHP and MySQL on clocks that are an
// hour or more apart, and comparing across the two silently breaks expiry
// logic (see the expires_at fix below, which hit exactly this).
$stmt = $pdo->prepare(
    'SELECT TIMESTAMPDIFF(SECOND, created_at, NOW()) AS elapsed
     FROM otp_codes WHERE phone = ? ORDER BY created_at DESC LIMIT 1'
);
$stmt->execute([$phone]);
$elapsed = $stmt->fetchColumn();

if ($elapsed !== false && (int) $elapsed < OTP_RESEND_COOLDOWN_SECONDS) {
    $wait = OTP_RESEND_COOLDOWN_SECONDS - (int) $elapsed;
    json_response(['ok' => false, 'error' => "Please wait {$wait}s before requesting another code."], 429);
}

$code = generate_otp();
$stmt = $pdo->prepare(
    'INSERT INTO otp_codes (phone, code_hash, expires_at, created_at)
     VALUES (?, ?, NOW() + INTERVAL ? MINUTE, NOW())'
);
$stmt->execute([$phone, hash_secret($code), OTP_TTL_MINUTES]);

$sms = ebulksms_send(
    [$phone],
    'Your RESQ verification code is ' . $code . '. It expires in ' . OTP_TTL_MINUTES . ' minutes.'
);

$log = $pdo->prepare(
    'INSERT INTO sms_log (phone, purpose, status, provider_response, created_at) VALUES (?, ?, ?, ?, NOW())'
);
$log->execute([$phone, 'otp', $sms['ok'] ? 'sent' : 'failed', json_encode($sms)]);

if (!$sms['ok']) {
    json_response(['ok' => false, 'error' => 'Could not send the verification SMS. Please try again shortly.'], 502);
}

json_response(['ok' => true, 'phone' => $phone]);
