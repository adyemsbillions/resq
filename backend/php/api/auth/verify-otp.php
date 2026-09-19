<?php
/**
 * POST { phone, code } -> creates the user (first time) or logs them in
 * (every other time), and returns a long-lived session token. Phone-only
 * login, step 2 of 2.
 */

require_once __DIR__ . '/../../db.php';
require_once __DIR__ . '/../../helpers.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    json_response(['ok' => true]);
}

$pdo = resq_db();
$body = read_json_body();
$phone = normalize_phone((string) ($body['phone'] ?? ''));
$code = trim((string) ($body['code'] ?? ''));

if (!$phone || $code === '') {
    json_response(['ok' => false, 'error' => 'Phone and code are required.'], 422);
}

// is_expired is computed by MySQL itself (expires_at < NOW()) rather than
// pulling expires_at into PHP and comparing with strtotime()/time() — see
// the note in request-otp.php: PHP and MySQL clocks can drift on shared
// hosting, and that drift was silently expiring every OTP the instant it
// was created.
$stmt = $pdo->prepare(
    'SELECT id, code_hash, attempts, consumed_at, (expires_at < NOW()) AS is_expired
     FROM otp_codes WHERE phone = ? ORDER BY created_at DESC LIMIT 1'
);
$stmt->execute([$phone]);
$otp = $stmt->fetch();

if (!$otp || $otp['consumed_at'] !== null) {
    json_response(['ok' => false, 'error' => 'Request a new code.'], 422);
}
if ((int) $otp['is_expired'] === 1) {
    json_response(['ok' => false, 'error' => 'That code has expired. Request a new one.'], 422);
}
if ((int) $otp['attempts'] >= OTP_MAX_ATTEMPTS) {
    json_response(['ok' => false, 'error' => 'Too many attempts. Request a new code.'], 429);
}

if (!hash_equals($otp['code_hash'], hash_secret($code))) {
    $pdo->prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?')->execute([$otp['id']]);
    json_response(['ok' => false, 'error' => 'Incorrect code.'], 401);
}

$pdo->prepare('UPDATE otp_codes SET consumed_at = NOW() WHERE id = ?')->execute([$otp['id']]);

$stmt = $pdo->prepare('SELECT id FROM users WHERE phone = ?');
$stmt->execute([$phone]);
$userId = $stmt->fetchColumn();

if (!$userId) {
    $pdo->prepare('INSERT INTO users (phone, created_at, last_login_at) VALUES (?, NOW(), NOW())')
        ->execute([$phone]);
    $userId = (int) $pdo->lastInsertId();
} else {
    $pdo->prepare('UPDATE users SET last_login_at = NOW() WHERE id = ?')->execute([$userId]);
}

// Same MySQL-only clock treatment as the OTP expiry above.
$token = generate_token();
$pdo->prepare(
    'INSERT INTO auth_tokens (user_id, token_hash, created_at, expires_at)
     VALUES (?, ?, NOW(), NOW() + INTERVAL ? DAY)'
)->execute([$userId, hash_secret($token), AUTH_TOKEN_TTL_DAYS]);

json_response(['ok' => true, 'token' => $token, 'phone' => $phone]);
