<?php
/**
 * Small shared helpers used by every endpoint: JSON responses, phone
 * normalization, OTP/token hashing and generation, and bearer-token auth.
 */

require_once __DIR__ . '/config.php';

function json_response(array $data, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json');
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Headers: Content-Type, Authorization');
    header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
    echo json_encode($data);
    exit;
}

function read_json_body(): array
{
    $raw = file_get_contents('php://input');
    $data = json_decode((string) $raw, true);
    return is_array($data) ? $data : [];
}

/**
 * Normalizes a phone number the same way the mobile app and the eBulkSMS
 * sample code both do: strip everything but digits and a leading "+", turn
 * a leading "0" into the configured country code, and drop a leading "+".
 * Returns null if what's left doesn't look like a plausible phone number.
 */
function normalize_phone(string $phone): ?string
{
    $phone = trim($phone);
    $phone = preg_replace('/[^0-9+]/', '', $phone) ?? '';
    if ($phone === '') {
        return null;
    }

    if ($phone[0] === '0') {
        $phone = DEFAULT_COUNTRY_CODE . substr($phone, 1);
    } elseif ($phone[0] === '+') {
        $phone = substr($phone, 1);
    }

    if (!preg_match('/^[0-9]{10,15}$/', $phone)) {
        return null;
    }

    return $phone;
}

function hash_secret(string $value): string
{
    return hash_hmac('sha256', $value, APP_SECRET);
}

function generate_otp(): string
{
    $max = (int) str_repeat('9', OTP_LENGTH);
    $code = random_int(0, $max);
    return str_pad((string) $code, OTP_LENGTH, '0', STR_PAD_LEFT);
}

function generate_token(): string
{
    return bin2hex(random_bytes(32));
}

/**
 * Reads the Authorization: Bearer <token> header, checks it against
 * auth_tokens, and returns the matching user id. Sends a 401 JSON response
 * and stops the request if the header is missing or the token is
 * invalid/expired.
 */
function require_auth(PDO $pdo): int
{
    $header = $_SERVER['HTTP_AUTHORIZATION']
        ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
        ?? '';

    if (!preg_match('/^Bearer\s+(.+)$/i', $header, $matches)) {
        json_response(['ok' => false, 'error' => 'Missing or invalid Authorization header.'], 401);
    }

    // is_expired computed by MySQL (expires_at < NOW()) rather than pulling
    // it into PHP and comparing with strtotime()/time() — see request-otp.php
    // for why: PHP/MySQL clock drift on shared hosting can silently make
    // every comparison wrong in one direction or the other.
    $tokenHash = hash_secret($matches[1]);
    $stmt = $pdo->prepare(
        'SELECT user_id, (expires_at IS NOT NULL AND expires_at < NOW()) AS is_expired
         FROM auth_tokens WHERE token_hash = ? LIMIT 1'
    );
    $stmt->execute([$tokenHash]);
    $row = $stmt->fetch();

    if (!$row || (int) $row['is_expired'] === 1) {
        json_response(['ok' => false, 'error' => 'Invalid or expired session. Please sign in again.'], 401);
    }

    $pdo->prepare('UPDATE auth_tokens SET last_used_at = NOW() WHERE token_hash = ?')->execute([$tokenHash]);

    return (int) $row['user_id'];
}
