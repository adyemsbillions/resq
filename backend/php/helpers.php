<?php
/**
 * Small shared helpers used by every endpoint: JSON responses, phone
 * normalization, OTP/token hashing and generation, and bearer-token auth.
 */

require_once __DIR__ . '/config.php';

/**
 * Turn uncaught errors into JSON instead of a blank 500.
 *
 * Shared hosting runs with display_errors off, so an uncaught exception
 * produced a 500 with an EMPTY body — which the app reports as "Unexpected
 * end of JSON input" and which tells you nothing about what actually broke.
 * Now the reason comes back in the response, and the detail is only included
 * when DEBUG_ERRORS is on so production doesn't leak file paths.
 */
set_exception_handler(static function (Throwable $e): void {
    error_log('[resq-backend] uncaught: ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());

    if (!headers_sent()) {
        http_response_code(500);
        header('Content-Type: application/json');
        header('Access-Control-Allow-Origin: *');
    }

    $debug = defined('DEBUG_ERRORS') && DEBUG_ERRORS;
    echo json_encode([
        'ok' => false,
        'error' => 'The server hit an unexpected error.',
        ...($debug ? [
            'detail' => $e->getMessage(),
            'where' => basename($e->getFile()) . ':' . $e->getLine(),
        ] : []),
    ]);
});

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
/**
 * Digs the Bearer token out of wherever this server decided to put it.
 *
 * Apache running PHP as CGI/FastCGI — which is what cPanel does — strips the
 * Authorization header and never populates $_SERVER['HTTP_AUTHORIZATION'].
 * The symptom is maddening: signing in works and returns a token, then the
 * very next request 401s as though you were never signed in. The .htaccess in
 * this folder now forwards the header, but checking every known source here
 * means it keeps working on a host where that rewrite isn't honoured.
 */
function resq_bearer_token(): ?string
{
    $candidates = [
        $_SERVER['HTTP_AUTHORIZATION'] ?? '',
        $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '',
        $_SERVER['HTTP_X_AUTHORIZATION'] ?? '',
    ];

    // Last resort: ask Apache directly for the raw request headers.
    $rawHeaders = null;
    if (function_exists('apache_request_headers')) {
        $rawHeaders = apache_request_headers();
    } elseif (function_exists('getallheaders')) {
        $rawHeaders = getallheaders();
    }
    if (is_array($rawHeaders)) {
        foreach ($rawHeaders as $name => $value) {
            if (strcasecmp((string) $name, 'Authorization') === 0) {
                $candidates[] = $value;
            }
        }
    }

    foreach ($candidates as $header) {
        if (is_string($header) && preg_match('/^Bearer\s+(.+)$/i', trim($header), $m)) {
            return trim($m[1]);
        }
    }

    return null;
}

function require_auth(PDO $pdo): int
{
    $bearer = resq_bearer_token();

    if ($bearer === null) {
        json_response(['ok' => false, 'error' => 'Missing or invalid Authorization header.'], 401);
    }
    $matches = [1 => $bearer];

    // is_expired computed by MySQL (expires_at < NOW()) rather than pulling
    // it into PHP and comparing with strtotime()/time() — see request-otp.php
    // for why: PHP/MySQL clock drift on shared hosting can silently make
    // every comparison wrong in one direction or the other.
    $tokenHash = hash_secret($matches[1]);
    $stmt = $pdo->prepare(
        'SELECT t.user_id, u.blocked_at,
                (t.expires_at IS NOT NULL AND t.expires_at < NOW()) AS is_expired
         FROM auth_tokens t JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = ? LIMIT 1'
    );
    $stmt->execute([$tokenHash]);
    $row = $stmt->fetch();

    if (!$row || (int) $row['is_expired'] === 1) {
        json_response(['ok' => false, 'error' => 'Invalid or expired session. Please sign in again.'], 401);
    }
    // An admin can block a number from the dashboard. Checked here so it
    // covers every authenticated endpoint at once, including the SMS relay.
    if ($row['blocked_at'] !== null) {
        json_response(['ok' => false, 'error' => 'This account has been suspended.'], 403);
    }

    $pdo->prepare('UPDATE auth_tokens SET last_used_at = NOW() WHERE token_hash = ?')->execute([$tokenHash]);

    return (int) $row['user_id'];
}
