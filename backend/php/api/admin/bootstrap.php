<?php
/**
 * One-time setup page that creates the FIRST staff account.
 *
 * Open it in a browser (GET) and it renders a short form. Submitting it
 * (POST, form-encoded or JSON) creates the owner account.
 *
 * Guarded two ways: it requires the APP_SECRET from config.php, and it
 * refuses once any admin exists. After your account is created, further
 * staff are added from inside the dashboard, and this endpoint stops
 * working even for someone holding the secret.
 *
 * Delete this file once you're set up if you'd rather not leave it there.
 */

require_once __DIR__ . '/../../db.php';
require_once __DIR__ . '/../../helpers.php';
require_once __DIR__ . '/../../admin_helpers.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    json_response(['ok' => true]);
}

$pdo = resq_db();
$alreadySetUp = admin_count($pdo) > 0;

/** True when the caller wants JSON back rather than a rendered page. */
function wants_json(): bool
{
    $accept = $_SERVER['HTTP_ACCEPT'] ?? '';
    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';
    return str_contains($contentType, 'application/json')
        || (str_contains($accept, 'application/json') && !str_contains($accept, 'text/html'));
}

function render_page(string $bodyHtml, bool $alreadySetUp = false): void
{
    http_response_code(200);
    header('Content-Type: text/html; charset=utf-8');
    echo <<<HTML
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex, nofollow" />
<title>RESQ Admin setup</title>
<style>
  :root {
    --bg:#000; --surface:#111214; --border:#2A2C30; --text:#fff; --muted:#A6ABB3;
    --green:#2ECC71; --green-soft:#0F2A1C; --red:#FF453A; --red-soft:#3A1315;
  }
  *{box-sizing:border-box} html,body{margin:0;padding:0}
  body{background:var(--bg);color:var(--text);min-height:100vh;display:grid;place-items:center;padding:24px;
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5}
  .card{width:100%;max-width:430px;background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:32px}
  .brand{display:flex;align-items:center;gap:10px;margin-bottom:8px}
  .dot{width:34px;height:34px;border-radius:50%;background:var(--red);display:grid;place-items:center;
    font-weight:800;font-size:13px;letter-spacing:-.03em}
  .name{font-weight:800;font-size:17px;letter-spacing:-.02em}
  .sub{color:var(--muted);font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.08em}
  h1{font-size:19px;margin:22px 0 6px;letter-spacing:-.02em}
  p.lead{color:var(--muted);font-size:14px;margin:0 0 22px}
  label{display:block;font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px}
  .field{margin-bottom:16px}
  input{width:100%;background:var(--bg);border:1px solid var(--border);color:var(--text);
    border-radius:10px;padding:11px 13px;outline:none;font:inherit}
  input:focus{border-color:var(--green)}
  .hint{color:var(--muted);font-size:12px;margin-top:6px}
  button{width:100%;border:0;border-radius:10px;padding:12px 16px;font:inherit;font-weight:700;
    background:var(--green);color:#04140C;cursor:pointer}
  button:active{transform:scale(.98)}
  .msg{border-radius:10px;padding:11px 13px;font-size:13px;margin-bottom:18px}
  .err{background:var(--red-soft);color:var(--red);border:1px solid var(--red)}
  .ok{background:var(--green-soft);color:var(--green);border:1px solid var(--green)}
  a{color:var(--green)}
</style>
</head>
<body>
  <div class="card">
    <div class="brand">
      <div class="dot">SOS</div>
      <div><div class="name">RESQ</div><div class="sub">Admin setup</div></div>
    </div>
    $bodyHtml
  </div>
</body>
</html>
HTML;
    exit;
}

/* ------------------------------------------------------------------ GET */
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    if ($alreadySetUp) {
        render_page(
            '<h1>Already set up</h1>'
            . '<p class="lead">An admin account exists, so this page is switched off. '
            . 'Add more staff from inside the dashboard.</p>'
            . '<p><a href="../../admin/">Go to the dashboard &rarr;</a></p>'
        );
    }

    render_page(
        '<h1>Create the owner account</h1>'
        . '<p class="lead">This is a one-time page. Once your account exists it stops working.</p>'
        . '<form method="post">'
        . '<div class="field"><label for="key">Setup key</label>'
        . '<input id="key" name="key" type="password" required autocomplete="off" />'
        . '<div class="hint">The APP_SECRET value from your config.php.</div></div>'
        . '<div class="field"><label for="username">Username</label>'
        . '<input id="username" name="username" required autocapitalize="none" spellcheck="false" autocomplete="off" /></div>'
        . '<div class="field"><label for="name">Full name (optional)</label>'
        . '<input id="name" name="name" autocomplete="off" /></div>'
        . '<div class="field"><label for="password">Password</label>'
        . '<input id="password" name="password" type="password" required autocomplete="new-password" />'
        . '<div class="hint">At least 8 characters.</div></div>'
        . '<button type="submit">Create account</button>'
        . '</form>'
    );
}

/* ----------------------------------------------------------------- POST */
$json = read_json_body();
$input = static fn(string $field): string => (string) ($_POST[$field] ?? $json[$field] ?? '');

$failure = static function (string $message, int $status) {
    if (wants_json()) {
        json_response(['ok' => false, 'error' => $message], $status);
    }
    render_page(
        '<div class="msg err">' . htmlspecialchars($message, ENT_QUOTES) . '</div>'
        . '<p><a href="">&larr; Try again</a></p>'
    );
};

if ($alreadySetUp) {
    $failure('An admin account already exists. Add more staff from inside the dashboard.', 409);
}

$key = $input('key');
if ($key === '' || !hash_equals(APP_SECRET, $key)) {
    $failure('That setup key does not match the APP_SECRET in your config.php.', 403);
}

$username = strtolower(trim($input('username')));
$password = $input('password');
$name = trim($input('name')) ?: null;

if (!admin_valid_username($username)) {
    $failure('Username must be an email address, or 3-64 characters of letters, numbers, dot, dash or underscore.', 422);
}
if (strlen($password) < 8) {
    $failure('Password must be at least 8 characters.', 422);
}

$id = admin_create($pdo, $username, $password, $name, 'owner');

if (wants_json()) {
    json_response(['ok' => true, 'id' => $id, 'username' => $username]);
}

render_page(
    '<div class="msg ok">Account created. You can sign in now.</div>'
    . '<h1>You are all set</h1>'
    . '<p class="lead">Signed up as <strong>' . htmlspecialchars($username, ENT_QUOTES) . '</strong>. '
    . 'This setup page is now switched off permanently.</p>'
    . '<p><a href="../../admin/">Go to the dashboard &rarr;</a></p>'
);
