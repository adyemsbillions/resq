<?php
/**
 * TEMPORARY diagnostic endpoint — reads back the last real SMS attempts and
 * OTP rows so we can see the actual provider_response from eBulkSMS instead
 * of guessing. Protected only by a shared-secret query param, which is NOT
 * safe to leave deployed long-term.
 *
 * DELETE THIS FILE once the SMS issue is diagnosed.
 *
 * Usage: GET /api/debug/sms-log.php?key=<APP_SECRET>
 */

require_once __DIR__ . '/../../db.php';
require_once __DIR__ . '/../../helpers.php';

$key = $_GET['key'] ?? '';
if (!is_string($key) || $key === '' || !hash_equals(APP_SECRET, $key)) {
    json_response(['ok' => false, 'error' => 'forbidden'], 403);
}

$pdo = resq_db();

$sms = $pdo->query(
    'SELECT id, phone, purpose, status, provider_response, created_at
     FROM sms_log ORDER BY id DESC LIMIT 10'
)->fetchAll();

$otp = $pdo->query(
    'SELECT id, phone, attempts, expires_at, consumed_at, created_at
     FROM otp_codes ORDER BY id DESC LIMIT 10'
)->fetchAll();

json_response([
    'ok' => true,
    'sms_log' => $sms,
    'otp_codes' => $otp,
]);
